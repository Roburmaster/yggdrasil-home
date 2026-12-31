# Builds the app. Never talks to a connected device.
# Usage: .\build.ps1            tests, lint and a signed APK in dist\
#        .\build.ps1 <tasks>    any other Gradle tasks
# WALLPANEL_TOOLS: a folder with jdk (17) and sdk (Android SDK). Without it, JAVA_HOME and ANDROID_HOME are used.
# WALLPANEL_SIGNING: the folder with the signing key. Without it, "signing" beside this file.
param([Parameter(ValueFromRemainingArguments)][string[]]$Tasks)
if ($env:WALLPANEL_TOOLS) {
    $env:JAVA_HOME = "$env:WALLPANEL_TOOLS\jdk"
    $env:ANDROID_HOME = "$env:WALLPANEL_TOOLS\sdk"
    $env:ANDROID_USER_HOME = "$env:WALLPANEL_TOOLS\android-user"
    $env:GRADLE_USER_HOME = "$env:WALLPANEL_TOOLS\gradle-home"
}
if (-not $env:JAVA_HOME -or -not $env:ANDROID_HOME) { throw 'Set WALLPANEL_TOOLS, or JAVA_HOME and ANDROID_HOME.' }
$full = -not $Tasks
if ($full) { $Tasks = 'testDebugUnitTest', 'lintRelease', 'assembleRelease' }
if ($Tasks -match 'install|connected') { throw 'This script never touches a device.' }
& "$PSScriptRoot\gradlew.bat" -p $PSScriptRoot --console=plain @Tasks
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
if ($full) {
    $signed = "$PSScriptRoot\app\build\outputs\apk\release\app-release.apk"
    if (-not (Test-Path $signed)) { Write-Output 'Built without a signing key, so there is no APK to install.'; exit 0 }
    $version = [regex]::Match((Get-Content "$PSScriptRoot\app\build.gradle.kts" -Raw), 'versionName = .*"([\d.]+)"').Groups[1].Value
    New-Item -ItemType Directory -Force "$PSScriptRoot\dist" | Out-Null
    $apk = "$PSScriptRoot\dist\YggdrasilWallPanel-$version.apk"
    Copy-Item $signed $apk -Force -ErrorAction Stop
    & "$env:ANDROID_HOME\build-tools\35.0.0\apksigner.bat" verify --print-certs $apk
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    Get-Item $apk | Select-Object Name, Length | Format-List
    Get-FileHash $apk -Algorithm SHA256 | Format-List
}
