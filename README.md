# SketchCoach 本地练习室

当前版本已接入 Qwen3.7-Plus 视觉诊断，`npm test` 使用 Mock 模式离线运行。使用本机默认用户，服务监听回环地址。图片在服务端校正方向并转换为 WebP，最长边为 2400 像素。模式、作品和报告保存在本机 SQLite 数据库。

## 启动

在仓库根目录使用 Node.js 与 npm。此版本在 Windows 的 Node.js 26.14.0 上验证。

```sh
npm ci
npm run dev:server
```

在第二个终端进入同一目录并启动前端。

```sh
npm run dev:client
```

浏览器打开 [本地练习室](http://127.0.0.1:5173)。后端默认端口为 3001，前端通过 Vite 代理访问 API。第 1 周无需模型密钥。

### 一键启动

安装依赖后，双击 `start-dev.cmd`，或在 PowerShell 中执行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\start-dev.ps1
```

脚本会同时启动后端（3001）和前端（5173），自动打开页面，日志写入 `logs/`。加 `-NoBrowser` 只启动服务、不打开浏览器；若端口已在监听，脚本会跳过启动并直接做健康检查。

## 视觉诊断管线

- [server/services/vlmClient.js](./server/services/vlmClient.js) 通过 OpenAI 兼容协议调用视觉模型，默认 `qwen3.7-plus`；改 `server/.env` 即可换模型或网关。
- [server/services/diagnosePipeline.js](./server/services/diagnosePipeline.js) 是两阶段资料库增强管线：先由 Router 选 2–4 个候选大类，再从 `kb_cards` 召回完整卡片，最后由精诊模型输出报告；Step 3 JSON 解析失败自动重试一次。
- [server/services/guardrails.js](./server/services/guardrails.js) 统一处理 bbox 钳位/降级、低置信度过滤、无效 `kb_ref_id` 过滤、反描摹改写、进阶模式 `beginner_advice=null` 和空 issue 兜底总结。
- API Key 放在 `server/.env` 的 `VLM_API_KEY`（已忽略；也兼容根目录 `apikey.env`）。服务端读取，不进入前端、接口响应、日志或 Git。
- 上传作品后点「生成诊断」走真实管线；调用或输出校验失败返回 `502`，未配置 Key 返回 `503`，每日调用额度用尽返回 `429`。
- `npm test` 使用 `USE_MOCK=true` 走旧 `mockDiagnose`，不会访问外部 API。
- 可用 `VLM_BASE_URL`、`VLM_MODEL`、`VLM_DAILY_LIMIT`、`VLM_TIMEOUT_MS`、`VLM_ROUTER_TIMEOUT_MS`、`VLM_DIAGNOSE_TIMEOUT_MS`、`VLM_DIAGNOSE_ATTEMPTS`、`USE_MOCK` 配置。
- 网络超时：Router 默认 25 秒，失败时直接回退到 4 个默认大类；精诊默认 60 秒、最多重试 2 次，超时返回 `504` 而不是长时间挂起。

## 措辞方式

- 支持「友好」和「客观」两种措辞，保存在 `users.tone`，独立于初学者/进阶模式。
- 顶部按钮可切换；若当前作品已有报告，切换后会重新生成一份报告，旧报告保留。
- `GET /api/mode` 同时返回 `tone`；`POST /api/tone` 接受 `friendly` 或 `objective`。

## 诊断记录

- 报告页保留历史诊断，可单条删除。
- 历史诊断标题旁的「一键删除」会清空当前作品全部诊断记录；清空后该作品从作品历史隐藏。

## 验收

运行 `npm test` 进行 API 与两次后端重启验证，测试使用独立临时目录与 Mock 诊断。运行 `npm run build` 生成前端生产构建。

首次选择模式，上传一张画，写下自评并生成报告。刷新后从历史列表打开同一件作品，可按报告编号与生成时间核对。报告页切换到另一种模式可生成新报告。
