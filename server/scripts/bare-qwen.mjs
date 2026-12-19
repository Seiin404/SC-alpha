import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import sharp from "sharp";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : fallback;
};
const artworkId = Number(opt("artwork", "2"));
const imageArg = opt("image", "");
const withKb = args.includes("--kb");
const model = process.env.QWEN_MODEL || "qwen3.7-plus";
const baseUrl = (
  process.env.QWEN_BASE_URL ||
  "https://cn-beijing.maas.qianwenaiapi.com/compatible-mode/v1"
).replace(/\/+$/, "");
const timeoutMs = Number(process.env.QWEN_TIMEOUT_MS || 180000);

const redact = (text) =>
  String(text || "").replace(/sk-[A-Za-z0-9._-]+/g, "sk-***");

function fail(message) {
  console.error(`ERROR: ${message}`);
  process.exit(1);
}

function readKey() {
  const fromEnv =
    process.env.DASHSCOPE_API_KEY ||
    process.env.QWEN_API_KEY ||
    process.env.API_KEY;
  if (fromEnv?.trim()) return fromEnv.trim();
  const file = path.join(root, "apikey.env");
  if (!existsSync(file)) return "";
  const text = readFileSync(file, "utf8");
  const named = text.match(
    /^\s*(?:DASHSCOPE_API_KEY|QWEN_API_KEY|API_KEY)\s*=\s*["']?([^"'\s#]+)/m,
  );
  if (named) return named[1];
  const bare = text.match(/sk-[A-Za-z0-9._-]{10,}/);
  return bare?.[0] || "";
}

function resolveImage() {
  if (imageArg) {
    const candidate = path.resolve(root, imageArg);
    if (!existsSync(candidate)) fail(`图片不存在：${candidate}`);
    return candidate;
  }
  const dbPath = path.join(root, "server/data/sketchcoach.sqlite");
  const db = new Database(dbPath, { readonly: true });
  const row = db
    .prepare("SELECT image_path FROM artworks WHERE id=?")
    .get(artworkId);
  db.close();
  if (!row) fail(`作品 #${artworkId} 不存在`);
  const candidate = path.join(root, "server", row.image_path);
  if (!existsSync(candidate)) fail(`作品图片不存在：${candidate}`);
  return candidate;
}

function parseRaw(text) {
  const trimmed = String(text || "").trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
  try {
    return JSON.parse(unfenced);
  } catch {
    const start = unfenced.indexOf("{");
    const end = unfenced.lastIndexOf("}");
    if (start >= 0 && end > start)
      return JSON.parse(unfenced.slice(start, end + 1));
    throw new Error("模型返回不是合法 JSON");
  }
}

function validate(issues) {
  const errors = [];
  if (!Array.isArray(issues)) {
    errors.push("缺少 issues 数组");
    return errors;
  }
  if (issues.length < 2 || issues.length > 4)
    errors.push(`issues 数量为 ${issues.length}，要求 2-4`);
  const fields = ["id", "problem_type", "bbox", "severity", "evidence"];
  issues.forEach((item, index) => {
    if (!item || typeof item !== "object") {
      errors.push(`issues[${index}] 不是对象`);
      return;
    }
    for (const field of fields)
      if (!(field in item)) errors.push(`issues[${index}] 缺少 ${field}`);
    const extra = Object.keys(item).filter((key) => !fields.includes(key));
    if (extra.length)
      errors.push(`issues[${index}] 多余字段：${extra.join(", ")}`);
    if (typeof item.id !== "string" || !item.id.trim())
      errors.push(`issues[${index}] id 为空`);
    if (typeof item.problem_type !== "string" || !item.problem_type.trim())
      errors.push(`issues[${index}] problem_type 为空`);
    if (!["low", "medium", "high"].includes(item.severity))
      errors.push(`issues[${index}] severity 无效：${item.severity}`);
    if (typeof item.evidence !== "string" || item.evidence.trim().length < 4)
      errors.push(`issues[${index}] evidence 过短`);
    if (!Array.isArray(item.bbox) || item.bbox.length !== 4)
      errors.push(`issues[${index}] bbox 必须是 4 个数`);
    else {
      item.bbox.forEach((value, bboxIndex) => {
        if (!Number.isInteger(value) || value < 0 || value > 1000)
          errors.push(
            `issues[${index}] bbox[${bboxIndex}] 不是 0-1000 整数：${value}`,
          );
      });
      if (item.bbox[0] >= item.bbox[2])
        errors.push(`issues[${index}] bbox xmin 必须小于 xmax`);
      if (item.bbox[1] >= item.bbox[3])
        errors.push(`issues[${index}] bbox ymin 必须小于 ymax`);
    }
  });
  return errors;
}

const key = readKey();
if (!key) fail("没有读取到 API Key");

const imagePath = resolveImage();
const image = await sharp(readFileSync(imagePath))
  .rotate()
  .resize({
    width: 2400,
    height: 2400,
    fit: "inside",
    withoutEnlargement: true,
  })
  .webp({ quality: 90 })
  .toBuffer();

const kbBrief = withKb
  ? JSON.parse(
      readFileSync(path.join(root, "kb_cards.sample.json"), "utf8"),
    ).map((card) => ({
      kb_id: card.kb_id,
      dimension: card.dimension,
      problem_type: card.problem_type,
      visual_symptoms: card.visual_symptoms,
      boundary_rules: card.boundary_rules,
      beginner_steps: card.beginner_steps,
    }))
  : [];

const system = `你是二次元绘画基本功诊断助手。只评六个维度：构图、结构透视、比例动态、线条、明暗、空间质感。只依据画面可观察事实，不评画风、题材或喜好。
输出必须是一个 JSON 对象，不能有 markdown、解释或思考过程。结构：
{"issues":[{"id":"P1","problem_type":"人体比例失调","bbox":[100,80,600,900],"severity":"medium","evidence":"头顶至下巴约占全身高度的 1/4.5，肩线紧贴下巴，颈部空间不足。"}]}
要求：
- issues 2–4 项，按严重度从高到低。
- 每项只包含 id、problem_type、bbox、severity、evidence 五个字段。
- bbox 必须是 4 个 0–1000 的归一化整数 [xmin, ymin, xmax, ymax]，原点左上角，xmin<xmax，ymin<ymax。它不是像素坐标：无论原图多宽多高，都必须映射到 0–1000。
- severity 只能是 low、medium、high。
- evidence 用中文写出部位和可观察差异。
- 不要输出 kb_ref_id、dimension、建议、评分、总结或其他字段。
- 再次强调：bbox 只接受 0–1000 整数，严禁输出 1450 这类像素坐标。
- 全部使用简体中文。`;

const userText = withKb
  ? `请诊断这张画，只返回 JSON 对象。

资料卡（来自 kb_cards.sample.json，用于约束 problem_type 与防误判边界；不要输出 kb_ref_id、dimension、建议等额外字段）：
${JSON.stringify(kbBrief)}

再次强调：bbox 必须是 0–1000 的归一化整数，禁止像素坐标。`
  : "请诊断这张画，只返回 JSON 对象。再次强调：bbox 必须是 0–1000 的归一化整数，禁止像素坐标。";

const messages = [
  { role: "system", content: system },
  {
    role: "user",
    content: [
      { type: "text", text: userText },
      {
        type: "image_url",
        image_url: { url: `data:image/webp;base64,${image.toString("base64")}` },
      },
    ],
  },
];

const started = performance.now();
const response = await fetch(`${baseUrl}/chat/completions`, {
  method: "POST",
  headers: {
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    model,
    messages,
    temperature: 0.2,
    max_tokens: 1200,
    enable_thinking: false,
    response_format: { type: "json_object" },
  }),
  signal: AbortSignal.timeout(timeoutMs),
});
if (!response.ok) {
  const detail = await response.text();
  fail(`模型接口返回 ${response.status}: ${redact(detail).slice(0, 500)}`);
}
const data = await response.json();
const latencyMs = Math.round(performance.now() - started);
const content = data.choices?.[0]?.message?.content || "";
const rawText = Array.isArray(content)
  ? content.map((part) => part.text || "").join("")
  : content;
