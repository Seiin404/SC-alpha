import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyGuardrails } from "../services/guardrails.js";
import { validateReport } from "../report.js";

const sample = JSON.parse(
  readFileSync(new URL("../../diagnosis.sample.json", import.meta.url), "utf8"),
);
const sampleKbIds = new Set(sample.issues.map((issue) => issue.kb_ref_id));
const baseIssue = sample.issues[0];

function reportWith(issues, overrides = {}) {
  return {
    ...structuredClone(sample),
    ...overrides,
    issues,
  };
}

test("坏数据 1：倒置/过小/过大的 bbox 全部降级为 null", () => {
  const issues = [
    { ...structuredClone(baseIssue), bbox: [900, 900, 100, 100] },
    { ...structuredClone(baseIssue), bbox: [0, 0, 5, 5] },
    { ...structuredClone(baseIssue), bbox: [0, 0, 1000, 1000] },
  ];
  const { report, stats } = applyGuardrails(reportWith(issues), {
    mode: "beginner",
    validKbIds: sampleKbIds,
  });
  assert.equal(report.issues.length, 3);
  assert.ok(report.issues.every((issue) => issue.bbox === null));
  assert.ok(stats.bboxDropped >= 3);
  validateReport(report);
});

test("坏数据 2：低置信度与无效 kb_ref_id 被过滤，并补友好兜底总结", () => {
  const issues = [
    { ...structuredClone(baseIssue), confidence: 0.3 },
    { ...structuredClone(baseIssue), kb_ref_id: "NOT-IN-KB" },
  ];
  const { report, stats } = applyGuardrails(reportWith(issues), {
    mode: "beginner",
    validKbIds: sampleKbIds,
  });
  assert.equal(report.issues.length, 0);
  assert.equal(report.summary.three_sentences.length, 3);
  assert.ok(report.summary.next_focus);
  assert.equal(stats.confidenceFiltered, 1);
  assert.equal(stats.kbInvalid, 1);
  assert.equal(stats.fallbackSummary, true);
  validateReport(report);
});

test("坏数据 3：反描摹文本被改写，advanced 模式 beginner_advice 置 null", () => {
  const issues = [
    {
      ...structuredClone(baseIssue),
      evidence: "可以照着描一遍，再叠图覆盖原图。",
      beginner_advice: {
        steps: ["照着描一遍"],
        why: "照着描比较快。",
      },
    },
  ];
  const { report, stats } = applyGuardrails(
    reportWith(issues, { mode_snapshot: "advanced" }),
    { mode: "advanced", validKbIds: sampleKbIds },
  );
  assert.equal(report.issues.length, 1);
  assert.equal(report.issues[0].beginner_advice, null);
  assert.equal(stats.advancedAdviceNulled, 1);
  assert.ok(stats.tracingRewrites >= 3);
  assert.doesNotMatch(
    JSON.stringify(report),
    /描摹|照着描|叠图|覆盖原图/,
  );
  validateReport(report);
});

test("兼容性：第 1 课 diagnosis.sample.json 原样通过护栏与校验", () => {
  const { report, stats } = applyGuardrails(structuredClone(sample), {
    mode: "beginner",
    validKbIds: sampleKbIds,
  });
  assert.deepEqual(
    report.issues.map((issue) => issue.bbox),
    sample.issues.map((issue) => issue.bbox),
  );
  assert.deepEqual(
    report.issues.map((issue) => issue.beginner_advice),
    sample.issues.map((issue) => issue.beginner_advice),
  );
  assert.deepEqual(report.summary, sample.summary);
  assert.equal(stats.bboxDropped, 0);
  assert.equal(stats.confidenceFiltered, 0);
  assert.equal(stats.kbInvalid, 0);
  validateReport(report);
});
