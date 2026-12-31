# Creates the signing key once. Never replaces an existing one: installed apps only accept updates with the same key.
$tools = $env:WALLPANEL_TOOLS
$java = if ($tools) { "$tools\jdk" } else { $env:JAVA_HOME }
$folder = Join-Path $PSScriptRoot 'signing'
$store = Join-Path $folder 'wallpanel.p12'
if (Test-Path $store) { Write-Output 'The key already exists.'; exit 0 }
New-Item -ItemType Directory -Force $folder | Out-Null
$bytes = New-Object byte[] 24
$random = [Security.Cryptography.RandomNumberGenerator]::Create()
$random.GetBytes($bytes)
$env:WALLPANEL_KEY = ($bytes | ForEach-Object { $_.ToString('x2') }) -join ''
& "$java\bin\keytool.exe" -genkeypair -storetype PKCS12 -keystore $store -alias wallpanel -keyalg RSA -keysize 3072 -validity 18250 -dname 'CN=Yggdrasil WallPanel' -storepass:env WALLPANEL_KEY
$lines = 'storeFile=wallpanel.p12', 'keyAlias=wallpanel', "storePassword=$env:WALLPANEL_KEY"
Set-Content -Path (Join-Path $folder 'keystore.properties') -Value $lines -Encoding ascii
$env:WALLPANEL_KEY = $null
Write-Output 'Key created. Back up the signing folder.'
