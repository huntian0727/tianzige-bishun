$projRoot = Split-Path -Parent $PSScriptRoot
$androidSrc = Join-Path $projRoot "android"
$gradleFile = Join-Path $androidSrc "app\build.gradle"
$stageDir = Join-Path $env:TEMP "TianzigeAppAndroidBuild"

$gradleText = Get-Content $gradleFile -Raw
$versionName = "1.0.0"
if ($gradleText -match 'versionName\s+"([^"]+)"') {
    $versionName = $Matches[1]
}

$apkOut = Join-Path $projRoot "tianzige-bishun-v$versionName.apk"
$apkOutCn = Join-Path $projRoot "田字格笔顺-v$versionName.apk"

$env:JAVA_HOME = "$env:LOCALAPPDATA\Programs\jdk-17"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:Path = "$env:JAVA_HOME\bin;$env:LOCALAPPDATA\Programs\gradle-8.7\bin;$env:Path"

Write-Output "1. Syncing offline Hanzi data..."
node (Join-Path $projRoot "scripts\pack-data.mjs")
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Output "2. Staging Android project to ASCII path: $stageDir"
if (Test-Path $stageDir) { Remove-Item -Recurse -Force $stageDir }
Copy-Item -Recurse -Force $androidSrc $stageDir

Write-Output "3. Building release APK (v$versionName) with Gradle..."
Push-Location $stageDir
try {
    & "$env:LOCALAPPDATA\Programs\gradle-8.7\bin\gradle.bat" assembleRelease --no-daemon
    $gradleExit = $LASTEXITCODE
} finally {
    Pop-Location
}
if ($gradleExit -ne 0) { exit $gradleExit }

$builtApk = Join-Path $stageDir "app\build\outputs\apk\release\app-release.apk"
if (-not (Test-Path $builtApk)) {
    Write-Error "Built APK not found at $builtApk"
    exit 1
}

Copy-Item -Force $builtApk $apkOut
Copy-Item -Force $builtApk $apkOutCn
$sizeMB = [math]::Round((Get-Item $apkOut).Length / 1MB, 2)
Write-Output "=== BUILD SUCCESS ==="
Write-Output "APK Path: $apkOut ($sizeMB MB)"
Write-Output "CN Copy : $apkOutCn"
