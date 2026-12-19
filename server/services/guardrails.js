const DIMENSIONS = [
  "构图",
  "结构透视",
  "比例动态",
  "线条",
  "明暗",
  "空间质感",
];
const CODES = ["C1", "C2", "S1", "S2", "P1", "P2", "L1", "L2", "M1", "M2", "Q1", "Q2"];
const TRACE_PATTERN = /描摹|照着描|叠图|覆盖原图/g;
const FALLBACK_SENTENCES = [
  "这次没有足够可靠的画面证据来指出明确问题。",
  "这不代表画得没有问题，建议换一张主体完整、光线清晰的作品再试。",
  "先完成一张完整练习，再回来对比会更稳。",
];
const FALLBACK_FOCUS = "先完成一张主体完整、光线清晰的练习。";

function sanitizeString(value, stats) {
  return value.replace(TRACE_PATTERN, () => {
    stats.tracingRewrites += 1;
    return "参考";
  });
}

function deepSanitize(value, stats) {
  if (typeof value === "string") return sanitizeString(value, stats);
  if (Array.isArray(value)) return value.map((item) => deepSanitize(item, stats));
  if (value && typeof value === "object") {
    const output = {};
    for (const [key, item] of Object.entries(value))
      output[key] = deepSanitize(item, stats);
    return output;
  }
  return value;
}

function normalizeBbox(value, stats) {
  if (value === null || value === undefined) return null;
  if (!Array.isArray(value) || value.length !== 4) {
    stats.bboxDropped += 1;
    return null;
  }
  const numbers = value.map(Number);
  if (!numbers.every(Number.isFinite)) {
    stats.bboxDropped += 1;
    return null;
  }
  const clamped = numbers.map((number) =>
    Math.max(0, Math.min(1000, Math.round(number))),
  );
  if (clamped.some((number, index) => number !== numbers[index]))
    stats.bboxClamped += 1;
  if (clamped[0] >= clamped[2] || clamped[1] >= clamped[3]) {
    stats.bboxDropped += 1;
    return null;
  }
  const area = (clamped[2] - clamped[0]) * (clamped[3] - clamped[1]);
  if (area < 10000 || area > 950000) {
    stats.bboxDropped += 1;
    return null;
  }
  return clamped;
}

function buildAdvice(rawAdvice, mode, stats) {
  if (mode === "advanced") {
    if (rawAdvice !== undefined && rawAdvice !== null)
      stats.advancedAdviceNulled += 1;
    return null;
  }
  if (!rawAdvice || typeof rawAdvice !== "object") return null;
  const steps = Array.isArray(rawAdvice.steps)
    ? rawAdvice.steps
        .map((step) => String(step).trim())
        .filter(Boolean)
        .slice(0, 3)
    : [];
  const why = typeof rawAdvice.why === "string" ? rawAdvice.why.trim() : "";
  return steps.length || why ? { steps, why } : null;
}

function buildIssue(raw, mode, kbSet, stats) {
  if (!raw || typeof raw !== "object") {
    stats.issuesDropped += 1;
    return null;
  }
  if (raw.confidence !== undefined && raw.confidence !== null) {
    const confidence = Number(raw.confidence);
    if (!Number.isFinite(confidence) || confidence < 0.55) {
      stats.confidenceFiltered += 1;
      return null;
    }
  }
  const kbRef = String(raw.kb_ref_id ?? "").trim();
  if (!kbSet.has(kbRef)) {
    stats.kbInvalid += 1;
    return null;
  }
  const derivedId = kbRef.split("-")[0];
  const id = CODES.includes(derivedId)
    ? derivedId
    : CODES.includes(String(raw.id ?? "").trim())
      ? String(raw.id).trim()
      : "";
  if (!id || !DIMENSIONS.includes(String(raw.dimension ?? "").trim())) {
    stats.issuesDropped += 1;
    return null;
  }
  const problemType = String(raw.problem_type ?? "").trim();
  const evidence = String(raw.evidence ?? "").trim();
  const advancedHint = String(raw.advanced_hint ?? "").trim();
  const severityMap = {
    low: "low",
    medium: "medium",
    high: "high",
    轻度: "low",
    中度: "medium",
    明显: "high",
  };
  const severity = severityMap[String(raw.severity ?? "").trim().toLowerCase()];
  if (!problemType || evidence.length < 4 || advancedHint.length < 4 || !severity) {
    stats.issuesDropped += 1;
    return null;
  }
  const issue = {
    id,
    dimension: String(raw.dimension).trim(),
    problem_type: problemType,
    bbox: normalizeBbox(raw.bbox, stats),
    severity,
    evidence,
    kb_ref_id: kbRef,
    beginner_advice: buildAdvice(raw.beginner_advice, mode, stats),
    advanced_hint: advancedHint,
  };
  return deepSanitize(issue, stats);
}

function buildSummary(rawSummary, emptyIssues, stats) {
  const radar = {};
  for (const dimension of DIMENSIONS) {
    const value = Number(rawSummary?.radar?.[dimension]);
    radar[dimension] = Number.isFinite(value)
      ? Math.max(1, Math.min(5, Math.round(value)))
      : 3;
  }
  const rawSentences = Array.isArray(rawSummary?.three_sentences)
    ? rawSummary.three_sentences.map((sentence) => String(sentence).trim())
    : [];
  const validSentences =
    rawSentences.length === 3 && rawSentences.every(Boolean);
  const threeSentences = emptyIssues || !validSentences
    ? FALLBACK_SENTENCES
    : rawSentences;
  const rawFocus = String(rawSummary?.next_focus ?? "").trim();
  const nextFocus = emptyIssues || !rawFocus ? FALLBACK_FOCUS : rawFocus;
  if (emptyIssues || !validSentences || !rawFocus)
    stats.fallbackSummary = true;
  return deepSanitize(
    { three_sentences: threeSentences, next_focus: nextFocus, radar },
    stats,
  );
}

export function applyGuardrails(report, { mode, validKbIds } = {}) {
  const stats = {
    bboxDropped: 0,
    bboxClamped: 0,
    confidenceFiltered: 0,
    kbInvalid: 0,
    issuesDropped: 0,
    tracingRewrites: 0,
    advancedAdviceNulled: 0,
    fallbackSummary: false,
    modeAdjusted: false,
  };
  const safeMode = mode === "advanced" ? "advanced" : "beginner";
  const kbSet = validKbIds instanceof Set ? validKbIds : new Set(validKbIds || []);
  if (report?.mode_snapshot !== safeMode) stats.modeAdjusted = true;

  const rawIssues = Array.isArray(report?.issues) ? report.issues : [];
  const issues = rawIssues
    .map((issue) => buildIssue(issue, safeMode, kbSet, stats))
    .filter(Boolean);
  const summary = buildSummary(report?.summary, issues.length === 0, stats);

  return {
    report: {
      diagnosis_id: report?.diagnosis_id,
      artwork_id: report?.artwork_id,
      mode_snapshot: safeMode,
      created_at: report?.created_at,
      issues,
      summary,
    },
    stats,
  };
}
