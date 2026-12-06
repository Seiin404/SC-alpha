# SketchCoach 本地练习室

第一周版本使用固定的模拟诊断。使用本机默认用户，服务监听回环地址。图片在服务端校正方向并转换为 WebP，最长边为 2400 像素。模式、作品和报告保存在本机 SQLite 数据库。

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

## 验收

运行 `npm test` 进行 API 与两次后端重启验证。测试使用独立临时目录。运行 `npm run build` 生成前端生产构建。

首次选择模式，上传一张画，写下自评并生成报告。刷新后从历史列表打开同一件作品，可按报告编号与生成时间核对。报告页切换到另一种模式可生成新报告。
