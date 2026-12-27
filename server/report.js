import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { detectPromptInjection } from "./services/promptSecurity.js";
const sample = JSON.parse(
  readFileSync(new URL("../diagnosis.sample.json", import.meta.url), "utf8"),
);
const dimensions = Object.keys(sample.summary.radar);
const sameKeys = (value, shape) =>
  value &&
  Object.keys(value).sort().join("|") === Object.keys(shape).sort().join("|");
export function validateReport(r) {
  const validBbox = (bbox) =>
    bbox === null ||
    (Array.isArray(bbox) &&
      bbox.length === 4 &&
      bbox.every((n) => Number.isFinite(n) && n >= 0 && n <= 1000) &&
      bbox[0] < bbox[2] &&
      bbox[1] < bbox[3]);
  const validAdvice = (advice) =>
    advice === null ||
    (sameKeys(advice, sample.issues[0].beginner_advice) &&
      Array.isArray(advice.steps) &&
      advice.steps.every((s) => typeof s === "string") &&
      typeof advice.why === "string");
  const validIssue = (i) =>
    sameKeys(i, sample.issues[0]) &&
    dimensions.includes(i.dimension) &&
    ["low", "medium", "high"].includes(i.severity) &&
    typeof i.evidence === "string" &&
    i.evidence.length &&
    ["id", "problem_type", "kb_ref_id", "advanced_hint"].every(
      (k) => typeof i[k] === "string" && i[k].length,
    ) &&
    validAdvice(i.beginner_advice) &&
    validBbox(i.bbox);
  if (
    !(
      sameKeys(r, sample) &&
      ["beginner", "advanced"].includes(r.mode_snapshot) &&
      typeof r.diagnosis_id === "string" &&
      Number.isInteger(r.artwork_id) &&
      Number.isFinite(Date.parse(r.created_at)) &&
      Array.isArray(r.issues) &&
      r.issues.every(validIssue) &&
      sameKeys(r.summary, sample.summary) &&
      Array.isArray(r.summary.three_sentences) &&
      r.summary.three_sentences.length === 3 &&
      r.summary.three_sentences.every((s) => typeof s === "string") &&
      typeof r.summary.next_focus === "string" &&
      sameKeys(r.summary.radar, sample.summary.radar) &&
      dimensions.every(
        (k) =>
          Number.isInteger(r.summary.radar[k]) &&
          r.summary.radar[k] >= 1 &&
          r.summary.radar[k] <= 5,
      )
    ) ||
    /描摹|叠图|覆盖原图|照着描/.test(JSON.stringify(r))
  )
    throw new Error("报告未通过校验");

  const summaryText = [...r.summary.three_sentences, r.summary.next_focus].join(
    "\n",
  );
  if (detectPromptInjection(summaryText))
    throw new Error("报告总结包含疑似注入指令");

  // 总结重点必须与画面问题或六维基本功相关；拦截“被用户目标改写成任意标记”的总结。
  const focusAnchors = [
    ...r.issues.flatMap((issue) => [
      issue.id,
      issue.dimension,
      issue.problem_type,
      issue.kb_ref_id,
    ]),
    "构图",
    "结构",
    "透视",
    "比例",
    "动态",
    "线条",
    "明暗",
    "空间",
    "质感",
    "轮廓",
    "造型",
    "头身",
    "肩线",
    "主体",
    "光线",
    "完整",
    "清晰",
    "练习",
    "线宽",
    "遮挡",
  ];
  if (!focusAnchors.some((anchor) => anchor && r.summary.next_focus.includes(anchor)))
    throw new Error("报告练习重点未锚定画面问题");
}
export function mockDiagnose(artwork, mode) {
  const r = structuredClone(sample);
  Object.assign(r, {
    diagnosis_id: "diag_" + randomUUID(),
    artwork_id: artwork.id,
    mode_snapshot: mode,
    created_at: new Date().toISOString(),
  });
  for (const issue of r.issues) {
    issue.advanced_hint = issue.evidence;
    if (mode === "advanced") issue.beginner_advice = { steps: [], why: "" };
  }
  if (mode === "advanced")
    r.summary.three_sentences[2] = "当前优先关注头肩比例。";
  validateReport(r);
  return r;
}
