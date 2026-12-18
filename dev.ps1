<#
.SYNOPSIS
  Start Yggdrasil Home lokalt for rask utvikling og testing før publisering til GitHub/HAOS.
  - Backend (synk + WS-bro) kjører på http://localhost:8099
  - Vite frontend (hot-reload) kjører på http://localhost:5174
#>
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$serverDir = Join-Path $root "yggdrasil_home\server"
$frontendDir = Join-Path $root "yggdrasil_home\frontend"

if (-not (Test-Path (Join-Path $serverDir "node_modules"))) {
  Write-Host "Installerer server-avhengigheter..." -ForegroundColor Cyan
  npm install --prefix $serverDir
}
if (-not (Test-Path (Join-Path $frontendDir "node_modules"))) {
  Write-Host "Installerer frontend-avhengigheter..." -ForegroundColor Cyan
  npm install --prefix $frontendDir
}

Write-Host "Starter Yggdrasil Home backend på http://localhost:8099 ..." -ForegroundColor Cyan
$serverProc = Start-Process -FilePath "node" -ArgumentList (Join-Path $serverDir "index.mjs") -PassThru -NoNewWindow

try {
  Write-Host "Starter Vite hot-reload på http://localhost:5174 ..." -ForegroundColor Green
  npm run dev --prefix $frontendDir
} finally {
  if ($serverProc -and -not $serverProc.HasExited) {
    Stop-Process -Id $serverProc.Id -Force -ErrorAction SilentlyContinue
  }
}
