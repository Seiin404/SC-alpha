# SketchCoach 接入大模型：可用模型调研

> 调研日期：2026-12-05。价格为各平台官网刊例价，单位为人民币/百万 tokens（另注明者除外），可能随时调整，签约前请以控制台为准。
> 结论只针对本项目：**看二次元画作 → 找出基本功问题 → 给出 0–1000 归一化框选 → 输出严格 JSON 中文报告**。

## 一、结论先行

1. **本项目真正稀缺的不是"文本模型"，而是"能看懂线稿、还能给出可靠框选"的视觉模型。** 纯文本模型（DeepSeek、GLM、Qwen 文本档）只能做第二阶段报告和追问，不能替代视觉初筛。
2. **MVP 起步推荐：阿里百炼 `qwen3.7-plus`（视觉初筛）+ `qwen3.8-flash`（报告/追问）。** 单次完整诊断约 **¥0.05**，结构化输出最规范，有免费额度，OpenAI 兼容接口接入最快。
3. **质量/框选优先推荐：火山方舟 `doubao-seed-2-1-pro`（视觉+框选）+ `doubao-seed-2-1-lite`（报告/追问）。** 官方 Grounding 直接返回 `<bbox>x1 y1 x2 y2</bbox>`，坐标归一化 **0–999**，与本项目契约几乎逐位对齐；单次约 **¥0.10**。
4. **零成本原型：智谱 `GLM-4.6V-Flash`（免费）+ `GLM-4.6V`（¥1/¥3）。**
5. **不建议用于生产**：Kimi K3（约 ¥20/¥100，贵 4–20 倍）、ERNIE 5.0（约 ¥10/¥40）、腾讯混元（生态与视觉能力均非首选）；DeepSeek 视觉（单图最多 1,024 tokens，约 1300×1300，看不清线条，只适合文本阶段）；海外 API（数据出境、备案、网络、支付均不适合境内公网 MVP）；自部署（除非有"图片不得出内网"的硬要求）。

一句话：**先接百炼跑通闭环，用 30–50 张真实画作做盲测；若"线条/比例"类问题和框选不达标，再把视觉模型切到豆包 2.1 Pro。**

## 二、项目对模型的硬性要求

从 [SPEC.md](../SPEC.md) 和现有代码可推出 7 条约束：

| 约束 | 来源 | 对选型的影响 |
| --- | --- | --- |
| 图片输入（JPEG/PNG/WebP，最长边 2400px） | SPEC §2、`server/index.js` | 必须是 VLM；图片 token 上限决定细节保留度 |
| 两阶段：先视觉找问题，再结合资料卡生成报告 | SPEC §4 F3/F4/F5 | 视觉模型与文本模型可以分开选，分别压成本 |
| 严格 JSON：`issues[]`、`bbox` 0–1000、六维 `radar` | `diagnosis.sample.json`、`server/report.js` | 需要 JSON 模式/JSON Schema，且服务端必须二次校验 |
| 中文输出，初学者/进阶两种语气 | SPEC §3 | 国产模型更稳；海外模型中文可用但口吻需调 |
| 每次诊断 5 次追问，返回 `focus_boxes` | SPEC §3、F14 | 追问可用纯文本模型；涉及新区域时再调视觉模型 |
| Key 仅存 `server/.env`，单日调用上限熔断 | SPEC §3、F11 | 需要按次/按 token 记账，选支持用量返回的 API |
| 不得引入重型云平台 SDK | SPEC §1 | 用 `fetch` 直接打 OpenAI 兼容的 `/chat/completions` 即可，无需厂商 SDK |

补充的工程现实：`server/report.js` 目前是 `mockDiagnose(artwork, mode)`，第 2 周的接入点就在这里；`validateReport` 已经能兜住结构错误，因此模型侧只要"大概率对 + 可重试"即可。

## 三、国内可商用视觉模型（可开发票、人民币结算、境内低延迟）

### 3.1 候选总表

