<#
CAIOS — Windows Installer

يعمل 4 حاجات بالترتيب:
  1) ينزّل المشروع (git clone لو git موجود، وإلا zip من GitHub)
  2) يشغّل npm install
  3) يعمل شورت كات "CAIOS Dashboard" على سطح المكتب
  4) يفتح صفحة ترحيب (welcome.html) فيها خطوات onboarding

الاستخدام المباشر:
  powershell -ExecutionPolicy Bypass -File installer.ps1
  powershell -ExecutionPolicy Bypass -File installer.ps1 -InstallDir "D:\caios-workspace"

ده نفس السكربت اللي Inno Setup (caios-installer.iss) بيغلّفه في .exe واحد —
لو مش عايز تبني installer.exe، تقدر تشغّل السكربت ده لوحده وهيعمل نفس الحاجة.
#>

param(
    [string]$InstallDir = "$env:USERPROFILE\caios-workspace",
    [string]$RepoUrl = "https://github.com/abanobsheref216-dot/caios",
    [string]$Branch = "main"
)

$ErrorActionPreference = "Stop"

function Write-Step($n, $text) {
    Write-Host "`n[$n] $text" -ForegroundColor Cyan
}

function Test-Command($name) {
    return [bool](Get-Command $name -ErrorAction SilentlyContinue)
}

Write-Host "=================================================" -ForegroundColor Green
Write-Host "   CAIOS — Claude AI Operating System — Installer" -ForegroundColor Green
Write-Host "=================================================" -ForegroundColor Green

# ── 0) فحص المتطلبات ─────────────────────────────────────────────
Write-Step 0 "فحص المتطلبات"

if (-not (Test-Command "node")) {
    Write-Host "  ❌ Node.js مش متنصّب." -ForegroundColor Red
    Write-Host "  نصّبه من https://nodejs.org (LTS) وشغّل الـ installer تاني."
    Start-Process "https://nodejs.org"
    exit 1
}
Write-Host "  ✅ Node.js: $(node -v)"

if (Test-Path $InstallDir) {
    Write-Host "  ⚠️ المجلد موجود بالفعل: $InstallDir" -ForegroundColor Yellow
    $answer = Read-Host "  هل تكمل واستخدمه؟ (y/n)"
    if ($answer -ne "y") { exit 0 }
}

# ── 1) تنزيل المشروع ──────────────────────────────────────────────
Write-Step 1 "تنزيل CAIOS إلى $InstallDir"

if (Test-Command "git") {
    if (-not (Test-Path $InstallDir)) {
        git clone --branch $Branch $RepoUrl $InstallDir
    } else {
        Write-Host "  المجلد موجود — بنعمل git pull بدل clone."
        Push-Location $InstallDir
        git pull
        Pop-Location
    }
} else {
    Write-Host "  git مش متنصّب — بننزّل zip بدل clone."
    $zipUrl = "$RepoUrl/archive/refs/heads/$Branch.zip"
    $zipPath = Join-Path $env:TEMP "caios.zip"
    Invoke-WebRequest -Uri $zipUrl -OutFile $zipPath
    $extractDir = Join-Path $env:TEMP "caios-extract"
    if (Test-Path $extractDir) { Remove-Item $extractDir -Recurse -Force }
    Expand-Archive -Path $zipPath -DestinationPath $extractDir
    $inner = Get-ChildItem $extractDir | Select-Object -First 1
    if (-not (Test-Path $InstallDir)) { New-Item -ItemType Directory -Path $InstallDir | Out-Null }
    Copy-Item "$($inner.FullName)\*" $InstallDir -Recurse -Force
    Remove-Item $zipPath -Force
    Remove-Item $extractDir -Recurse -Force
}
Write-Host "  ✅ اتنزّل في: $InstallDir" -ForegroundColor Green

# ── 2) npm install ────────────────────────────────────────────────
Write-Step 2 "تنصيب الـ dependencies (npm install)"
Push-Location $InstallDir
npm install
Pop-Location
Write-Host "  ✅ خلص" -ForegroundColor Green

# ── 3) شورت كات سطح المكتب ────────────────────────────────────────
Write-Step 3 "عمل شورت كات لوحة التحكم"
Push-Location $InstallDir
powershell -ExecutionPolicy Bypass -File "bin\install-dashboard-shortcut.ps1"
Pop-Location

# ── 4) صفحة الترحيب ───────────────────────────────────────────────
Write-Step 4 "فتح صفحة الترحيب"

$welcomeSrc = Join-Path $PSScriptRoot "welcome.html"
$welcomeDst = Join-Path $InstallDir "welcome.html"
if (Test-Path $welcomeSrc) {
    Copy-Item $welcomeSrc $welcomeDst -Force
} else {
    # لو السكربت اتشغّل من جوّه الـ .exe المبني بـ Inno Setup، الملف
    # بيكون متنسخ جنبه في نفس مجلد التركيب، مش جنب السكربت.
    $welcomeAlt = Join-Path (Split-Path $PSScriptRoot -Parent) "welcome.html"
    if (Test-Path $welcomeAlt) { Copy-Item $welcomeAlt $welcomeDst -Force }
}
if (Test-Path $welcomeDst) {
    Start-Process $welcomeDst
} else {
    Write-Host "  ⚠️ welcome.html مالقيتوش — افتح الداشبورد يدوي من الشورت كات." -ForegroundColor Yellow
}

Write-Host "`n=================================================" -ForegroundColor Green
Write-Host "  ✅ التركيب خلص. دبل كليك على 'CAIOS Dashboard'" -ForegroundColor Green
Write-Host "     على سطح المكتب أي وقت، أو راجع SETUP.md" -ForegroundColor Green
Write-Host "     لربط Claude Desktop بالـ MCP servers." -ForegroundColor Green
Write-Host "=================================================" -ForegroundColor Green
