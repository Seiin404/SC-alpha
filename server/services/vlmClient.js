import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

function loadEnvFile(file) {
  if (!existsSync(file)) return;
  const text = readFileSync(file, "utf8");
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(
      /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/,
    );
    if (!match) continue;
    let value = match[2];
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    )
      value = value.slice(1, -1);
    if (process.env[match[1]] === undefined) process.env[match[1]] = value;
  }
}

// 允许不依赖启动参数自行加载 server/.env；已存在的环境变量优先。
loadEnvFile(path.join(root, "server/.env"));

const BASE_URL = (
  process.env.VLM_BASE_URL ||
  "https://cn-beijing.maas.qianwenaiapi.com/compatible-mode/v1"
).replace(/\/+$/, "");
const MODEL = process.env.VLM_MODEL || "qwen3.7-plus";
const TIMEOUT_MS = Number(process.env.VLM_TIMEOUT_MS || 120000);
const DAILY_LIMIT =
  process.env.VLM_DAILY_LIMIT === undefined
    ? 100
    : Number(process.env.VLM_DAILY_LIMIT);
const USAGE_FILE = path.join(root, "server/data/vlm-usage.json");

let cachedKey;

export class VlmError extends Error {
  constructor(message, status = 502, detail = "") {
    super(message);
    this.status = status;
    this.detail = detail;
  }
}

function readKey() {
  if (process.env.VLM_API_KEY?.trim())
    return (cachedKey = process.env.VLM_API_KEY.trim());
  const legacy = path.join(root, "apikey.env");
  if (!existsSync(legacy)) return (cachedKey = "");
  const text = readFileSync(legacy, "utf8");
  const named = text.match(
    /^\s*(?:VLM_API_KEY|DASHSCOPE_API_KEY|API_KEY)\s*=\s*["']?([^"'\s#]+)/m,
  );
  if (named) return (cachedKey = named[1]);
  const bare = text.match(/sk-[A-Za-z0-9._-]{10,}/);
  return (cachedKey = bare?.[0] || "");
}

function apiKey() {
  if (cachedKey === undefined) readKey();
  return cachedKey;
}

export function isMock() {
  return (
    /^(1|true|yes)$/i.test(String(process.env.USE_MOCK || "")) ||
    process.env.SKETCHCOACH_MODEL === "mock"
  );
}

export function getModelName() {
  return MODEL;
}

export function cleanAndParseJson(rawText) {
  const text = String(rawText ?? "").trim();
  if (!text) throw new VlmError("VLM 返回为空", 502);
  const unfenced = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
  try {
    return JSON.parse(unfenced);
  } catch {
    const objectStart = unfenced.indexOf("{");
    const arrayStart = unfenced.indexOf("[");
    const useObject =
      objectStart >= 0 && (arrayStart < 0 || objectStart < arrayStart);
    const start = useObject ? objectStart : arrayStart;
    const end = useObject
      ? unfenced.lastIndexOf("}")
      : unfenced.lastIndexOf("]");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(unfenced.slice(start, end + 1));
      } catch {
        // fall through
      }
    }
  }
  throw new VlmError("VLM 返回不是合法 JSON", 502);
}

function localDate() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

let memoryUsage = null;

function readUsage() {
  const today = localDate();
  if (memoryUsage?.date === today) return memoryUsage;
  try {
    if (existsSync(USAGE_FILE)) {
      const parsed = JSON.parse(readFileSync(USAGE_FILE, "utf8"));
      if (parsed?.date === today && Number.isInteger(parsed.count)) {
        memoryUsage = { date: today, count: parsed.count };
        return memoryUsage;
      }
    }
  } catch {
    // ignore corrupt usage file
  }
  memoryUsage = { date: today, count: 0 };
  return memoryUsage;
}

function writeUsage(state) {
  try {
    mkdirSync(path.dirname(USAGE_FILE), { recursive: true });
    const temp = `${USAGE_FILE}.tmp`;
    writeFileSync(temp, JSON.stringify(state), "utf8");
    renameSync(temp, USAGE_FILE);
  } catch {
    // quota still enforced in memory for this process
  }
}

function consumeQuota() {
  if (!Number.isFinite(DAILY_LIMIT) || DAILY_LIMIT <= 0) return;
  const state = readUsage();
  if (state.count >= DAILY_LIMIT) {
    throw new VlmError("今日 VLM 调用额度已用完", 429);
  }
  state.count += 1;
  writeUsage(state);
}

function redact(text) {
  return String(text || "").replace(/sk-[A-Za-z0-9._-]+/g, "sk-***");
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientNetworkError(error) {
  const code = error?.cause?.code || error?.code || "";
  return (
    error?.name === "TimeoutError" ||
    error?.name === "AbortError" ||
    [
      "ECONNRESET",
      "ECONNREFUSED",
      "ETIMEDOUT",
      "EAI_AGAIN",
      "ENOTFOUND",
      "UND_ERR_CONNECT_TIMEOUT",
      "UND_ERR_HEADERS_TIMEOUT",
      "UND_ERR_BODY_TIMEOUT",
      "UND_ERR_SOCKET",
    ].includes(code)
  );
}

export async function chat({
  messages,
  temperature = 0.2,
  maxTokens = 2400,
  responseFormat = { type: "json_object" },
  timeoutMs = TIMEOUT_MS,
  attempts = 1,
} = {}) {
  if (!Array.isArray(messages) || !messages.length)
    throw new VlmError("VLM 请求缺少 messages", 500);
  const key = apiKey();
  if (!key) throw new VlmError("未配置 VLM_API_KEY", 503);
  const maxAttempts = Math.max(
    1,
    Math.min(3, Number.isFinite(Number(attempts)) ? Number(attempts) : 1),
  );
  const timeout = Number.isFinite(Number(timeoutMs))
    ? Number(timeoutMs)
    : TIMEOUT_MS;

  const payload = {
    model: MODEL,
    messages,
    temperature,
    max_tokens: maxTokens,
    enable_thinking: false,
  };
  if (responseFormat) payload.response_format = responseFormat;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    consumeQuota();
    const started = performance.now();
    let response;
    try {
      response = await fetch(`${BASE_URL}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeout),
      });
    } catch (error) {
      if (isTransientNetworkError(error) && attempt < maxAttempts) {
        await sleep(600 * attempt);
        continue;
      }
      const cause = error?.cause?.code || error?.name || "";
      throw new VlmError(
        "VLM 请求超时或网络失败",
        502,
        `${cause} ${redact(error.message)}`.trim().slice(0, 300),
      );
    }
    if (!response.ok) {
      const detail = redact(await response.text()).slice(0, 400);
      if (response.status >= 500 && attempt < maxAttempts) {
        await sleep(600 * attempt);
        continue;
      }
      const status = response.status === 429 ? 429 : 502;
      throw new VlmError(`VLM 接口返回 ${response.status}`, status, detail);
    }
    let data;
    try {
      data = await response.json();
    } catch (error) {
      if (attempt < maxAttempts) {
        await sleep(600 * attempt);
        continue;
      }
      throw new VlmError(
        "VLM 响应读取失败",
        502,
        redact(error.message).slice(0, 300),
      );
    }
    const content = data.choices?.[0]?.message?.content;
    return {
      content: Array.isArray(content)
        ? content.map((part) => part.text || "").join("")
        : content || "",
      usage: data.usage ?? null,
      latencyMs: Math.round(performance.now() - started),
      model: data.model || MODEL,
    };
  }
  throw new VlmError("VLM 请求失败", 502);
}
