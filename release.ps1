<#
.SYNOPSIS
  Verifiserer bygg, sikkerhets-/TLS-tester og personvernsjekk, synkroniserer versjonsnummer
  i config.yaml, server/index.mjs og README.md, committer og pusher til GitHub.
.EXAMPLE
  .\release.ps1 "Add TLS tablet access and factory reset"
  .\release.ps1 "New minor milestone" -Bump minor
  .\release.ps1 "Exact version release" -Version "0.2.0-alpha.1"
#>
param(
  [string]$Message = "Update Yggdrasil Home",
  [ValidateSet("auto", "alpha", "patch", "minor", "major")]
  [string]$Bump = "auto",
  [string]$Version = ""
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$frontendDir = Join-Path $root "yggdrasil_home\frontend"
$configFile = Join-Path $root "yggdrasil_home\config.yaml"
$serverFile = Join-Path $root "yggdrasil_home\server\index.mjs"
$readmeFile = Join-Path $root "README.md"
$changelogFile = Join-Path $root "yggdrasil_home\CHANGELOG.md"

Write-Host "1/6 Verifiserer TypeScript, enhetstester + Vite-bygg..." -ForegroundColor Cyan
npm test --prefix $frontendDir
if ($LASTEXITCODE -ne 0) {
  throw "Frontend-tester feilet — avbryter publisering til GitHub."
}
npm run build --prefix $frontendDir
if ($LASTEXITCODE -ne 0) {
  throw "Bygg feilet — avbryter publisering til GitHub."
}

Write-Host "2/6 Kjører sikkerhets-, TLS- og Vanaheim-tester (port 8099 må være ledig)..." -ForegroundColor Cyan
if (-not $env:OPENSSL) {
  $gitOpenSsl = "C:\Program Files\Git\usr\bin\openssl.exe"
  if (Test-Path $gitOpenSsl) { $env:OPENSSL = $gitOpenSsl }
}
Push-Location $root
try {
  node --test --test-concurrency=1 yggdrasil_home/server/safety.test.mjs yggdrasil_home/server/tablet.test.mjs yggdrasil_home/server/devices.test.mjs yggdrasil_home/server/vanaheim.test.mjs yggdrasil_home/server/energyEngine.test.mjs yggdrasil_home/server/energyAudit.test.mjs yggdrasil_home/server/archive.test.mjs
  if ($LASTEXITCODE -ne 0) {
    throw "Servertester feilet — avbryter publisering til GitHub."
  }
} finally {
  Pop-Location
}

Write-Host "3/6 Kjører personvern- og nøkkelsjekk..." -ForegroundColor Cyan
$candidateFiles = git -C $root ls-files --cached --others --exclude-standard
$forbiddenExts = $candidateFiles | Where-Object { $_ -match '\.(pem|key|crt|pfx|p12|csr)$' -or $_ -match '(^|/)(AGENTS|CLAUDE|AGENT_STATUS)\.md$' }
if ($forbiddenExts) {
  throw "Blokkert: Følgende sensitive/lokale filer kan ikke publiseres: $($forbiddenExts -join ', ')"
}
$scanPaths = $candidateFiles | Where-Object { $_ -ne 'release.ps1' } | ForEach-Object { Join-Path $root $_ }
$secretHits = Select-String -Path $scanPaths -Pattern 'BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY|eyJhbGci|192\.168\.|ha-oppsett\.md|yggdrasil-prosjekt\.md' -ErrorAction SilentlyContinue
if ($secretHits) {
  throw "Blokkert: Fant potensielt sensitivt innhold i: $($secretHits[0].Filename):$($secretHits[0].LineNumber)"
}

Write-Host "4/6 Øker og synkroniserer versjonsnummer..." -ForegroundColor Cyan
$yaml = Get-Content -Path $configFile -Raw
if ($Version) {
  if ($Version -notmatch '^\d+\.\d+\.\d+([-.][0-9A-Za-z.]+)?$') {
    throw "Ugyldig SemVer i -Version: '$Version' (kan ikke inneholde mellomrom)."
  }
  $nextVersion = $Version
} elseif ($yaml -match 'version:\s*"(\d+)\.(\d+)\.(\d+)-alpha\.(\d+)"') {
  $major = [int]$Matches[1]
  $minor = [int]$Matches[2]
  $patch = [int]$Matches[3]
  $alpha = [int]$Matches[4]
  switch ($Bump) {
    "major" { $nextVersion = "$($major + 1).0.0-alpha.1" }
    "minor" { $nextVersion = "$major.$($minor + 1).0-alpha.1" }
    "patch" { $nextVersion = "$major.$minor.$($patch + 1)-alpha.1" }
    "alpha" { $nextVersion = "$major.$minor.$patch-alpha.$($alpha + 1)" }
    default {
      if ($alpha -ge 10) {
        $nextVersion = "$major.$minor.$($patch + 1)-alpha.1"
      } else {
        $nextVersion = "$major.$minor.$patch-alpha.$($alpha + 1)"
      }
    }
  }
} elseif ($yaml -match 'version:\s*"(\d+)\.(\d+)\.(\d+)"') {
  $major = [int]$Matches[1]
  $minor = [int]$Matches[2]
  $patch = [int]$Matches[3]
  switch ($Bump) {
    "major" { $nextVersion = "$($major + 1).0.0" }
    "minor" { $nextVersion = "$major.$($minor + 1).0" }
    default { $nextVersion = "$major.$minor.$($patch + 1)" }
  }
} else {
  throw "Fant ikke gyldig version-felt i config.yaml"
}
$yaml = $yaml -replace 'version:\s*"[^"]+"', "version: `"$nextVersion`""
Set-Content -Path $configFile -Value $yaml -NoNewline

$serverSrc = Get-Content -Path $serverFile -Raw
$serverSrc = $serverSrc -replace "version:\s*'[^']+'", "version: '$nextVersion'"
Set-Content -Path $serverFile -Value $serverSrc -NoNewline

$readmeSrc = Get-Content -Path $readmeFile -Raw
$readmeSrc = $readmeSrc -replace '(\*\*Current Release:\*\*\s*`)[^`]+(`)', "`${1}$nextVersion`${2}"
Set-Content -Path $readmeFile -Value $readmeSrc -NoNewline

