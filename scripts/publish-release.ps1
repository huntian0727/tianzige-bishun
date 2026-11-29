param(
    [Parameter(Mandatory=$true)]
    [string]$Version,
    [string]$Notes = "常规优化与体验改进"
)

$ErrorActionPreference = 'Stop'
$projRoot = Split-Path -Parent $PSScriptRoot
$gradleFile = Join-Path $projRoot "android\app\build.gradle"

$cleanVer = $Version.TrimStart('v', 'V')
$tag = "v$cleanVer"

# 1. 自动递增 versionCode 并更新 versionName
$content = Get-Content $gradleFile -Raw
if ($content -match 'versionCode\s+(\d+)') {
    $nextCode = ([int]$Matches[1]) + 1
    $content = $content -replace 'versionCode\s+\d+', "versionCode $nextCode"
}
$content = $content -replace 'versionName\s+"[^"]+"', "versionName `"$cleanVer`""
$content = $content.TrimStart([char]0xFEFF)
[System.IO.File]::WriteAllText($gradleFile, $content, [System.Text.UTF8Encoding]::new($false))

Write-Output "Updated build.gradle -> versionName=$cleanVer, versionCode=$nextCode"

# 2. 重新编译正式签名 APK
& powershell -ExecutionPolicy Bypass -File (Join-Path $projRoot "scripts\build-apk.ps1")
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$apkFile = Join-Path $projRoot "tianzige-bishun-v$cleanVer.apk"
if (-not (Test-Path $apkFile)) {
    throw "Expected APK not found: $apkFile"
}

# 生成免限流更新清单 latest.json（随 APK 一起附带到 GitHub Release）
$apkSize = (Get-Item $apkFile).Length
$manifestPath = Join-Path $env:TEMP "latest.json"
$manifestObj = [ordered]@{
    version      = $cleanVer
    tagName      = $tag
    releaseNotes = $Notes
    htmlUrl      = "https://github.com/huntian0727/tianzige-bishun/releases/tag/$tag"
    apkName      = "tianzige-bishun-v$cleanVer.apk"
    apkUrl       = "https://github.com/huntian0727/tianzige-bishun/releases/download/$tag/tianzige-bishun-v$cleanVer.apk"
    apkSize      = $apkSize
}
$manifestJson = $manifestObj | ConvertTo-Json -Depth 4
[System.IO.File]::WriteAllText($manifestPath, $manifestJson, [System.Text.UTF8Encoding]::new($false))

# 3. 提交代码、打 Tag、推送并创建 GitHub Release
Push-Location $projRoot
try {
    git add .
    git commit -m "release: $tag"
    git tag -a $tag -m "Release $tag"
    git push origin main --follow-tags
    gh release create $tag $apkFile $manifestPath --title "田字格笔顺 $tag" --notes $Notes
} finally {
    Pop-Location
}

Write-Output "=== PUBLISHED $tag TO GITHUB RELEASES ==="