| 厂商 | 模型 ID（调用名） | 输入 | 输入/输出（元/百万 tok） | 上下文 | 结构化输出 | bbox/视觉定位 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 火山方舟 | `doubao-seed-2-1-pro` | 图/视频/文 | 6 / 30 | 256K（部分档位 1M，以控制台为准） | ✅（Responses `json_schema`） | ✅ 原生 `<bbox>` 0–999 | 本项目的"框选最稳"选项；另有 `image_process` 裁剪工具 |
| 火山方舟 | `doubao-seed-2-1-lite` | 图/音/视频/文 | 0.8 / 2.7 | 1M | ✅（同系列，建议确认） | 未确认 | 极便宜的文本/追问模型 |
| 火山方舟 | `doubao-seed-2-1-turbo` | 图/视频/文 | 3 / 15 | 256K | 需确认 | 未确认 | Pro 的降本档 |
| 阿里百炼 | `qwen3.7-plus` | 图/视频/文 | 2 / 8（≤256K）；6 / 24（>256K） | 1M | ✅ JSON Object/Schema | ⚠️ 同系列支持 2D 定位，本模型需实测 | **性价比首选**；新用户有免费额度（以控制台为准） |
| 阿里百炼 | `qwen4-max` | 图/视频/文 | 10 / 30 | 1M | ✅ JSON Object/Schema | ✅ 视觉指南有 bbox/point 示例 | 旗舰；难题兜底 |
| 阿里百炼 | `qwen3.8-flash` | 图/视频/文 | 0.8 / 2.7 | 1M | ✅ | 同系列，建议实测 | 报告/追问主力，便宜 |
| 智谱 | `GLM-4.6V` | 图/视频/文件/文 | 1 / 3（≤32K）；2 / 6（32–128K） | 128K | ✅ 平台结构化输出 | ⚠️ 论文/评测支持 bbox，API 需实测 | 106B；中文好 |
| 智谱 | `GLM-4.6V-Flash` | 同上 | 免费 | 128K | ✅ | 同上 | 零成本原型；高峰可能 429 |
| 智谱 | `GLM-5V-Turbo` | 图/文 | 5 / 22 | — | ✅ | 未确认 | 新旗舰视觉档 |
| DeepSeek | `deepseek-flash` | 图/文 | 空闲 1 / 4；高峰 2 / 8 | 1M | ✅ JSON Output | ❌ 单图 ≤1,024 tokens（约 1300×1300） | 只做文本阶段；图看不清线条 |
| 月之暗面 | `kimi-k3` | 图/文 | 约 20 / 100 | 1M | 未确认 | 未确认 | 视觉强但贵，不适合高频诊断 |
| 百度千帆 | `ernie-5.0` | 图/音/视频/文 | 国际站 $1.4 / $5.6（约 ¥10 / ¥40） | 128K | 未确认 | 未确认 | RPM 60；成本偏高 |
| 腾讯混元 | `HY-Vision-1.5-Instruct` | 图/文 | 3 / 9 | 未确认 | 未确认 | 未确认 | 有 100 万 token 免费额度；2.0 档在 TokenHub，价格更高 |
| MiniMax | `MiniMax-M4` | 图/视频/文 | 5 / 20 | 1M | 未确认 | 未确认 | 视觉强，价格中等 |
| 阶跃星辰 | `step-3.7-flash` | 图/视频/文 | 1.35 / 8.1 | 未确认 | 未确认 | 未确认 | 低价备选 |
| 商汤 | `SenseNova-V6.5-Pro` | 图/文/视频 | 3 / 9 | 未确认 | 未确认 | 未确认 | 低价备选 |

> 说明：
> - "未确认"表示本次未在官方文档中找到明确条款，不代表不支持；上线前需用真实 key 实测。
> - 火山方舟的 `json_schema` 目前主要走 Responses API；Chat Completions 侧可用 `json_object` 或提示词约束，服务端仍以 `validateReport` 为准。
> - 表格中的"图/文"只列与本项目相关的模态，未列音频等。
> - `qwen3-vl-plus` 将于 **2027-03-01 下线**，不要新接；直接选 `qwen3.7-plus`/`qwen3.8-flash`。

