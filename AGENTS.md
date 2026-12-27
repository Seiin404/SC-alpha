# SketchCoach 开发交接

## 第一周交付记录（2026-12-05）

本地版本已跑通「选择模式 → 上传画作 → 首次自评 → 生成诊断报告 → 从历史列表重开报告」。当前已接入两阶段资料库增强管线（默认 Qwen3.7-Plus），`npm test` 使用 Mock 模式。六周 MVP 的功能范围和接口契约见 [SPEC.md](./SPEC.md)。

| 模块 | 已实现的行为 | 代码入口 |
| --- | --- | --- |
| 练习室 | 选择初学者或进阶模式、友好或客观措辞，上传作品与修订稿，查看历史、自评、三句话总结、六维分值、练习重点和诊断记录；可删除单条诊断记录或一键清空全部记录。 | [React 界面](./client/src/main.jsx) |
| 作品与资料库 API | 已实现规范中的 8 组基础接口，另有校验作品归属的图片读取接口。上传支持 JPEG、PNG、WebP，单张最多 10 MB；服务端校正方向后转为 WebP，最长边 2400 像素。删除某作品最后一条诊断后，该作品从作品历史隐藏；`DELETE /api/artworks/:id` 删除作品图片、诊断与追问记录，保留隐藏墓碑行并记录 `deleted_at`、清除标题与练习目标（防止旧 ID 被复用），修订稿保留并解除关联。 | [Express 路由](./server/index.js) |
| 持久化 | SQLite 已建立五张核心表。用户图片默认写入 `server/uploads/`，通用参考图目录为 `server/assets/references/`。启动时按主键导入 12 类共 12 条资料卡，支持按维度和标签查询。 | [数据库初始化](./server/db.js) · [资料卡样例](./kb_cards.sample.json) |
| 诊断 | 两阶段资料库增强管线：Router 选候选大类 → SQL 召回资料卡 → 精诊出单；护栏处理 bbox、置信度、kb_ref_id、反描摹与进阶模式。 | [管线](./server/services/diagnosePipeline.js) · [VLM 客户端](./server/services/vlmClient.js) · [护栏](./server/services/guardrails.js) |
| F14 追问 | 每份报告 5 次、每日 15 次（每日次数独立落库，删除记录不恢复）；报告页提供追问输入框和回答列表，移动端用「报告」「QA」两个按钮切换页面，支持点击回答高亮红色 `focus_boxes`；诊断框不使用红色，追问框使用独立 SVG 顶层；发送后立即显示用户气泡与「正在思考」占位、发送按钮变为方形停止按钮；重传原图/报告/近期对话，练法、原理、部位不存在或把握不足时不画框（统一处理空白/换行/标点并区分“没有画好”与部位不存在）；练习目标/自评/追问输入拒绝明显提示注入与直接透写原图请求，报告 `next_focus` 需锚定画面问题；request_id、DB 锁续约、GET/启动/新追问前 pending 恢复与异常退出清理保证失败不扣次、同报告防穿插。 | [追问引擎](./server/services/qaEngine.js) · [前端追问面板](./client/src/main.jsx) · [问答测试](./server/qa.test.js) |
| 资料库契约 | 12 类问题各 1 张卡片；契约测试校验覆盖、字段、标签、禁用词与初学者步骤时长。 | [契约测试](./server/kb-contract.test.js) · [契约说明](./docs/kb-cards-contract.md) |
| 参考图库 | 12 张原创 SVG 结构参考图，按 `kb_id` 挂到资料卡；报告 issue 可在独立弹窗查看，无叠图、无模板下载。 | [参考图库](./server/assets/references/) · [前端弹窗](./client/src/main.jsx) |
| 标杆作品 | 10 张作者标注 Creative Commons 的作品仅本地展示（`benchmarks/` 已忽略）；缺失文件的条目在服务端加载时过滤。 | [前端画廊](./client/src/main.jsx) · [本地目录](./server/assets/references/benchmarks/) |

## 验收记录

- API 自动化测试通过。第一次重启后，模式、作品记录和图片均可读取。第二次重启后，重开作品取回的完整报告与生成时一致，包括报告编号和时间戳。[重启验收用例](./server/week-one.test.js)
- 已在 375 px 宽的 Edge 浏览器视口走通模式选择、上传、首次自评、查看六维分值、刷新重开和切换模式。已确认页面无横向溢出，切换后生成新的报告编号。
- 前端生产构建通过。以上为第一周验收结果。

## 第二周测试画作

`test_artworks/` 已准备 15 张不同水平的二次元画作（本地文件，`.gitignore` 已排除），并附 `manifest.md` / `manifest.json`：来源、尺寸、类型水平，以及 6 张的预期判断（核心问题 + 不算错）。仅用于本地视觉模型评测，请勿提交公开仓库或再分发。

## 复现与后续开发

在仓库根目录运行 `npm ci` 安装依赖，再分别在两个终端运行 `npm run dev:server` 和 `npm run dev:client`。前端默认使用 `127.0.0.1:5173`，后端使用 `127.0.0.1:3001`。运行 `npm test` 可在独立临时目录复验 API、两次重启与 12 类资料库契约，运行 `npm run build` 可复验前端构建。[本地启动说明](./README.md)

第 2 周已接入两阶段诊断管线与 F14 追问引擎（`server/services/`），Key 放 `server/.env` 的 `VLM_API_KEY`（已忽略；兼容根目录 `apikey.env`），`USE_MOCK=true` 走旧 `mockDiagnose`。后续优化 Router 命中率、资料卡召回、框选精度和多用户访问隔离；沿用现有报告字段与重开读取行为。
