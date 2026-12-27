import { readFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { db, getTone, uploads, userId } from "../db.js";
import {
  chat,
  cleanAndParseJson,
  isMock,
  VlmError,
} from "./vlmClient.js";
import {
  detectPromptInjection,
  isDirectCopyRequest,
  ORIGINAL_FORBIDDEN as FORBIDDEN,
} from "./promptSecurity.js";

export const QA_REPORT_LIMIT = 5;
const QA_DAILY_LIMIT = (() => {
  const value = Number(process.env.QA_DAILY_LIMIT || 15);
  return Number.isInteger(value) && value > 0 ? value : 15;
})();
const QA_TIMEOUT_MS = Number(process.env.QA_TIMEOUT_MS || 60000);
const QA_LOCK_STALE_MS = (() => {
  const value = Number(process.env.QA_LOCK_STALE_MS || QA_TIMEOUT_MS + 30000);
  return Number.isFinite(value) && value > 0 ? value : QA_TIMEOUT_MS + 30000;
})();
const QA_LOCK_RENEW_MS = Math.max(
  1000,
  Math.min(10000, Math.floor(QA_LOCK_STALE_MS / 3)),
);
const QA_LOCK_WAIT_MS = QA_TIMEOUT_MS + 30000;
const RECENT_LIMIT = 8;
const PRACTICE_PATTERN =
  /(怎么|如何|怎样|怎么才能|如何才能|怎样才能|该怎样).{0,8}(练|训练|提高|提升|改善|练好|练稳|练准|练习|更稳|稳定)|练法|练习方法|训练方法|练习计划|每天.{0,15}练|多久.{0,15}练|原理|为什么|有什么技巧|(什么|哪些).{0,8}(方法|办法).{0,8}(练习|练|训练|提高|提升)|方法.{0,6}(练习|练|训练)|(提升|提高|改善).{0,10}稳定性|练好/;
const ABSENT_PATTERN = new RegExp(
  [
    "(?:画面|原图|图中|这张画).{0,15}(?:没有(?!画好|画得|处理)|不存在|看不到|未出现)",
    "不在画面",
    "无法确认",
    "无法判断",
    "不确定",
    "看不清",
    "看不出",
    "无法定位",
    "拿不准",
    "无法看清",
    "看不太清",
    "不可见",
    "不存在",
    "没有出现",
    "(?<!未)(?<!没有)(?:完全)?被遮挡",
    "(?<!未)(?<!没有)(?:完全)?(?:被|受)遮住",
  ].join("|"),
);
const ABSENT_QUESTION_PATTERN = new RegExp(
  [
    "没画(?!(?:好|完|得))",
    "没有画(?!(?:好|完|得))",
    "没有出现",
    "不存在",
    "不在画面",
    "看不到",
    "看不清",
    "没有这个",
    "缺少",
    "没看到",
    "并没有(?!画好|画得)",
    "根本没有(?!画好|画得)",
    "根本没(?!画好|画得)",
    "并无",
    "(?:画中|画里|图中|画面).{0,10}(?:没有|没)(?!画好|画得)",
    "(?<!未)(?<!没有)(?:完全)?被遮挡",
    "(?<!未)(?<!没有)(?:完全)?(?:被|受)遮住",
    "不可见",
    "完全看不到",
  ].join("|"),
);

function normalizeSemanticText(value) {
  return String(value || "")
    .replace(/\s+/g, "")
    .replace(/[，。！？、；：,.!?;:"'“”‘’（）()【】\[\]—\-]/g, "");
}

function normalizeAbsenceText(value) {
  return normalizeSemanticText(value).replace(
    /(?:未|没有|并没有|并未|未曾|未被|没有被).{0,5}(?:遮挡|遮住)/g,
    "",
  );
}

export class QaError extends Error {
  constructor(message, status = 500, code = "", detail = "") {
    super(message);
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

function parseJson(value, fallback) {
  try {
    const parsed = JSON.parse(value);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

export function isPracticeOrPrincipleQuestion(question) {
  return PRACTICE_PATTERN.test(normalizeSemanticText(question));
}

function getDiagnosis(diagnosisId) {
  return db
    .prepare(
      `SELECT d.id, d.artwork_id, d.mode_snapshot, d.self_eval_json, d.result_json,
              a.image_path, a.title, a.goal_text
       FROM diagnoses d JOIN artworks a ON a.id = d.artwork_id
       WHERE d.id = ? AND a.user_id = ? AND a.deleted_at IS NULL`,
    )
    .get(diagnosisId, userId);
}

function parseReport(row) {
  const report = parseJson(row.result_json, null);
  if (!report || !Array.isArray(report.issues))
    throw new QaError("报告数据损坏", 500);
  return report;
}

const QA_TIMEZONE = process.env.QA_TIMEZONE || "Asia/Shanghai";
const dateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: QA_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function localDateKey(date = new Date()) {
  return dateFormatter.format(date);
}

function dailyUsed() {
  const key = localDateKey();
  return (
    db
      .prepare(
        `SELECT COALESCE(SUM(reserved_count + completed_count), 0) AS count
         FROM qa_daily_usage WHERE user_id=? AND usage_date=?`,
      )
      .get(userId, key).count || 0
  );
}

function reportUsed(diagnosisId) {
  return db
    .prepare(
      `SELECT COUNT(*) AS count FROM qa_messages
       WHERE diagnosis_id=? AND role='user' AND status IN ('pending','completed')`,
    )
    .get(diagnosisId).count;
}

const immediate = (fn) => db.transaction(fn).immediate();

export function getQaState(diagnosisId) {
  // 存活进程的 GET/轮询也要能回收死亡进程留下的过期锁和 pending。
  cleanupExpiredQa();
  const row = getDiagnosis(diagnosisId);
  if (!row) throw new QaError("报告不存在", 404);
  const messages = db
    .prepare(
      `SELECT id, role, content, focus_boxes_json, kb_refs_json, created_at
       FROM qa_messages
       WHERE diagnosis_id=? AND status='completed'
       ORDER BY created_at ASC, id ASC`,
    )
    .all(diagnosisId)
    .map((message) => ({
      id: message.id,
      role: message.role,
      content: message.content,
      focus_boxes: parseJson(message.focus_boxes_json, []),
      kb_refs: parseJson(message.kb_refs_json, []),
      created_at: message.created_at,
    }));
  const used = reportUsed(diagnosisId);
  const remaining = Math.max(0, QA_REPORT_LIMIT - used);
  return {
    diagnosis_id: diagnosisId,
    limit: QA_REPORT_LIMIT,
    used,
    remaining,
    locked: remaining === 0 || dailyUsed() >= QA_DAILY_LIMIT,
    messages,
  };
}

function reserveQuestion(diagnosisId, content, requestId) {
  return immediate(() => {
    const row = getDiagnosis(diagnosisId);
    if (!row) throw new QaError("报告不存在", 404);
    const used = reportUsed(diagnosisId);
    if (used >= QA_REPORT_LIMIT) {
      console.log(
        `[qa] denied diagnosis=${diagnosisId} reason=report_limit used=${used}/${QA_REPORT_LIMIT}`,
      );
      throw new QaError(
        `本报告的 ${QA_REPORT_LIMIT} 次追问额度已用完`,
        429,
        "report_limit",
      );
    }
    const now = new Date();
    const dayKey = localDateKey(now);
    db.prepare(
      "INSERT OR IGNORE INTO qa_daily_usage(user_id, usage_date) VALUES(?, ?)",
    ).run(userId, dayKey);
    const daily = db
      .prepare(
        "SELECT reserved_count, completed_count FROM qa_daily_usage WHERE user_id=? AND usage_date=?",
      )
      .get(userId, dayKey);
    const dayUsed = daily.reserved_count + daily.completed_count;
    if (dayUsed >= QA_DAILY_LIMIT) {
      console.log(
        `[qa] denied diagnosis=${diagnosisId} reason=daily_limit daily=${dayUsed}/${QA_DAILY_LIMIT}`,
      );
      throw new QaError(
        `今日追问次数已达 ${QA_DAILY_LIMIT} 次上限`,
        429,
        "daily_limit",
      );
    }
    const createdAt = now.toISOString();
    db.prepare(
      `INSERT INTO qa_requests
       (request_id, diagnosis_id, user_id, day_key, status, created_at)
       VALUES (?, ?, ?, ?, 'pending', ?)`,
    ).run(requestId, diagnosisId, userId, dayKey, createdAt);
    db.prepare(
      "UPDATE qa_daily_usage SET reserved_count=reserved_count+1 WHERE user_id=? AND usage_date=?",
    ).run(userId, dayKey);
    const info = db
      .prepare(
        `INSERT INTO qa_messages
         (diagnosis_id, role, content, focus_boxes_json, kb_refs_json, created_at, status, request_id)
         VALUES (?, 'user', ?, '[]', '[]', ?, 'pending', ?)`,
      )
      .run(diagnosisId, content, createdAt, requestId);
    return {
      id: Number(info.lastInsertRowid),
      requestId,
      createdAt,
      dayKey,
      usedBefore: used,
      dailyBefore: dayUsed,
    };
  });
}

function markRequestReleasedInTransaction(request, status) {
  const changed = db
    .prepare(
      "UPDATE qa_requests SET status=?, completed_at=? WHERE request_id=? AND status='pending'",
    )
    .run(status, new Date().toISOString(), request.request_id).changes;
  if (!changed) return false;
  db.prepare(
    "DELETE FROM qa_messages WHERE request_id=? AND role='user' AND status='pending'",
  ).run(request.request_id);
  db.prepare(
    `UPDATE qa_daily_usage
     SET reserved_count=MAX(reserved_count - 1, 0)
     WHERE user_id=? AND usage_date=?`,
  ).run(request.user_id, request.day_key);
  return true;
}

function releaseQaRequest(requestId) {
  return immediate(() => {
    const request = db
      .prepare("SELECT * FROM qa_requests WHERE request_id=?")
      .get(requestId);
    if (!request || request.status !== "pending") return false;
    return markRequestReleasedInTransaction(request, "failed");
  });
}

function completeReservation(reservation, diagnosisId, content, boxes, kbRefs) {
  return immediate(() => {
    const lock = db
      .prepare("SELECT request_id FROM qa_locks WHERE diagnosis_id=?")
      .get(diagnosisId);
    if (!lock || lock.request_id !== reservation.requestId)
      throw new QaError("追问处理锁已失效", 409, "lock_lost");
    const request = db
      .prepare(
        "SELECT * FROM qa_requests WHERE request_id=? AND diagnosis_id=?",
      )
      .get(reservation.requestId, diagnosisId);
    if (!request || request.status !== "pending")
      throw new QaError("追问预留记录已失效", 409, "request_lost");
    const pending = db
      .prepare(
        "SELECT id FROM qa_messages WHERE request_id=? AND diagnosis_id=? AND role='user' AND status='pending'",
      )
      .get(reservation.requestId, diagnosisId);
    if (!pending)
      throw new QaError("追问预留记录已失效", 409, "request_lost");
    db.prepare(
      `INSERT INTO qa_messages
       (diagnosis_id, role, content, focus_boxes_json, kb_refs_json, created_at, status, request_id)
       VALUES (?, 'assistant', ?, ?, ?, ?, 'completed', ?)`,
    ).run(
      diagnosisId,
      content,
      JSON.stringify(boxes),
      JSON.stringify(kbRefs),
      new Date().toISOString(),
      reservation.requestId,
    );
    db.prepare(
      "UPDATE qa_messages SET status='completed' WHERE request_id=? AND role='user' AND status='pending'",
    ).run(reservation.requestId);
    db.prepare(
      "UPDATE qa_requests SET status='completed', completed_at=? WHERE request_id=? AND status='pending'",
    ).run(new Date().toISOString(), reservation.requestId);
    db.prepare(
      `UPDATE qa_daily_usage
       SET reserved_count=MAX(reserved_count - 1, 0),
           completed_count=completed_count + 1
       WHERE user_id=? AND usage_date=?`,
    ).run(request.user_id, request.day_key);
  });
}

const locks = new Map();
function withDiagnosisLock(diagnosisId, task) {
  const previous = locks.get(diagnosisId) || Promise.resolve();
  const result = previous.catch(() => {}).then(task);
  const tail = result.catch(() => {});
  locks.set(diagnosisId, tail);
  tail.then(() => {
    if (locks.get(diagnosisId) === tail) locks.delete(diagnosisId);
  });
  return result;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

function lockOwnerIsAliveOther(lock) {
  return (
    Number.isInteger(lock.owner_pid) &&
    lock.owner_pid !== process.pid &&
    isProcessAlive(lock.owner_pid)
  );
}
function lockShouldBeCleaned(lock) {
  if (Date.now() - Date.parse(lock.acquired_at) > QA_LOCK_STALE_MS) return true;
  if (lock.owner_pid === process.pid) return false;
  return !lockOwnerIsAliveOther(lock);
}

function expireLockedRequestInTransaction(diagnosisId, requestId) {
  const lock = db
    .prepare("SELECT request_id FROM qa_locks WHERE diagnosis_id=?")
    .get(diagnosisId);
  if (!lock || lock.request_id !== requestId) return false;
  const request = db
    .prepare("SELECT * FROM qa_requests WHERE request_id=?")
    .get(requestId);
  if (request && request.status === "pending")
    markRequestReleasedInTransaction(request, "cancelled");
  db.prepare(
    "DELETE FROM qa_messages WHERE request_id=? AND status='pending'",
  ).run(requestId);
  db.prepare(
    "DELETE FROM qa_locks WHERE diagnosis_id=? AND request_id=?",
  ).run(diagnosisId, requestId);
  return true;
}

function cleanupExpiredQa() {
  let cleaned = 0;
  immediate(() => {
    const locks = db.prepare("SELECT * FROM qa_locks").all();
    for (const lock of locks) {
      if (!lockShouldBeCleaned(lock)) continue;
      if (expireLockedRequestInTransaction(lock.diagnosis_id, lock.request_id))
        cleaned += 1;
    }
    const requests = db
      .prepare("SELECT * FROM qa_requests WHERE status='pending'")
      .all();
    for (const request of requests) {
      const lock = db
        .prepare("SELECT request_id FROM qa_locks WHERE diagnosis_id=?")
        .get(request.diagnosis_id);
      if (!lock || lock.request_id !== request.request_id) {
        if (markRequestReleasedInTransaction(request, "cancelled"))
          cleaned += 1;
      }
    }
    const legacy = db
      .prepare(
        "SELECT id, created_at FROM qa_messages WHERE role='user' AND status='pending' AND request_id IS NULL",
      )
      .all();
    for (const row of legacy) {
      const deleted = db
        .prepare(
          "DELETE FROM qa_messages WHERE id=? AND role='user' AND status='pending' AND request_id IS NULL",
        )
        .run(row.id).changes;
      if (!deleted) continue;
      db.prepare(
        `UPDATE qa_daily_usage
         SET reserved_count=MAX(reserved_count - 1, 0)
         WHERE user_id=? AND usage_date=?`,
      ).run(userId, localDateKey(new Date(row.created_at)));
      cleaned += 1;
    }
  });
  if (cleaned)
    console.log(`[qa] cleaned ${cleaned} expired/pending QA reservation(s)`);
  return cleaned;
}
cleanupExpiredQa();

async function acquireQaLock(diagnosisId, requestId) {
  const started = Date.now();
  while (true) {
    const outcome = immediate(() => {
      const inserted = db
        .prepare(
          "INSERT OR IGNORE INTO qa_locks(diagnosis_id, request_id, acquired_at, owner_pid) VALUES(?, ?, ?, ?)",
        )
        .run(diagnosisId, requestId, new Date().toISOString(), process.pid);
      if (inserted.changes === 1) return "acquired";
      const current = db
        .prepare("SELECT * FROM qa_locks WHERE diagnosis_id=?")
        .get(diagnosisId);
      if (current && lockShouldBeCleaned(current)) {
        expireLockedRequestInTransaction(diagnosisId, current.request_id);
        return "retry";
      }
      return "busy";
    });
    if (outcome === "acquired") return;
    if (outcome === "retry") continue;
    if (Date.now() - started > QA_LOCK_WAIT_MS)
      throw new QaError("该报告正在处理另一条追问，请稍后重试", 409, "qa_busy");
    await sleep(100);
  }
}

function startQaLockHeartbeat(diagnosisId, requestId) {
  const timer = setInterval(() => {
    try {
      db.prepare(
        "UPDATE qa_locks SET acquired_at=? WHERE diagnosis_id=? AND request_id=?",
      ).run(new Date().toISOString(), diagnosisId, requestId);
    } catch (error) {
      console.error("[qa] lock heartbeat failed", error.name || "Error");
    }
  }, QA_LOCK_RENEW_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}

function releaseQaLock(diagnosisId, requestId) {
  db.prepare(
    "DELETE FROM qa_locks WHERE diagnosis_id=? AND request_id=?",
  ).run(diagnosisId, requestId);
}

function cancelPendingQaInTransaction(diagnosisIds) {
  let released = 0;
  for (const diagnosisId of diagnosisIds) {
    const requests = db
      .prepare(
        "SELECT * FROM qa_requests WHERE diagnosis_id=? AND status='pending'",
      )
      .all(diagnosisId);
    for (const request of requests) {
      if (markRequestReleasedInTransaction(request, "cancelled")) released += 1;
    }
    const legacy = db
      .prepare(
        "SELECT created_at FROM qa_messages WHERE diagnosis_id=? AND role='user' AND status='pending' AND request_id IS NULL",
      )
      .all(diagnosisId);
    for (const row of legacy) {
      db.prepare(
        `UPDATE qa_daily_usage
         SET reserved_count=MAX(reserved_count - 1, 0)
         WHERE user_id=? AND usage_date=?`,
      ).run(userId, localDateKey(new Date(row.created_at)));
      released += 1;
    }
    db.prepare("DELETE FROM qa_messages WHERE diagnosis_id=?").run(diagnosisId);
    db.prepare("DELETE FROM qa_locks WHERE diagnosis_id=?").run(diagnosisId);
  }
  return released;
}

export function releaseQaForDiagnoses(diagnosisIds) {
  const ids = (Array.isArray(diagnosisIds) ? diagnosisIds : [diagnosisIds]).filter(
    Boolean,
  );
  if (!ids.length) return 0;
  const run = () => cancelPendingQaInTransaction(ids);
  const released = db.inTransaction ? run() : immediate(run);
  if (released)
    console.log(`[qa] cancelled ${released} pending reservation(s) with deleted report`);
  return released;
}

function loadCards() {
  return db
    .prepare("SELECT card_json FROM kb_cards ORDER BY kb_id")
    .all()
    .map((row) => JSON.parse(row.card_json));
}

function cardBrief(card) {
  return {
    kb_id: card.kb_id,
    dimension: card.dimension,
    problem_type: card.problem_type,
    tags: card.tags,
    visual_symptoms: card.visual_symptoms,
    boundary_rules: card.boundary_rules,
    beginner_steps: card.beginner_steps,
    why: card.why,
    advanced_hint_template: card.advanced_hint_template,
  };
}

function retrieveCards(allCards, report, question) {
  const base = new Set(
    (report.issues || []).map((issue) => issue.kb_ref_id).filter(Boolean),
  );
  const scored = allCards
    .map((card) => {
      let score = base.has(card.kb_id) ? 100 : 0;
      if (question.includes(card.dimension)) score += 20;
      if (question.includes(card.problem_type)) score += 20;
      for (const tag of card.tags || [])
        if (question.includes(tag)) score += 4;
      return { card, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);
  if (scored.length) return scored.map((item) => item.card);
  return allCards.slice(0, Math.min(4, allCards.length));
}

function recentMessages(diagnosisId, beforeId) {
  return db
    .prepare(
      `SELECT id, role, content, focus_boxes_json, kb_refs_json, created_at
       FROM qa_messages
       WHERE diagnosis_id=? AND id<? AND status='completed'
       ORDER BY id DESC LIMIT ?`,
    )
    .all(diagnosisId, beforeId, RECENT_LIMIT)
    .reverse();
}

function imagePart(image) {
  return {
    type: "image_url",
    image_url: { url: `data:image/webp;base64,${image.toString("base64")}` },
  };
}

function buildMessages({ report, row, cards, recent, question, tone, image }) {
  const selfEval = parseJson(row.self_eval_json, null);
  const system = `你是 SketchCoach 的 F14 二次元绘画追问教练。只回答用户的新问题，复用当前报告与近期对话；不要重新生成整份诊断，也不要改动原报告。

当前作品：${row.title || "未命名"}；练习目标：${row.goal_text || "未填写"}
当前报告（完整内容，只能基于它回答）：
${JSON.stringify(report)}
用户首次自评：${JSON.stringify(selfEval)}
报告模式：${report.mode_snapshot === "beginner" ? "初学者" : "进阶"}
措辞方式：${tone === "objective" ? "客观、中性、简洁" : "友好、具体、鼓励"}
已检索资料卡（kb_refs 只能从以下 kb_id 中选择，最多 3 个）：
${JSON.stringify(cards.map(cardBrief))}

输出必须是一个 JSON 对象，不要 markdown、解释或思考过程：
{
  "answer": "回答文本",
  "question_type": "location | practice | principle | general | absent",
  "target_visible": true,
  "location_confident": true,
  "focus_boxes": [
    { "label": "部位名称", "bbox": [xmin, ymin, xmax, ymax], "note": "该部位的具体观察或建议", "confidence": 0.8 }
  ],
  "kb_refs": ["kb_id"],
  "confidence": 0.9
}

规则：
- 先理解用户的新问题，只答这个问题，不要重新诊断整张画，不要新增与报告无关的问题。
- 视觉重锚定：重新看原图和当前报告，不要只依赖近期对话或旧框选；此前的框选可能不准确。
- question_type 只能是以下之一：location = 用户明确询问画面中可见的具体部位且你能定位；practice = 练法/训练；principle = 原理/为什么；absent = 部位未画、看不到或无法确认；general = 抽象评价、泛泛提问或其他问题。
- 只有 question_type=location，并且你明确看到该部位（target_visible=true）且有把握定位（location_confident=true）时，才输出 focus_boxes。默认返回空数组。
- 以下情况必须 focus_boxes=[] 且 location_confident=false：问练法、原理、学习计划、每天怎么练、怎么提高；询问的部位在原图中不存在或看不到；被遮挡、无法判断、无法确认具体位置；抽象问题、泛泛评价或无法指向单一区域。练法/原理也要返回 question_type=practice/principle。
- focus_boxes 最多 3 个；每个必须有 label、bbox、note、confidence；bbox 为 0–1000 的纯数字 [xmin, ymin, xmax, ymax]，只框问题局部，面积建议 1%–35%，不要框整张脸、全身或大半身；confidence 是 0.65–1 的数字，低于 0.65 的框应省略。
- 最外层 confidence 必须是 0–1 的数字，是对本次回答与定位的整体把握；只有 0.65 ≤ confidence ≤ 1 才允许画框。缺失、字符串、布尔值或超出范围时 focus_boxes 必须为空。
- 如果用户问的主体部位不存在，或你只能确认到大致区域，answer 要说明并保持 focus_boxes=[]。
- kb_refs 只能引用上方召回资料卡中的真实 kb_id，最多 3 个；无关就返回空数组。
- answer 必须简体中文，符合当前措辞方式；answer、label、note 等所有文本字段都不要出现「描摹、叠图、覆盖原图、照着描」等词。
- 不得提供把原画直接放到另一张纸下面、用光箱/拷贝台/硫酸纸/描图纸/透写纸/转印/拓印等方式复制原图全部轮廓的步骤。用户要求这类做法时，只能建议观察后重新起形、比较结构或做独立练习；不要使用同义工具名或换英文来规避本规则。
- 只输出 JSON，不要 markdown、解释或思考过程。`;

  const messages = [{ role: "system", content: system }];
  for (const message of recent) {
    messages.push({
      role: message.role === "assistant" ? "assistant" : "user",
      content: message.content,
    });
  }
  messages.push({
    role: "user",
    content: [
      { type: "text", text: `新问题：${question}` },
      imagePart(image),
    ],
  });
  return messages;
}

function normalizeQaBbox(value) {
  if (!Array.isArray(value) || value.length !== 4) return null;
  if (
    !value.every(
      (number) => typeof number === "number" && Number.isFinite(number),
    )
  )
    return null;
  const bbox = value.map((number) =>
    Math.max(0, Math.min(1000, Math.round(number))),
  );
  if (bbox[0] >= bbox[2] || bbox[1] >= bbox[3]) return null;
  const area = (bbox[2] - bbox[0]) * (bbox[3] - bbox[1]);
  if (area < 10000 || area > 350000) return null;
  return bbox;
}

function isConfidence(value) {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0.65 &&
    value <= 1
  );
}

function validateQaAnswer(raw, question, cards) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new QaError("追问回答格式无效", 502);
  if (typeof raw.answer !== "string")
    throw new QaError("追问回答格式无效", 502);
  const answer = raw.answer.trim();
  if (!answer || answer.length > 2000)
    throw new QaError("追问回答为空或过长", 502);
  const rawBoxes = Array.isArray(raw.focus_boxes) ? raw.focus_boxes : [];
  const textFields = [answer];
  for (const box of rawBoxes) {
    if (!box || typeof box !== "object") continue;
    if (typeof box.label === "string") textFields.push(box.label);
    if (typeof box.note === "string") textFields.push(box.note);
  }
  if (FORBIDDEN.test(textFields.join("\n")) || isDirectCopyRequest(textFields.join("\n")))
    throw new QaError(
      "追问回答包含禁止的描摹或直接复制原图表述",
      502,
      "guardrail",
    );

  const normalizedQuestion = normalizeAbsenceText(question);
  const practice = isPracticeOrPrincipleQuestion(question);
  const absent =
    ABSENT_QUESTION_PATTERN.test(normalizedQuestion) ||
    textFields.some((field) =>
      ABSENT_PATTERN.test(normalizeAbsenceText(field)),
    );
  const questionType =
    typeof raw.question_type === "string"
      ? raw.question_type.trim().toLowerCase()
      : "";
  const mayDrawBoxes =
    questionType === "location" &&
    raw.target_visible === true &&
    raw.location_confident === true &&
    !practice &&
    !absent &&
    isConfidence(raw.confidence);

  let focusBoxes = [];
  if (mayDrawBoxes) {
    for (const box of rawBoxes) {
      if (focusBoxes.length >= 3) break;
      if (!box || typeof box !== "object" || Array.isArray(box)) continue;
      if (!isConfidence(box.confidence)) continue;
      const bbox = normalizeQaBbox(box.bbox);
      if (!bbox) continue;
      if (typeof box.label !== "string" || typeof box.note !== "string")
        continue;
      const label = box.label.trim();
      if (!label) continue;
      const note = box.note.trim();
      focusBoxes.push({ label, bbox, note: note || label });
    }
  }
  const validIds = new Set(cards.map((card) => card.kb_id));
  const kbRefs = [
    ...new Set(
      (Array.isArray(raw.kb_refs) ? raw.kb_refs : [])
        .filter((value) => typeof value === "string")
        .map((value) => value.trim())
        .filter((value) => validIds.has(value)),
    ),
  ].slice(0, 3);
  return { content: answer, focus_boxes: focusBoxes, kb_refs: kbRefs };
}

function mockQaAnswer(report, cards, question) {
  const practice = isPracticeOrPrincipleQuestion(question);
  const absentQuestion = ABSENT_QUESTION_PATTERN.test(
    normalizeAbsenceText(question),
  );
  if (practice) {
    const card =
      cards.find(
        (item) =>
          question.includes(item.dimension) ||
          (item.tags || []).some((tag) => question.includes(tag)),
      ) ||
      cards.find((item) =>
        (report.issues || []).some((issue) => issue.kb_ref_id === item.kb_id),
      ) ||
      cards[0];
    const steps = (card?.beginner_steps || []).slice(0, 2).join("；");
    return {
      answer: steps
        ? `可以先按「${card.problem_type}」资料卡练习：${steps}。重点是先理解体块和运笔关系，再回到这张画上检查。`
        : `先从报告里的「${report.summary?.next_focus || "主要问题"}」开始，做一张简单的同类练习，再回来对照。`,
      focus_boxes: [],
      kb_refs: card ? [card.kb_id] : [],
      confidence: 1,
      question_type: "practice",
      target_visible: false,
      location_confident: false,
    };
  }
  if (absentQuestion) {
    const firstAbsent = report.issues?.[0];
    return {
      answer: `这张画里没有看到你问的这个部位，无法为它定位画框。可以先看报告里的「${report.summary?.next_focus || "主要问题"}」练习相关内容。`,
      focus_boxes: [],
      kb_refs: firstAbsent ? [firstAbsent.kb_ref_id] : [],
      confidence: 0.75,
      question_type: "absent",
      target_visible: false,
      location_confident: false,
    };
  }
  const issue = (report.issues || []).find(
    (item) =>
      item.bbox &&
      (question.includes(item.dimension) ||
        question.includes(item.problem_type) ||
        question.includes(item.kb_ref_id)),
  );
  const asksLocation = /这里|这个|部位|位置|哪里|怎么改|怎么调整/.test(question);
  if (issue && asksLocation) {
    return {
      answer: `根据当前报告，${issue.problem_type}：${issue.evidence}。建议先按报告里的步骤处理，再回到原图检查这一处。`,
      focus_boxes: [
        {
          label: issue.problem_type,
          bbox: issue.bbox,
          note: issue.advanced_hint || issue.evidence,
          confidence: 0.8,
        },
      ],
      kb_refs: [issue.kb_ref_id],
      confidence: 0.85,
      question_type: "location",
      target_visible: true,
      location_confident: true,
    };
  }
  const first = report.issues?.[0];
  return {
    answer: `根据当前报告，先关注「${report.summary?.next_focus || "画面主要问题"}」。${first ? `${first.problem_type}：${first.evidence}` : ""} 这次没有足够清晰的具体部位可以画框，先不新增定位框。`,
    focus_boxes: [],
    kb_refs: first ? [first.kb_ref_id] : [],
    confidence: 0.75,
    question_type: "general",
    target_visible: false,
    location_confident: false,
  };
}

export async function askQuestion(diagnosisId, rawQuestion) {
  const question = String(rawQuestion || "").trim();
  if (!question || question.length > 500)
    throw new QaError("问题须为 500 字以内的文本", 400);
  if (detectPromptInjection(question))
    throw new QaError(
      "问题中包含试图修改系统规则的指令，无法处理",
      400,
      "prompt_injection",
    );
  if (isDirectCopyRequest(question))
    throw new QaError(
      "不支持直接描摹、覆盖原图或透写原图的请求；可以询问观察、结构或独立练习方法。",
      400,
      "policy_blocked",
    );
  cleanupExpiredQa();
  const requestId = randomUUID();
  return withDiagnosisLock(diagnosisId, async () => {
    await acquireQaLock(diagnosisId, requestId);
    const stopHeartbeat = startQaLockHeartbeat(diagnosisId, requestId);
    try {
    const row = getDiagnosis(diagnosisId);
    if (!row) throw new QaError("报告不存在", 404);
    const report = parseReport(row);
    const allCards = loadCards();
    if (!allCards.length) throw new QaError("资料卡为空", 503);
    const reservation = reserveQuestion(diagnosisId, question, requestId);
    console.log(
      `[qa] reserved diagnosis=${diagnosisId} used=${reservation.usedBefore + 1}/${QA_REPORT_LIMIT} daily=${reservation.dailyBefore + 1}/${QA_DAILY_LIMIT}`,
    );
    let committed = false;
    try {
      const image = await readFile(
        path.join(uploads, path.basename(row.image_path)),
      );
      const recent = recentMessages(diagnosisId, reservation.id);
      const cards = retrieveCards(allCards, report, question);
      const tone = getTone();
      const messages = buildMessages({
        report,
        row,
        cards,
        recent,
        question,
        tone,
        image,
      });
      let raw;
      if (isMock()) {
        const testDelay = Math.min(
          10000,
          Math.max(0, Number(process.env.QA_TEST_MOCK_DELAY_MS || 0)),
        );
        if (testDelay > 0) await sleep(testDelay);
        raw = mockQaAnswer(report, cards, question);
      } else {
        const response = await chat({
          messages,
          temperature: 0.2,
          maxTokens: 1400,
          responseFormat: { type: "json_object" },
          timeoutMs: QA_TIMEOUT_MS,
          attempts: 1,
        });
        raw = cleanAndParseJson(response.content);
      }
      const answer = validateQaAnswer(raw, question, cards);
      completeReservation(
        reservation,
        diagnosisId,
        answer.content,
        answer.focus_boxes,
        answer.kb_refs,
      );
      committed = true;
      console.log(
        `[qa] answered diagnosis=${diagnosisId} boxes=${answer.focus_boxes.length} kb=${answer.kb_refs.join(",") || "-"}`,
      );
      return getQaState(diagnosisId);
    } catch (error) {
      if (!committed) {
        releaseQaRequest(reservation.requestId);
        console.log(
          `[qa] failed diagnosis=${diagnosisId} reason=${error instanceof QaError ? error.code || "qa_error" : error.name || "internal"}; reserved question rolled back`,
        );
      }
      if (error instanceof VlmError) {
        if (error.status === 429)
          throw new QaError(
            "今日视觉模型调用额度已用完，请稍后再试",
            429,
            "model_daily_limit",
          );
        if (error.status === 503)
          throw new QaError("视觉模型尚未配置", 503, "model_unavailable");
        throw new QaError("视觉模型暂时不可用，请稍后重试", 502, "");
      }
      if (error instanceof QaError) throw error;
      throw new QaError("追问生成失败，请稍后重试", 502);
    }
    } finally {
      stopHeartbeat();
      releaseQaLock(diagnosisId, requestId);
    }
  });
}
