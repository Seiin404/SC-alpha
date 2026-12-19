# SketchCoach MVP 开发规范

SketchCoach 是面向二次元绘画爱好者的移动端优先 Web 应用。用户上传画作后，系统基于可见证据标出基本功问题，给出分模式反馈，并记录同一作品的修订。第 6 周（2027 年 1 月中旬）部署公网 MVP，经手机实机验收后开放试用。

## 1. 技术栈

- 前端使用 React、Vite、标准 CSS。画作上的诊断框和追问框使用原生 SVG。
- 后端使用 Node.js 和 Express。数据库使用 SQLite，通过 `better-sqlite3` 访问。
- 禁止引入 Tailwind、Ant Design、MUI 等重型 UI 库，以及 Supabase、Firebase、Vercel 等云平台 SDK。

## 2. 图像存储与展示

- 用户上传画作存放在 `server/uploads/`。数据库保存服务端生成的相对路径。图片访问经后端校验作品所有权，上传目录禁止作为公开静态目录暴露。
- 通用参考图存放在 `server/assets/references/`，通过资料卡关联，在独立弹窗展示。参考图与用户作品分开存放、分开渲染，各自使用独立坐标系。
- 禁止叠图、图像配准、参考模板下载，以及把参考图对齐到用户原图的功能。诊断框与追问框只定位当前用户画作上的问题区域。

## 3. 密钥、模式与追问额度

- 模型 API Key 仅存于服务端可读的 `server/.env` 或项目根目录 `apikey.env`（两者均不入 Git）。密钥禁止进入前端、接口响应、日志或 Git。
- 后端从登录状态或访问码会话识别当前用户。第 1 周本地开发可由服务端指定默认用户。作品、修订、报告、追问记录和图片均按当前用户校验归属。
- 模式仅有 `beginner` 和 `advanced`。用户通过 `POST /api/mode` 明确修改偏好，由后端校验并写入 `users.mode`。诊断和追问从数据库读取模式，忽略请求附带的模式、用户 ID 和额度字段。
- 措辞仅有 `friendly`（友好）和 `objective`（客观），独立于模式。用户通过 `POST /api/tone` 修改，写入 `users.tone`；诊断从数据库读取，切换措辞后重新生成当前作品报告。
- 每份诊断可提交 5 次追问，以 `diagnoses.id` 为范围。后端在同一 SQLite 写事务中检查 `qa_messages` 中该诊断的用户问题数，并在额度内写入本次问题，防止并发请求多占名额。诊断本身不占额度。达到上限时返回 `429`，用户仍可查看报告和已有问答。界面显示后端返回的剩余次数。
- AI 诊断和追问结果须经服务端校验。命中「描摹」「覆盖原图」「照着描」等违禁表述时拦截该输出。

## 4. 六周 MVP 范围

### 必做功能

| 功能 | 交付要求 |
| --- | --- |
| F1 用户模式 | 首次进站选择初学者或进阶，偏好跨会话保存，支持随时从设置或报告页切换。用户在报告页主动确认切换时，使用新模式生成当前作品的新报告，保留历史报告和各自的 `mode_snapshot`。 |
| F2 上传与历史 | 支持手机竖屏选图或拍照、压缩与方向矫正，可填写练习目标。保存作品历史，允许同一作品修改后重传并对比，修订通过 `parent_artwork_id` 关联。 |
| 首次诊断自评 | 用户首次生成诊断前先提交自评，后端将其与报告一并保存，生成成功后再揭晓报告。 |
| F3 / F4 / F5 资料库增强诊断 | 先由视觉模型识别候选问题及客观证据，再检索对应资料卡，结合误判边界生成结构化报告和原图框选。初学者获得短练习步骤和原因，进阶获得位置、现象和证据。评估限于六维十二类基本功。 |
| F7 总结 | 报告给出三句话总结、六维雷达图和下一阶段唯一的练习重点。 |
| F14 追问与动态框选 | 后端检索相关资料卡，保存问答，返回剩余次数和 `focus_boxes`。点击回复可在原图高亮对应位置。抽象问题可返回空框数组。 |

### 种子版功能

- **F6 / F8** 提供 12–24 张授权明确的通用结构参考图和简短技巧卡片，从相关诊断问题打开独立参考弹窗。
- **F11** 作品默认私有。使用极简本地账号或访问码隔离用户。后端对模型 API 设置可配置的单日调用上限，触及上限即停止发起新的模型调用。

### 延后功能

OpenCV 线稿量化、F9 周报和徽章、F10 互评社区与社团后台、F12 投稿审核、F13 论坛。

## 5. SQLite 核心数据表

表名及字段固定。SQLite 连接启用外键约束，创建时间统一存为 UTC ISO 8601 字符串。

| 表及固定字段 | 关系与用途 |
| --- | --- |
| `users(id, username, mode, tone, created_at)` | `id` 为主键。保存用户名、模式偏好和措辞偏好。`tone` 为 `friendly` 或 `objective`。 |
| `artworks(id, user_id, image_path, goal_text, title, parent_artwork_id, hidden, created_at)` | `id` 为主键。`user_id` 引用 `users.id`。`title` 为可编辑作品名（2026-12-05 增补），可为空。`parent_artwork_id` 可为空，有值时引用同一用户的作品。`hidden=1` 表示该作品的诊断记录已全部删除，不再出现在作品历史中。 |
| `diagnoses(id, artwork_id, mode_snapshot, self_eval_json, result_json, created_at)` | `id` 为主键，与报告的 `diagnosis_id` 一致。`artwork_id` 引用 `artworks.id`。`result_json` 保存完整报告，`self_eval_json` 保存本次自评。 |
| `qa_messages(id, diagnosis_id, role, content, focus_boxes_json, kb_refs_json, created_at)` | `id` 为主键。`diagnosis_id` 引用 `diagnoses.id`。`role` 使用 `user` 或 `assistant`。后端按 `user` 行计数，回复保存框选与资料卡引用。 |
| `kb_cards(kb_id, dimension, problem_type, tags_json, card_json)` | `kb_id` 为主键。`tags_json` 保存标签数组，`card_json` 保存完整资料卡。第 1 周从根目录的 `kb_cards.sample.json` 导入。 |

