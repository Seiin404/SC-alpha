# SketchCoach 本地开发一键启动
# 用法：双击 start-dev.cmd，或在本目录执行 .\start-dev.ps1
# 可选：.\start-dev.ps1 -NoBrowser  只启动服务，不自动打开浏览器
# 日志：logs\server.log、logs\server.err.log、logs\vite.log、logs\vite.err.log

param([switch]$NoBrowser)

$ErrorActionPreference = "Stop"
$root = $PSScriptRoot

function Test-Port([int]$port) {
  $client = $null
  try {
    $client = [System.Net.Sockets.TcpClient]::new()
    $task = $client.ConnectAsync("127.0.0.1", $port)
    if (-not $task.Wait(800)) { return $false }
    return $client.Connected
  } catch {
    return $false
  } finally {
    if ($client) { $client.Dispose() }
  }
}

function Wait-Http([string]$url, [int]$tries = 20) {
  for ($i = 0; $i -lt $tries; $i++) {
    try {
      $response = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 3
      if ($response.StatusCode -eq 200) { return $true }
    } catch { }
    Start-Sleep -Milliseconds 500
  }
  return $false
}

$node = "D:\Users\node.exe"
if (-not (Test-Path $node)) {
  $found = Get-Command node -ErrorAction SilentlyContinue
  if (-not $found) {
    Write-Host "找不到 Node.js，请先安装 Node 26。" -ForegroundColor Red
    exit 1
  }
  $node = $found.Source
}

$version = (& $node -v).Trim()
if ($version -notlike "v26.*") {
  Write-Host "提示：当前 Node 为 $version；项目原生模块按 Node 26 编译，若后端启动失败请改用 Node 26。" -ForegroundColor Yellow
}

$logDir = Join-Path $root "logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null

$ok = $true

if (Test-Port 3001) {
  Write-Host "后端已在 3001 运行，跳过启动。" -ForegroundColor DarkGray
} else {
  Start-Process -FilePath $node `
    -ArgumentList @("--env-file-if-exists=.env", "index.js") `
    -WorkingDirectory (Join-Path $root "server") `
    -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $logDir "server.log") `
    -RedirectStandardError (Join-Path $logDir "server.err.log")
  Write-Host "后端启动中：http://127.0.0.1:3001" -ForegroundColor Cyan
}

if (Test-Port 5173) {
  Write-Host "前端已在 5173 运行，跳过启动。" -ForegroundColor DarkGray
} else {
  $vite = Join-Path $root "node_modules\vite\bin\vite.js"
  if (-not (Test-Path $vite)) {
    Write-Host "未找到 Vite 依赖，请先在项目根目录运行 npm ci。" -ForegroundColor Red
    exit 1
  }
  Start-Process -FilePath $node `
    -ArgumentList @($vite, "--host", "127.0.0.1", "--port", "5173", "--strictPort") `
    -WorkingDirectory (Join-Path $root "client") `
    -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $logDir "vite.log") `
    -RedirectStandardError (Join-Path $logDir "vite.err.log")
  Write-Host "前端启动中：http://127.0.0.1:5173" -ForegroundColor Cyan
}

if (Wait-Http "http://127.0.0.1:3001/api/health") {
  Write-Host "后端就绪。" -ForegroundColor Green
} else {
  Write-Host "后端未就绪，请查看 logs\server.err.log" -ForegroundColor Yellow
  $ok = $false
}

if (Wait-Http "http://127.0.0.1:5173/") {
  Write-Host "前端就绪。" -ForegroundColor Green
  if (-not $NoBrowser) {
    Start-Process "http://127.0.0.1:5173/"
  }
} else {
  Write-Host "前端未就绪，请查看 logs\vite.err.log" -ForegroundColor Yellow
  $ok = $false
}

if (-not $ok) { exit 1 }
