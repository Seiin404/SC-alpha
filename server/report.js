import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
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
    /描摹|覆盖原图|照着描/.test(JSON.stringify(r))
  )
    throw new Error("报告未通过校验");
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
