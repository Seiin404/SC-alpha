import express from "express";
import multer from "multer";
import sharp from "sharp";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { readFile, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import {
  db,
  getMode,
  getTone,
  hasDiagnosed,
  history,
  versions,
  root,
  uploads,
  userId,
} from "./db.js";
import { mockDiagnose, validateReport } from "./report.js";
import { diagnoseArtwork } from "./services/diagnosePipeline.js";
import { VlmError, isMock } from "./services/vlmClient.js";

const referenceDir = path.join(root, "server/assets/references");
const referenceCatalog = JSON.parse(
  readFileSync(path.join(referenceDir, "references.json"), "utf8"),
);
const benchmarkDir = path.join(referenceDir, "benchmarks");
const benchmarkCatalogPath = path.join(benchmarkDir, "benchmarks.json");
const benchmarkCatalog = (
  existsSync(benchmarkCatalogPath)
    ? JSON.parse(readFileSync(benchmarkCatalogPath, "utf8"))
    : []
).filter((item) =>
  [item.file, item.thumb].every((file) => {
    if (!file) return false;
    const candidate = path.join(benchmarkDir, file);
    return existsSync(candidate) && statSync(candidate).size > 0;
  }),
);
const benchmarkFiles = new Set(
  benchmarkCatalog.flatMap((item) => [item.file, item.thumb]),
);

const app = express();
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.set({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  if (!["localhost", "127.0.0.1", "[::1]"].includes(req.hostname))
    return res.sendStatus(403);
  if (
    req.method === "POST" &&
    req.headers.origin &&
    !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(
      req.headers.origin,
    )
  )
    return res.sendStatus(403);
  next();
});
app.use(express.json({ limit: "16kb" }));
const bad = (res, message) => res.status(400).json({ error: message });
const missing = (res) => res.status(404).json({ error: "找不到这件作品" });
const owned = (id) =>
  db.prepare("SELECT * FROM artworks WHERE id=? AND user_id=?").get(id, userId);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 5, fieldSize: 4096 },
});
app.get("/api/health", (req, res) =>
  res.json({ ok: true, service: "sketchcoach-api" }),
);
app.get("/api/mode", (req, res) =>
  res.json({ mode: getMode(), tone: getTone() }),
);
app.post("/api/mode", (req, res) => {
  const mode = req.body?.mode;
  if (!["beginner", "advanced"].includes(mode))
    return bad(res, "请选择有效的练习模式");
  db.prepare("UPDATE users SET mode=? WHERE id=?").run(mode, userId);
  res.json({ mode });
});
app.post("/api/tone", (req, res) => {
  const tone = req.body?.tone;
  if (!["friendly", "objective"].includes(tone))
    return bad(res, "请选择有效的措辞方式");
  db.prepare("UPDATE users SET tone=? WHERE id=?").run(tone, userId);
  res.json({ tone });
});
app.get("/api/kb", (req, res) => {
  const { dimension = null, tag = null } = req.query;
  if ([dimension, tag].some((v) => v !== null && typeof v !== "string"))
    return bad(res, "查询条件须为文本");
  const rows = db
    .prepare(
      `SELECT card_json FROM kb_cards WHERE (? IS NULL OR dimension=?)
    AND (? IS NULL OR EXISTS(SELECT 1 FROM json_each(tags_json) WHERE value=?)) ORDER BY kb_id`,
    )
    .all(dimension, dimension, tag, tag);
  res.json(rows.map((row) => JSON.parse(row.card_json)));
});
app.get("/api/references", (req, res) => res.json(referenceCatalog));
app.get("/api/references/:file", (req, res) => {
  const file = path.basename(req.params.file);
  if (!referenceCatalog.some((ref) => ref.file === file))
    return res.status(404).json({ error: "找不到该参考图" });
  res.sendFile(path.join(referenceDir, file));
});
app.get("/api/benchmarks", (req, res) => res.json(benchmarkCatalog));
app.get("/api/benchmarks/:file", (req, res) => {
  const file = path.basename(req.params.file);
  if (!benchmarkFiles.has(file))
    return res.status(404).json({ error: "找不到该标杆作品" });
  res.sendFile(path.join(benchmarkDir, file));
});
app.get("/api/artworks", (req, res) => res.json(history()));
app.patch("/api/artworks/:id", (req, res) => {
  const artwork = owned(req.params.id);
  if (!artwork) return missing(res);
  const raw = req.body?.title;
  if (typeof raw !== "string") return bad(res, "作品名须为文本");
  const title = raw.trim();
  if (title.length > 40) return bad(res, "作品名最多 40 个字符");
  db.prepare("UPDATE artworks SET title=? WHERE id=?").run(
    title || null,
    artwork.id,
  );
  res.json(history().find((row) => row.id === artwork.id));
});
app.post("/api/artworks", upload.single("image"), async (req, res) => {
  if (!req.file) return bad(res, "请选择一张图片");
  const { goal_text = "", parent_artwork_id: parent } = req.body;
  if (typeof goal_text !== "string" || goal_text.length > 500)
    return bad(res, "练习目标最多 500 字");
  if (
    parent !== undefined &&
    (typeof parent !== "string" || !/^[1-9]\d*$/.test(parent) || !owned(parent))
  )
    return bad(res, "修订来源无效");
  let bytes;
  try {
    const img = sharp(req.file.buffer, { limitInputPixels: 40000000 });
    const meta = await img.metadata();
    if (!["jpeg", "png", "webp"].includes(meta.format))
      return bad(res, "支持 JPEG、PNG、WebP 图片");
    bytes = await img
      .rotate()
      .resize({
        width: 2400,
        height: 2400,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 90 })
      .toBuffer();
  } catch {
    return bad(res, "图片无法读取或像素过大");
  }
  const filename = randomUUID() + ".webp";
  const absolute = path.join(uploads, filename);
  await writeFile(absolute, bytes, { flag: "wx" });
  let id;
  try {
    id = db
      .prepare(
        "INSERT INTO artworks(user_id,image_path,goal_text,parent_artwork_id,created_at) VALUES(?,?,?,?,?)",
      )
      .run(
        userId,
        "uploads/" + filename,
        goal_text.trim(),
        parent ?? null,
        new Date().toISOString(),
      ).lastInsertRowid;
  } catch (error) {
    await unlink(absolute);
    throw error;
  }
  res.status(201).json(history().find((a) => a.id === id));
});
app.get("/api/artworks/:id/image", (req, res) => {
  const a = owned(req.params.id);
  if (!a) return missing(res);
  res.sendFile(path.join(uploads, path.basename(a.image_path)));
});
app.get("/api/artworks/:id", (req, res) => {
  const all = history();
  const a = all.find((row) => row.id === Number(req.params.id));
  if (!a) return missing(res);
  const d = db
    .prepare(
      "SELECT result_json FROM diagnoses WHERE artwork_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1",
    )
    .get(a.id);
  const diagnoses = db
    .prepare(
      `SELECT id, mode_snapshot, created_at FROM diagnoses
       WHERE artwork_id=? ORDER BY created_at DESC, rowid DESC`,
    )
    .all(a.id);
  res.json({
    ...a,
    versions: versions(a.id, all),
    requires_self_eval: !hasDiagnosed(),
    diagnosis: d ? JSON.parse(d.result_json) : null,
    diagnoses,
  });
});
app.post("/api/artworks/:id/diagnose", async (req, res) => {
  const a = owned(req.params.id);
  if (!a) return missing(res);
  const evaluation = req.body?.self_eval;
  if (
    evaluation != null &&
    (typeof evaluation !== "string" || evaluation.length > 1000)
  )
    return bad(res, "自评须为 1000 字以内的文本");
  if (!hasDiagnosed() && !evaluation?.trim())
    return bad(res, "首次诊断请先写下自评");
  const mode = getMode();
  let report;
  try {
    if (isMock()) {
      report = mockDiagnose(a, mode);
    } else {
      const image = await readFile(
        path.join(uploads, path.basename(a.image_path)),
      );
      report = await diagnoseArtwork(a, image);
    }
  } catch (error) {
    console.error("diagnose:", error.message, error.detail || "");
    if (error instanceof VlmError && error.status === 429)
      return res
        .status(429)
        .json({ error: "今日视觉模型调用额度已用完，请明天再试" });
    if (error instanceof VlmError && error.status === 503)
      return res.status(503).json({ error: "视觉模型未配置或资料库为空" });
    if (
      error instanceof VlmError &&
      /未生成可定位问题/.test(error.message)
    )
      return res
        .status(502)
        .json({ error: "本次没有生成可定位的问题，请重试" });
    if (
      error instanceof VlmError &&
      /超时|网络/.test(`${error.message} ${error.detail || ""}`)
    )
      return res.status(504).json({ error: "模型响应超时，请稍后重试" });
    return res
      .status(502)
      .json({ error: "视觉诊断服务暂时不可用，请稍后重试" });
  }
  db.prepare("INSERT INTO diagnoses VALUES(?,?,?,?,?,?)").run(
    report.diagnosis_id,
    a.id,
    report.mode_snapshot,
    evaluation?.trim() ? JSON.stringify(evaluation.trim()) : null,
    JSON.stringify(report),
    report.created_at,
  );
  db.prepare("UPDATE artworks SET hidden = 0 WHERE id = ?").run(a.id);
  res.status(201).json(report);
});
app.patch("/api/diagnoses/:diagnosisId/issues/:index/bbox", (req, res) => {
  const diagnosisId = req.params.diagnosisId;
  const index = Number(req.params.index);
  const row = db
    .prepare(
      `SELECT d.id, d.result_json FROM diagnoses d
       JOIN artworks a ON a.id = d.artwork_id
       WHERE d.id = ? AND a.user_id = ?`,
    )
    .get(diagnosisId, userId);
  if (!row) return res.status(404).json({ error: "报告不存在" });
  let report;
  try {
    report = JSON.parse(row.result_json);
  } catch {
    return res.status(500).json({ error: "报告数据损坏" });
  }
  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index >= (report.issues?.length || 0)
  )
    return bad(res, "问题不存在");
  const raw = req.body?.bbox;
  if (!Array.isArray(raw) || raw.length !== 4)
    return bad(res, "框选必须是四个坐标");
  const bbox = raw.map((value) =>
    Math.max(0, Math.min(1000, Math.round(Number(value)))),
  );
  if (!bbox.every(Number.isFinite)) return bad(res, "框选坐标无效");
  const area = (bbox[2] - bbox[0]) * (bbox[3] - bbox[1]);
  if (bbox[0] >= bbox[2] || bbox[1] >= bbox[3] || area < 1000 || area > 950000)
    return bad(res, "框选范围无效");
  report.issues[index].bbox = bbox;
  try {
    validateReport(report);
  } catch {
    return bad(res, "报告校验失败");
  }
  db.prepare("UPDATE diagnoses SET result_json = ? WHERE id = ?").run(
    JSON.stringify(report),
    diagnosisId,
  );
  res.json(report);
});
app.get("/api/diagnoses/:diagnosisId", (req, res) => {
  const row = db
    .prepare(
      `SELECT d.result_json FROM diagnoses d
       JOIN artworks a ON a.id = d.artwork_id
       WHERE d.id = ? AND a.user_id = ?`,
    )
    .get(req.params.diagnosisId, userId);
  if (!row) return res.status(404).json({ error: "报告不存在" });
  res.json(JSON.parse(row.result_json));
});
app.delete("/api/diagnoses/:diagnosisId", (req, res) => {
  const diagnosisId = req.params.diagnosisId;
  const row = db
    .prepare(
      `SELECT d.id, d.artwork_id FROM diagnoses d
       JOIN artworks a ON a.id = d.artwork_id
       WHERE d.id = ? AND a.user_id = ?`,
    )
    .get(diagnosisId, userId);
  if (!row) return res.status(404).json({ error: "报告不存在" });
  let remaining = 0;
  db.transaction(() => {
    db.prepare("DELETE FROM qa_messages WHERE diagnosis_id = ?").run(
      diagnosisId,
    );
    db.prepare("DELETE FROM diagnoses WHERE id = ?").run(diagnosisId);
    remaining = db
      .prepare("SELECT COUNT(*) AS count FROM diagnoses WHERE artwork_id = ?")
      .get(row.artwork_id).count;
    if (remaining === 0)
      db.prepare("UPDATE artworks SET hidden = 1 WHERE id = ?").run(
        row.artwork_id,
      );
  })();
  const latest = db
    .prepare(
      `SELECT result_json FROM diagnoses WHERE artwork_id=?
       ORDER BY created_at DESC, rowid DESC LIMIT 1`,
    )
    .get(row.artwork_id);
  res.json({
    ok: true,
    diagnosis: latest ? JSON.parse(latest.result_json) : null,
    hidden: remaining === 0,
  });
});
app.delete("/api/artworks/:id/diagnoses", (req, res) => {
  const a = owned(req.params.id);
  if (!a) return missing(res);
  const count = db
    .prepare("SELECT COUNT(*) AS count FROM diagnoses WHERE artwork_id=?")
    .get(a.id).count;
  if (!count) return bad(res, "没有可删除的诊断记录");
  db.transaction(() => {
    db.prepare(
      "DELETE FROM qa_messages WHERE diagnosis_id IN (SELECT id FROM diagnoses WHERE artwork_id=?)",
    ).run(a.id);
    db.prepare("DELETE FROM diagnoses WHERE artwork_id=?").run(a.id);
    db.prepare("UPDATE artworks SET hidden=1 WHERE id=?").run(a.id);
  })();
  res.json({ ok: true, deleted: count, hidden: true });
});
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof multer.MulterError)
    return res
      .status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400)
      .json({ error: "请上传一张 10 MB 以内的图片" });
  if (error.status && error.status < 500)
    return res.status(error.status).json({ error: "请求内容无效" });
  console.error(error.message);
  res.status(500).json({ error: "保存失败，请重试" });
});
const server = app.listen(Number(process.env.PORT ?? 3001), "127.0.0.1", () =>
  console.log("SketchCoach API http://127.0.0.1:" + server.address().port),
);
