<#
.SYNOPSIS
  Verifiserer bygg, øker versjonsnummer i config.yaml (støtter både 0.1.0-alpha.1 og 1.0.0),
  committer og pusher til GitHub.
.EXAMPLE
  .\release.ps1 "La til lyskontroll i 3D-hus"
#>
param(
  [string]$Message = "Oppdatering av Yggdrasil Home"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$frontendDir = Join-Path $root "yggdrasil_home\frontend"
$configFile = Join-Path $root "yggdrasil_home\config.yaml"

Write-Host "1/4 Verifiserer TypeScript + Vite-bygg..." -ForegroundColor Cyan
npm run build --prefix $frontendDir
if ($LASTEXITCODE -ne 0) {
  throw "Bygg feilet — avbryter publisering til GitHub."
}

Write-Host "2/4 Øker versjon i yggdrasil_home/config.yaml..." -ForegroundColor Cyan
$yaml = Get-Content -Path $configFile -Raw
if ($yaml -match 'version:\s*"(\d+\.\d+\.\d+-alpha\.)(\d+)"') {
  $prefix = $Matches[1]
  $num = [int]$Matches[2] + 1
  $nextVersion = "$prefix$num"
  $yaml = $yaml -replace 'version:\s*"[^"]+"', "version: `"$nextVersion`""
  Set-Content -Path $configFile -Value $yaml -NoNewline
  Write-Host "    Ny versjon: v$nextVersion" -ForegroundColor Green
} elseif ($yaml -match 'version:\s*"(\d+)\.(\d+)\.(\d+)"') {
  $major = [int]$Matches[1]
  $minor = [int]$Matches[2]
  $patch = [int]$Matches[3] + 1
  $nextVersion = "$major.$minor.$patch"
  $yaml = $yaml -replace 'version:\s*"[^"]+"', "version: `"$nextVersion`""
  Set-Content -Path $configFile -Value $yaml -NoNewline
  Write-Host "    Ny versjon: v$nextVersion" -ForegroundColor Green
} else {
  throw "Fant ikke gyldig version-felt i config.yaml"
}

Write-Host "3/4 Committer endringer lokalt..." -ForegroundColor Cyan
git -C $root add -A
git -C $root commit -m "v$nextVersion — $Message"
if ($LASTEXITCODE -ne 0) {
  throw "Git commit feilet."
}

Write-Host "4/4 Pusher til GitHub (origin main)..." -ForegroundColor Cyan
git -C $root push origin main
if ($LASTEXITCODE -ne 0) {
  throw "Git push feilet."
}

Write-Host ""
Write-Host "Ferdig! Yggdrasil Home v$nextVersion er publisert på GitHub." -ForegroundColor Green
Write-Host "I HAOS: Innstillinger -> Apper -> Appbutikk -> Sjekk etter oppdateringer -> Oppdater." -ForegroundColor Yellow