### 3.2 关键能力对比（只看本项目关心的）

| 模型 | 单图视觉 token（2400×1800 估算） | 细线/发丝可辨 | 0–1000 框选 | JSON 稳定性 | 中文点评 |
| --- | --- | --- | --- | --- | --- |
| `doubao-seed-2-1-pro` | ≈5,120（`min(w×h/784, 5120)`） | 中高（可配合裁剪工具） | ✅ 原生 0–999 | 高（json_schema） | 好 |
| `qwen3.7-plus` | ≈4,200（32×32 px/token） | 中高 | ✅ 有 2D 定位，需实测 | 高（JSON Schema） | 好 |
| `qwen4-max` | ≈4,200 | 高 | ✅ | 最高 | 好 |
| `GLM-4.6V` | 未公开（按平台规则） | 中高 | ⚠️ | 高 | 好 |
| `deepseek-flash` | **≤1,024** | 低 | ❌ | 高 | 好 |
| `kimi-k3` | 未确认 | 高 | 未确认 | 未确认 | 好 |

> 图片 token 是成本的主要变量。Qwen 官方公式为 `h_bar × w_bar / (32×32) + 2`；豆包为 `min(宽×高/784, 单图上限)`，`detail:high` 上限约 5,120。按 2400×1800 的 4:3 画作估算，两者都在 4–5k tokens，单张图成本约 **¥0.01–0.03**，不是瓶颈。

## 四、海外 API：只做质量标杆，不做境内生产

| 模型 | 输入/输出（美元/百万 tok） | 上下文 | 结构化输出 | bbox | 结论 |
| --- | --- | --- | --- | --- | --- |
| `gpt-5.6-sol`（`gpt-5.6`） | 5 / 30 | 1.05M | ✅ JSON Schema | ⚠️ 仅提示词约定 | 质量标杆，成本高 |
| `gpt-5.4` | 2.5 / 15 | 未确认 | ✅ | ⚠️ | 性价比档 |
| `claude-opus-4-8` | 5 / 25 | 1M | ✅ | ⚠️ 擅长像素坐标，不擅长 0–1000 | 定位强但需换算 |
| `claude-sonnet-4-5` | 3 / 15 | 200K | ✅ | 同上 | 中等 |
| `gemini-3.1-pro-preview` | 2 / 12 | 1.05M | ✅ `responseSchema` | ✅ 原生 `box_2d` 0–1000 | **框选契约最契合**，但境内不可用 |
| `gemini-3.8-flash` | 0.75 / 3.75 | 未确认 | ✅ | 未确认 | 海外低价档 |

**为什么不做境内生产**：OpenAI 官方支持地区不含中国大陆；Anthropic/Google 同类限制需逐页核实。实际使用需要境外主体、外币卡和跨境线路，用户画作（可能含人脸）出境还涉及《个人信息保护法》和个人信息出境评估。对 2027 年 1 月要公网上线的学生 MVP，这不是一个可接受的依赖。

## 五、开源自部署：只在"图片不得出内网"时才考虑

| 模型 | 参数 | 24GB 单卡 | 许可证 | 说明 |
| --- | --- | --- | --- | --- |
| `Qwen3-VL-8B-Instruct` | 8B | ✅ BF16 约 16GB | Apache-2.0 | 中文/OCR/2D 定位均衡，**首选自部署** |
| `GLM-4.6V-Flash` | 9B | ✅ | MIT | 中文好，轻量 |
| `MiniCPM-V 4.5` | 8.7B | ✅（int4/GGUF） | Apache-2.0 | OCR 强，端侧友好 |
| `InternVL3.5-8B` | 8.5B | ✅ | Apache-2.0 | 有 grounding 评测 |
| `Qwen3-VL-235B-A22B` | 235B/22B 激活 | ❌ | Apache-2.0 | 效果最好，但需多卡/量化 |
| `Llama 4 Scout` | 109B/17B 激活 | ❌ | 社区许可（非 OSI） | 官方语言列表无中文，不建议 |