if (Test-Path $changelogFile) {
  $today = Get-Date -Format "yyyy-MM-dd"
  $changelogSrc = Get-Content -Path $changelogFile -Raw
  if ($changelogSrc -notmatch "(?m)^## v$([regex]::Escape($nextVersion))\b") {
    if ($changelogSrc -match "(?m)^## Unreleased\r?\n") {
      $changelogSrc = $changelogSrc -replace "(?m)^## Unreleased\r?\n", "## v$nextVersion ($today)`r`n"
    } else {
      $newEntry = "## v$nextVersion ($today)`r`n`r`n### Changed`r`n- $Message`r`n`r`n---`r`n`r`n"
      if ($changelogSrc -match "(?m)^---\r?\n\r?\n") {
        $changelogSrc = [regex]::Replace($changelogSrc, "(?m)^---\r?\n\r?\n", "---`r`n`r`n$newEntry", 1)
      } else {
        $changelogSrc = "$newEntry$changelogSrc"
      }
    }
    Set-Content -Path $changelogFile -Value $changelogSrc -NoNewline
  }
}
Write-Host "    Ny synkronisert versjon: v$nextVersion (inkl. CHANGELOG.md)" -ForegroundColor Green

Write-Host "5/6 Committer endringer lokalt..." -ForegroundColor Cyan
git -C $root add -A
git -C $root commit -m "v$nextVersion — $Message"
if ($LASTEXITCODE -ne 0) {
  throw "Git commit feilet."
}

Write-Host "6/6 Pusher til GitHub (origin main)..." -ForegroundColor Cyan
git -C $root push origin main
if ($LASTEXITCODE -ne 0) {
  throw "Git push feilet."
}

Write-Host ""
Write-Host "Ferdig! Yggdrasil Home v$nextVersion er publisert på GitHub." -ForegroundColor Green
Write-Host "I HAOS: Innstillinger -> Apper -> Appbutikk -> Sjekk etter oppdateringer -> Oppdater." -ForegroundColor Yellow
