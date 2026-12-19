# 结构参考图库（F6 / F8 种子版）

本目录是 SketchCoach 的通用结构参考图库：12 张原创 SVG 结构示意，与 `kb_cards.sample.json` 的 12 类问题一一对应。练习室在诊断报告的 issue 卡片上提供“看结构参考”入口，参考图在独立弹窗中展示，不与用户作品叠加。

## 授权

- 12 张 SVG 均为 SketchCoach 项目原创绘制（2026-12-10），不取自已发表作品、用户作品或第三方参考图库。
- 项目内可自由使用、修改、再分发，无第三方版权。
- 参考图只用于理解结构：禁止叠图、图像配准、模板下载，禁止与用户作品共享坐标系。

## 文件说明

| 文件 | 用途 |
| --- | --- |
| `*.svg` | 12 张结构参考图，浏览器直接渲染。 |
| `references.json` | 参考图目录：标题、维度、问题类型、`kb_ids`、标签、部位、难度、提示。 |
| `generate_references.py` | 生成 12 张 SVG 与目录的脚本，修改后可重跑。 |

## 服务端接口

- `GET /api/references`：返回目录 JSON。
- `GET /api/references/:file`：按白名单返回单张参考图；文件名必须存在于 `references.json`。

## 与资料卡的关联

`kb_cards.sample.json` 中每张卡片的 `reference_assets` 指向本目录的文件。契约测试会检查：

1. 12 张参考图文件存在；
2. 每张资料卡至少挂 1 张参考图；
3. `reference_assets` 中的文件在 `references.json` 中登记，且 `kb_ids` 回指该卡片。

## 标杆作品（本地，不入库）

`benchmarks/` 内为 10 张作者标注 Creative Commons 的二次元作品，用于本地结构观察和模型测试，入口在页面右上角「标杆作品」。服务端启动时会过滤掉文件缺失或为空的条目。

- **授权**：这批作品在原帖标注了 Creative Commons；具体许可版本与署名请以原帖为准。`benchmarks/` 已加入 `.gitignore`，暂不进入 GitHub。
- **旧外部图**：之前 12 张未获再分发授权的外部作品保留在 `benchmarks_external/`，仅作本地对照，不参与页面展示，也已忽略。
- **文件**：`benchmarks.json` 提供标题、标签、观察点、作者、许可和原帖链接；`manifest.md` 为人工清单。
- **接口**：`GET /api/benchmarks`、`GET /api/benchmarks/:file`；目录缺失时返回空数组，页面按钮自动禁用。
- **公开部署前**：逐张核对原帖许可条款与署名要求。

## 修改参考图

1. 修改 `generate_references.py` 中对应函数或 `references.json`；
2. 重新运行 `python generate_references.py`（在 Windows 上可用项目 Node 26 同目录的 Python）；
3. 运行 `npm test`，确认契约测试通过；
4. 重启后端后刷新页面。