自部署的真实成本不是 API 费，而是**工程与运维**：vLLM/SGLang 部署、guided decoding 保证 JSON、显存/并发调优、模型升级。按 24GB 云 GPU 约 ¥3/小时、单图 10–20 秒估算，低负载下每张图 ¥0.05–0.10，还不含人力；只有日调用量上千且隐私要求硬时才划算。MVP 阶段不建议。

## 六、成本测算（按一次完整诊断 + 5 次追问）

**假设**：2400×1800 画作；系统提示+资料卡 3,000 tokens；视觉初筛输出 1,000 tokens；报告阶段输入 3,000、输出 1,500；每次追问输入 2,500、输出 500；5 次追问全部用完。

| 方案 | 视觉初筛 | 报告/追问 | 单次诊断 | 1,000 次/月 | 3,000 次/月 |
| --- | --- | --- | --- | --- | --- |
| A 火山方舟 | `doubao-seed-2-1-pro` | `doubao-seed-2-1-lite` | **≈¥0.10** | ≈¥102 | ≈¥306 |
| B 阿里百炼 | `qwen3.7-plus` | `qwen3.8-flash` | **≈¥0.05** | ≈¥46 | ≈¥138 |
| C 智谱 | `GLM-4.6V` | `GLM-4.5-Air` | ≈¥0.05 | ≈¥46 | ≈¥139 |
| D 海外 | `gemini-3.1-pro` | `gemini-3.8-flash` | ≈¥0.37 | ≈¥370 | ≈¥1,110 |
| E 自部署 | Qwen3-VL-8B | 同模型 | ¥0.05–0.10 + 运维 | — | — |

结论：**成本差异（¥0.05 vs ¥0.10）在 MVP 阶段可以忽略**，不要为了省 ¥0.05 牺牲框选质量。按 100 日活、人均 1 张/天计算，月成本 ¥140–310，完全在可承受范围。

## 七、推荐方案与接入方式

### 7.1 方案 B（默认，先跑通）

```
视觉初筛  qwen3.7-plus      （图 + 提示词 → 候选问题 + 粗 bbox，JSON）
     ↓ 服务端按 dimension/tag 检索 kb_cards
报告生成  qwen3.8-flash     （候选 + 资料卡 → 严格报告 JSON）
     ↓ validateReport + 违禁词校验
追问      qwen3.8-flash     （诊断上下文 + 资料卡 → 回答 + focus_boxes）
```

理由：成本最低、JSON Schema 最规范、有免费额度（够跑通开发与盲测）、OpenAI 兼容接口一行 base_url 即可切换。风险是 `qwen3.7-plus` 的框选精度需要用真实画作验证；不达标时把视觉档换成 `qwen4-max` 或方案 A。

### 7.2 方案 A（框选最稳，质量优先）

```
视觉初筛  doubao-seed-2-1-pro  （原生 <bbox> 0–999 + json_schema）
报告/追问 doubao-seed-2-1-lite
```

理由：官方 Grounding 文档明确返回 `<bbox>x1 y1 x2 y2</bbox>`，坐标归一化到 1000×1000、取值 0–999，**与 SPEC 的 bbox 契约几乎逐位一致**，省掉坐标换算和大量校准；`image_process` 还能让模型自行裁剪/放大局部看线条。代价是视觉单价约为 Qwen 的 3 倍（单次仍只 ¥0.10）。

**降本选项**：`qwen3.8-flash` 和 `doubao-seed-2-1-lite` 本身就是 0.8/2.7 的多模态模型（1M 上下文）。如果盲测显示它们足以识别"头身比、大轮廓、明显透视"这类粗问题，可以把视觉初筛也降到这两档，单次压到 **¥0.02–0.03**；只有"细线、手部、复杂褶皱"等难题再升级到 Pro/Max。这种"便宜档先跑、置信度低再升级"的路由，比全程旗舰更划算。