const usage = data.usage ?? null;

console.log("=".repeat(64));
console.log(`image: ${imagePath}`);
console.log(`model: ${model}`);
console.log(`kb: ${withKb ? "kb_cards.sample.json" : "none"}`);
console.log(`prompt_version: bbox-strict-v2`);
console.log(`latency_ms: ${latencyMs}`);
console.log(`usage: ${usage ? JSON.stringify(usage) : "null"}`);
console.log("raw_text:");
console.log(redact(rawText));

let parsed = null;
let issues = null;
let errors = [];
try {
  parsed = parseRaw(rawText);
  issues = Array.isArray(parsed) ? parsed : parsed?.issues;
  errors = validate(issues);
} catch (error) {
  errors = [error.message];
}

console.log("parsed_issues:");
console.log(JSON.stringify(issues, null, 2));
console.log(`valid: ${errors.length === 0}`);
if (errors.length) {
  console.log("errors:");
  for (const error of errors) console.log(`- ${error}`);
}

const outputDir = path.join(root, "logs/bare-qwen");
mkdirSync(outputDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const baseName = `${stamp}-artwork-${artworkId}${withKb ? "-kb" : ""}`;
const payload = {
  image: imagePath,
  model,
  kb: withKb ? "kb_cards.sample.json" : "none",
  prompt_version: "bbox-strict-v2",
  latency_ms: latencyMs,
  usage,
  raw_text: redact(rawText),
  parsed,
  issues,
  valid: errors.length === 0,
  errors,
};
writeFileSync(
  path.join(outputDir, `${baseName}.json`),
  JSON.stringify(payload, null, 2),
);
const markdown = `# Bare Qwen diagnosis

- image: \`${imagePath}\`
- model: \`${model}\`
- kb: ${withKb ? "`kb_cards.sample.json`" : "none"}
- prompt_version: bbox-strict-v2
- latency_ms: ${latencyMs}
- usage: \`${usage ? JSON.stringify(usage) : "null"}\`
- valid: ${errors.length === 0}

## Raw text

~~~text
${redact(rawText)}
~~~

## Parsed issues

\`\`\`json
${JSON.stringify(issues, null, 2)}
\`\`\`
${errors.length ? `\n## Errors\n\n${errors.map((e) => `- ${e}`).join("\n")}\n` : ""}`;
writeFileSync(path.join(outputDir, `${baseName}.md`), markdown);
console.log(`saved: ${path.join(outputDir, `${baseName}.json`)}`);
