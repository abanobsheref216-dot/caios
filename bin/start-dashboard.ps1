# CAIOS — لانشر لوحة التحكم
#
# ده اللي الشورت كات على سطح المكتب بيشغّله. بيتأكد إن السيرفر شغال
# (ميفتحش نسخة تانية لو أصلاً موجود)، وبعدين يفتح المتصفح على
# http://localhost:4590.

$ErrorActionPreference = "SilentlyContinue"
# 🔴 الجذر بيتحسب من مكان الملف نفسه — مش مسار مكتوب — عشان الشورت
# كات يشتغل صح مهما كان المشروع اتنصّب فين على جهازك.
$root = Split-Path -Parent $PSScriptRoot
$port = 4590

function Test-PortOpen($port) {
    try {
        $client = New-Object System.Net.Sockets.TcpClient
        $iar = $client.BeginConnect("127.0.0.1", $port, $null, $null)
        $ok = $iar.AsyncWaitHandle.WaitOne(500, $false)
        if ($ok -and $client.Connected) { $client.Close(); return $true }
        $client.Close()
        return $false
    } catch {
        return $false
    }
}

if (-not (Test-PortOpen $port)) {
    Start-Process -FilePath "node" -ArgumentList "bin\dashboard-control.js" `
        -WorkingDirectory $root -WindowStyle Minimized
    # استنى السيرفر يفوق قبل ما نفتح المتصفح
    $tries = 0
    while (-not (Test-PortOpen $port) -and $tries -lt 20) {
        Start-Sleep -Milliseconds 500
        $tries++
    }
}

Start-Process "http://localhost:$port"