### 7.3 接入代码形态（不引 SDK）

```js
// server/model.js
const BASE = process.env.MODEL_BASE_URL;      // 例：https://dashscope.aliyuncs.com/compatible-mode/v1
const KEY  = process.env.MODEL_API_KEY;       // 只在服务端 .env
export async function chat({ model, messages, json = true, signal }) {
  const r = await fetch(`${BASE}/chat/completions`, {
    method: "POST",
    signal,
    headers: { "content-type": "application/json", authorization: `Bearer ${KEY}` },
    body: JSON.stringify({
      model, messages, temperature: 0.3,
      response_format: json ? { type: "json_object" } : undefined,
    }),
  });
  if (!r.ok) throw new Error(`model ${r.status}`);
  const data = await r.json();
  return { text: data.choices[0].message.content, usage: data.usage };
}
```

`server/report.js` 里把 `mockDiagnose` 换成 `diagnose(artwork, mode)`，保留 `validateReport`，失败时把校验错误回传给模型重试一次即可。

### 7.4 工程要点

1. **bbox 规范化**：要求模型只输出整数 `[x_min,y_min,x_max,y_max]`，范围 0–999；服务端 clamp 到 0–1000，校验 `x0<x1 && y0<y1`，不合法就让模型重出。豆包的 `<bbox>` 可以直接按 0–999 使用。
2. **细线看不清**：2400px 全图在豆包会被压到约 5,120 tokens、DeepSeek 约 1,024 tokens（约 1300×1300）。对"线条""发丝""褶皱"这类问题，用 `sharp` 把图切成 2×2 或 3×3 的局部图再问，最后把局部坐标映射回原图。这是比换更贵模型更有效的办法。
3. **两阶段拆开计费**：视觉模型只跑一次；报告和 5 次追问走便宜的文本档。追问若只引用已有 `issues` 的 bbox，不必再传图片。
4. **温度与思考模式**：诊断用 `temperature 0.2–0.4`，关闭深度思考（Qwen `enable_thinking=false`；豆包用非思考模式）以压延迟。报告要的是稳定，不是发散。
5. **失败兜底**：JSON 校验失败 → 带错误信息重试 1 次 → 仍失败则返回"本次诊断失败，请重试"，不要落库半成品。内容审核拦截同样要给出可理解的提示。
6. **熔断与记账**：每次调用记录 `usage`、模型名、耗时；按 SPEC F11 做单日上限，建议按"诊断次数"而非 token 计，避免用户刷追问。
7. **模型版本固定**：用快照 ID（如 `qwen3.7-plus-2026-05-26`、`doubao-seed-2-1-pro-260915`），不要用会漂移的别名；订阅厂商的模型下线公告。

## 八、上线前必须做的盲测

所有通用 VLM 都没有专门学过"二次元绘画基本功"，**不能只看榜单选型**。建议用 2 周做一次小规模 bake-off：

- **样本**：30–50 张真实用户画作，覆盖初学者/进阶、线稿/上色、半身/全身、手机拍照/截图、不同分辨率。
- **候选**：`qwen3.7-plus`、`qwen4-max`、`doubao-seed-2-1-pro`、`GLM-4.6V`，各跑同一套提示词与资料卡。
- **指标**：
  - JSON 一次通过率（`validateReport`）；
  - 问题相关性（人工 1–5 分）；
  - 六维中"线条/比例动态"的召回率（这两维最考验视觉）；
  - bbox 命中率（与人工框 IoU ≥ 0.5 记为命中）；
  - P95 延迟、单次成本、审核拦截率。
- **决策**：先看 bbox 命中率和线条召回，再看成本；如果 `qwen3.7-plus` 与 `doubao-2.1-pro` 差距在 10% 以内，选便宜的。

