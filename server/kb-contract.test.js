import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const cards = JSON.parse(
  readFileSync(new URL("../kb_cards.sample.json", import.meta.url), "utf8"),
);
const referenceDir = new URL("./assets/references/", import.meta.url);
const references = JSON.parse(
  readFileSync(new URL("references.json", referenceDir), "utf8"),
);

const FIELDS = [
  "kb_id",
  "dimension",
  "problem_type",
  "tags",
  "visual_symptoms",
  "boundary_rules",
  "beginner_steps",
  "why",
  "advanced_hint_template",
  "reference_assets",
];

// 编号、维度、问题类型、参考库标签须与《标注体系 v1》一致。
const CONTRACT = [
  ["C1", "构图", "主体重心偏移", ["构图", "三分法"]],
  ["C2", "构图", "留白与裁切不当", ["构图", "取景"]],
  ["S1", "结构透视", "透视消失点不统一", ["透视", "一点透视"]],
  ["S2", "结构透视", "体块结构不明确", ["体块", "结构"]],
  ["P1", "比例动态", "人体比例失调", ["人体比例", "头身比"]],
  ["P2", "比例动态", "动态线不连贯", ["动态线", "站姿"]],
  ["L1", "线条", "线条抖动 / 断续", ["线条", "长线练习"]],
  ["L2", "线条", "粗细层次单一", ["线条", "粗细"]],
  ["M1", "明暗", "明暗交界缺失", ["明暗", "交界线"]],
  ["M2", "明暗", "光影层次混乱", ["明暗", "色阶"]],
  ["Q1", "空间质感", "前后层次弱", ["空间", "遮挡"]],
  ["Q2", "空间质感", "材质表现单一", ["材质", "头发", "布料"]],
];

const BANNED = [
  "描",
  "叠图",
  "覆盖原图",
  "照着描",
  "模板",
  "有点怪",
  "不自然",
  "缺乏张力",
  "感觉",
  "别扭",
  "奇怪",
];
const FIX_VERBS = ["加粗", "减细", "重画", "移动", "改为", "调整", "修改"];
const nonEmpty = (value) => typeof value === "string" && value.trim().length > 0;

function validateCard(card, code, referenceTags) {
  assert.equal(
    Object.keys(card).sort().join("|"),
    [...FIELDS].sort().join("|"),
    `${card.kb_id} 字段不完整`,
  );
  assert.ok(
    card.kb_id.startsWith(code + "-"),
    `${card.kb_id} 编号前缀应为 ${code}-`,
  );
  assert.ok(
    Array.isArray(card.tags) && card.tags.length,
    `${card.kb_id} tags 不能为空`,
  );
  for (const tag of referenceTags)
    assert.ok(card.tags.includes(tag), `${card.kb_id} 缺少标签 ${tag}`);

  assert.ok(
    nonEmpty(card.visual_symptoms) && card.visual_symptoms.length >= 40,
    `${card.kb_id} visual_symptoms 需要具体画面依据`,
  );
  assert.ok(
    nonEmpty(card.boundary_rules) && card.boundary_rules.length >= 20,
    `${card.kb_id} boundary_rules 需要写明防误判边界`,
  );
  assert.ok(nonEmpty(card.why), `${card.kb_id} why 不能为空`);
  assert.ok(
    nonEmpty(card.advanced_hint_template),
    `${card.kb_id} advanced_hint_template 不能为空`,
  );
  assert.ok(
    Array.isArray(card.reference_assets),
    `${card.kb_id} reference_assets 应为数组`,
  );
  assert.ok(
    card.reference_assets.length >= 1,
    `${card.kb_id} 至少挂 1 张结构参考图`,
  );
  for (const file of card.reference_assets) {
    const reference = references.find((ref) => ref.file === file);
    assert.ok(reference, `${card.kb_id} 的参考图 ${file} 不在 references.json`);
    assert.ok(
      reference.kb_ids.includes(card.kb_id),
      `${file} 未关联 ${card.kb_id}`,
    );
    assert.ok(
      existsSync(new URL(file, referenceDir)),
      `${file} 文件不存在`,
    );
  }

  assert.ok(
    Array.isArray(card.beginner_steps) &&
      card.beginner_steps.length >= 1 &&
      card.beginner_steps.length <= 3,
    `${card.kb_id} 初学者步骤应为 1-3 步`,
  );
  let minutes = 0;
  for (const step of card.beginner_steps) {
    assert.ok(nonEmpty(step), `${card.kb_id} 步骤不能为空`);
    const match = step.match(/用\s*(\d+)\s*分钟/);
    assert.ok(match, `${card.kb_id} 步骤需标注分钟数：${step}`);
    minutes += Number(match[1]);
  }
  assert.ok(
    minutes >= 5 && minutes <= 10,
    `${card.kb_id} 初学者步骤总时长应为 5-10 分钟，当前 ${minutes}`,
  );

  const blob = JSON.stringify(card);
  for (const word of BANNED)
    assert.ok(!blob.includes(word), `${card.kb_id} 命中禁用词「${word}」`);
  for (const word of FIX_VERBS)
    assert.ok(
      !card.advanced_hint_template.includes(word),
      `${card.kb_id} 进阶提示泄露改法「${word}」`,
    );
}

test("12 类教研手册契约完整且可校验", () => {
  assert.ok(cards.length >= CONTRACT.length, "资料卡数量不得少于 12");
  assert.equal(
    new Set(cards.map((card) => card.kb_id)).size,
    cards.length,
    "kb_id 必须唯一",
  );
  assert.equal(references.length, 12, "结构参考图应为 12 张");
  assert.equal(
    new Set(references.map((ref) => ref.file)).size,
    references.length,
    "参考图文件名必须唯一",
  );
  for (const reference of references)
    assert.ok(
      existsSync(new URL(reference.file, referenceDir)),
      `${reference.file} 文件不存在`,
    );

  const known = new Set(
    CONTRACT.map(([, dimension, problem]) => `${dimension}|${problem}`),
  );
  for (const card of cards)
    assert.ok(
      known.has(`${card.dimension}|${card.problem_type}`),
      `${card.kb_id} 的维度/问题类型不在 12 类契约内`,
    );

  for (const [code, dimension, problem, referenceTags] of CONTRACT) {
    const matches = cards.filter(
      (card) =>
        card.dimension === dimension && card.problem_type === problem,
    );
    assert.ok(matches.length >= 1, `${code} ${problem} 缺少资料卡`);
    for (const card of matches) validateCard(card, code, referenceTags);
  }
});
