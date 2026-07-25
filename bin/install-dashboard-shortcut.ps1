# CAIOS — تثبيت شورت كات لوحة التحكم + وصل الـ MCP server
#
# الاستخدام (مرة واحدة، من جذر المشروع بعد npm install):
#   powershell -ExecutionPolicy Bypass -File .\bin\install-dashboard-shortcut.ps1
#
# بيعمل اتنين:
#   1) شورت كات "CAIOS Dashboard.lnk" على سطح المكتب — بيشغّل
#      bin\start-dashboard.ps1 (بيتأكد السيرفر شغال + يفتح المتصفح).
#   2) يضيف "caios-dashboard" لملف Claude Desktop config الحقيقي —
#      عشان Claude (بعد إعادة تشغيل التطبيق) يقدر يتحكم في نفس
#      البنية التحتية من جوّه المحادثة (mcp-servers/dashboard-mcp).
#      بياخد باك أب من الملف قبل أي تعديل.

$ErrorActionPreference = "Stop"
# 🔴 الجذر بيتحسب من مكان الملف نفسه — راجع bin/start-dashboard.ps1
# لنفس السبب: الشورت كات لازم يشتغل من أي مسار اتنصّب فيه المشروع.
$root = Split-Path -Parent $PSScriptRoot

Write-Host "== 1) شورت كات سطح المكتب ==" -ForegroundColor Cyan

$desktop = [Environment]::GetFolderPath("Desktop")
$shortcutPath = Join-Path $desktop "CAIOS Dashboard.lnk"
$targetScript = Join-Path $root "bin\start-dashboard.ps1"

$WshShell = New-Object -ComObject WScript.Shell
$shortcut = $WshShell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = "powershell.exe"
$shortcut.Arguments = "-WindowStyle Hidden -ExecutionPolicy Bypass -File `"$targetScript`""
$shortcut.WorkingDirectory = $root
$shortcut.IconLocation = "shell32.dll,13"
$shortcut.Description = "افتح لوحة تحكم CAIOS (localhost:4590)"
$shortcut.Save()

Write-Host "  تم: $shortcutPath" -ForegroundColor Green

Write-Host "`n== 2) وصل caios-dashboard MCP في Claude Desktop config ==" -ForegroundColor Cyan

# مسارات معروفة لملف الإعداد — بيختلف حسب نسخة/تركيب Claude Desktop
$candidatePaths = @(
    "$env:APPDATA\Claude\claude_desktop_config.json",
    "$env:LOCALAPPDATA\Claude-3p\claude_desktop_config.json",
    "$env:LOCALAPPDATA\Packages\Claude_pzs8sxrjxfjjc\LocalCache\Roaming\Claude\claude_desktop_config.json"
)
$configPath = $candidatePaths | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $configPath) {
    Write-Host "  ⚠️ مالقيتش ملف الإعداد في أي مسار معروف." -ForegroundColor Yellow
    Write-Host "  الشورت كات اتعمل برضه — بس محتاج تضيف الـ MCP entry يدوي."
    Write-Host "  شوف config\claude_desktop_config.json.example تحت مفتاح caios-dashboard."
} else {
    $backupPath = "$configPath.backup-$(Get-Date -Format yyyyMMdd-HHmmss)"
    Copy-Item $configPath $backupPath
    Write-Host "  باك أب: $backupPath"

    $json = Get-Content $configPath -Raw | ConvertFrom-Json

    if (-not $json.mcpServers) {
        $json | Add-Member -MemberType NoteProperty -Name mcpServers -Value ([pscustomobject]@{})
    }

    $entry = [pscustomobject]@{
        command = "node"
        args    = @("$($root -replace '\\','/')/mcp-servers/dashboard-mcp/index.js")
        env     = [pscustomobject]@{ CAIOS_ROOT = ($root -replace '\\','/') }
    }

    if ($json.mcpServers.PSObject.Properties.Name -contains "caios-dashboard") {
        $json.mcpServers."caios-dashboard" = $entry
        Write-Host "  caios-dashboard كان موجود — اتحدّث."
    } else {
        $json.mcpServers | Add-Member -MemberType NoteProperty -Name "caios-dashboard" -Value $entry
        Write-Host "  caios-dashboard اتضاف."
    }

    ($json | ConvertTo-Json -Depth 10) | Set-Content $configPath -Encoding UTF8
    Write-Host "  اتكتب: $configPath" -ForegroundColor Green
    Write-Host "`n  🔴 لازم تقفل Claude Desktop كامل من الـ system tray وتفتحه تاني" -ForegroundColor Red
    Write-Host "     عشان الـ MCP الجديد يظهر."
}

Write-Host "`n✅ خلص. دبل كليك على 'CAIOS Dashboard' على سطح المكتب أي وقت." -ForegroundColor Green