## 九、风险与合规

| 风险 | 说明 | 应对 |
| --- | --- | --- |
| 生成式 AI 备案 | 面向境内公众提供生成式 AI 服务，通常需要生成式人工智能服务备案（及算法备案）；调用已备案模型不当然免除应用侧义务 | 尽早向属地网信办/云厂商合规团队确认；先用访问码邀请制内测 |
| 个人信息出境 | 用户画作可能含人脸；境外 API 属数据出境 | 生产用境内模型；隐私政策告知、最小化留存、支持删除 |
| 内容审核 | 二次元图片可能触发厂商审核，导致拒答 | 捕获错误、提示换图/重试；准备第二家模型兜底 |
| 未成年人 | 二次元社区可能有未成年用户 | 内容安全、家长告知、避免诱导付费 |
| 模型漂移/下线 | `qwen3-vl-plus` 已宣布 2027-03-01 下线；实验版模型可能转正/改名 | 固定快照 ID、抽象 provider 层、保留切换开关 |
| 幻觉 | 模型可能编造画面中不存在的细节 | 强制 `evidence` 必须描述可见证据；服务端做关键词/尺寸合理性校验；报告页标注"AI 初评" |
| 价格变动 | 刊例价与限时折扣频繁调整 | 以控制台为准；按 `usage` 记账，设预算告警 |

## 十、参考链接

**国内**
- 阿里百炼： [qwen3.7-plus](https://help.aliyun.com/zh/model-studio/qwen3-7-plus) · [qwen3.8-flash](https://help.aliyun.com/zh/model-studio/qwen3-8-flash) · [qwen4-max](https://help.aliyun.com/zh/model-studio/qwen4-max) · [图像理解/物体定位](https://help.aliyun.com/zh/model-studio/vision)
- 火山方舟： [模型价格](https://docs.volcengine.com/docs/zh/ark/model-pricing.md) · [视觉定位 Grounding（0–999 bbox）](https://docs.volcengine.com/docs/zh/ark/grounding.md) · [Image Process](https://docs.volcengine.com/docs/ark/image-process)
- 智谱： [API 定价](https://docs.bigmodel.cn/cn/guide/start/pricing.md) · [GLM-4.6V](https://docs.bigmodel.cn/cn/guide/models/vlm/glm-4.6v)
- DeepSeek： [模型与价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing) · [图像理解](https://api-docs.deepseek.com/zh-cn/guides/vision)
- Kimi： [K3 定价](https://www.kimi.ai/zh-hans/resources/kimi-k3-pricing)
- 百度千帆： [价格](https://intl.cloud.baidu.com/zh/doc/qianfan/s/Jm8r1826a-intl)
- 腾讯混元： [计费概述](https://cloud.tencent.com.cn/document/product/1729/97731)
- MiniMax： [定价](https://platform.minimax.cn/docs/pricing/overview)
- 阶跃星辰： [API 定价](https://platform.stepfun.com/docs/zh/guides/pricing/details.md)
- 商汤： [模型服务计费](https://www.sensecore.cn/help/docs/model-as-a-service/nova/pricing)

**海外**
- [OpenAI Pricing](https://developers.openai.com/api/docs/pricing)
- [Anthropic Pricing](https://platform.claude.com/docs/en/about-claude/pricing)
- [Google Model Garden Pricing](https://cloud.google.com/model-garden/pricing)
- [Gemini 图像理解（box_2d）](https://ai.google.dev/gemini-api/docs/image-understanding)

**开源**
- [Qwen3-VL-8B-Instruct](https://huggingface.co/Qwen/Qwen3-VL-8B-Instruct)
- [GLM-4.6V](https://huggingface.co/zai-org/GLM-4.6V)
- [MiniCPM-V 4.5](https://huggingface.co/openbmb/MiniCPM-V-4_5)
- [InternVL3.5-8B](https://huggingface.co/OpenGVLab/InternVL3_5-8B)