## 6. 第 1 周接口、报告契约与验收

### 基础 API

| 方法和路径 | 行为 |
| --- | --- |
| `GET /api/health` | 返回 `{ "ok": true, "service": "sketchcoach-api" }`。 |
| `GET /api/mode` | 读取当前用户的持久化模式，返回 `{ "mode": "beginner" }` 或 `{ "mode": "advanced" }`。 |
| `POST /api/mode` | 接收 `{ "mode": "beginner" }` 或 `{ "mode": "advanced" }`，校验后保存并返回。此接口只更新偏好。 |
| `POST /api/artworks` | 接收 `multipart/form-data` 的 `image`、`goal_text` 和可选的 `parent_artwork_id`。后端校验文件格式、大小和父作品归属，保存图片及作品记录，并返回新作品。图片与记录须同时保存成功，失败时清理本次已写入的文件。 |
| `GET /api/artworks` | 返回当前用户的作品，按创建时间倒序，附受保护的图片访问地址和已有诊断标记。 |
| `PATCH /api/artworks/:id` | 修改当前用户作品的作品名。接收 `{ "title": "..." }`，去除首尾空白后最多 40 字；空字符串表示清除名称。 |
| `GET /api/artworks/:id` | 返回作品详情、所属修订版本、历史诊断列表及最新已保存的完整诊断报告。报告字段为 `diagnosis`，尚无报告时为 `null`；`diagnoses` 返回按时间倒序的诊断摘要。按报告创建时间选取最新一条，同一时间戳按 ID 确定顺序。重开直接展示已保存的报告，此读取接口不触发诊断。 |
| `POST /api/artworks/:id/diagnose` | 用户首次诊断须提交 `self_eval`，后续可省略。服务端读取数据库中的当前模式；`USE_MOCK=true` 时走旧 `mockDiagnose(artwork, mode)`，否则走两阶段资料库增强管线，校验格式后保存自评、模式快照及完整结果，再返回报告。每份报告有唯一 `diagnosis_id`。切换模式时，前端先保存模式，再显式调用本接口重算。 |
| `DELETE /api/artworks/:id/diagnoses` | 删除当前作品的全部诊断记录，并将该作品从作品历史隐藏。 |
| `DELETE /api/diagnoses/:id` | 删除当前用户的一条诊断记录及其追问；返回 `{ ok, diagnosis }`，`diagnosis` 为删除后该作品的最新报告或 `null`。 |
| `GET /api/kb` | 返回已入库的资料卡，可按 `dimension` 或 `tag` 查询。 |
| `GET /api/references` | 返回结构参考图目录：标题、维度、关联资料卡、标签、部位、难度和提示。 |
| `GET /api/references/:file` | 返回白名单中的参考图文件；参考图独立展示，禁止叠图、模板下载或与用户作品共享坐标系。 |

### 统一报告契约

根目录的 [diagnosis.sample.json](./diagnosis.sample.json) 是报告结构验收依据。第 1 周使用 Mock，第 2 周接入真实视觉模型，沿用同一契约。

- 顶层字段为 `diagnosis_id`、`artwork_id`、`mode_snapshot`、`created_at`、`issues`、`summary`。
- `issues` 为数组，每项包含 `id`、`dimension`、`problem_type`、`bbox`、`severity`、`evidence`、`kb_ref_id`、`beginner_advice` 和 `advanced_hint`。给出问题时须提供可观察的画面依据。`beginner_advice` 在初学者模式为 `{steps, why}`；真实管线在进阶模式由护栏置为 `null`；`USE_MOCK` 保留第 1 课的空 `steps`/`why` 旧行为。
- `bbox` 按 `[x_min, y_min, x_max, y_max]` 排列，以方向矫正后的原图左上角为原点。坐标按横纵轴分别归一化至 0–1000，右边界须大于左边界，下边界须大于上边界。追问的 `focus_boxes` 沿用相同约定。
- `summary` 固定包含 `three_sentences`、`next_focus` 和 `radar`。`three_sentences` 为三条文本，`next_focus` 为一项重点。`radar` 固定使用「构图」「结构透视」「比例动态」「线条」「明暗」「空间质感」六个键，取值为 1–5 的整数。

### 第 1 周验收

1. 启动前后端，确认健康接口可用。切换模式并上传一张带练习目标的画作。重启后端并刷新页面，确认模式、作品记录和可访问的图片均已保存。
2. 对该作品完成自评并生成 Mock 报告，记录 `diagnosis_id` 和 `created_at`。再次重启后端，刷新后从历史列表重开同一作品，确认载入的报告 ID、时间和完整内容一致。
3. 核对报告结构与样例一致，确认资料卡已导入且可以按维度或标签查到。检查 375 px 手机视口下的上传、自评和报告流程。
