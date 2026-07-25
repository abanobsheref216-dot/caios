<#
  CAIOS - GitHub MCP Server Setup
  ================================
  Downloads the official github/github-mcp-server binary, verifies its SHA256
  checksum, and registers it in the Claude Desktop config.

  The GitHub token is read automatically from your backup config.
  It is never written into this script and you are never asked to paste it.

  NOTE: This script is intentionally English-only. Windows PowerShell 5.1 reads
  .ps1 files as ANSI when there is no BOM, which corrupts non-ASCII text and
  breaks parsing. Keep it ASCII.

  Run:
      cd D:\caios-workspace\config
      .\setup-github-mcp.ps1

  If execution is blocked:
      powershell -ExecutionPolicy Bypass -File .\setup-github-mcp.ps1
#>

$ErrorActionPreference = "Stop"

# --- Settings ---------------------------------------------------------------
$Version      = "1.1.2"
$ExpectedHash = "9EF5FAFCEBC8E21C702E05ACD2919D88955D02A98C58D815580BB501D8D4C980"
$Url          = "https://github.com/github/github-mcp-server/releases/download/v$Version/github-mcp-server_Windows_x86_64.zip"

$BinDir  = "D:\caios-workspace\bin"
$ExePath = Join-Path $BinDir "github-mcp-server.exe"
$ZipPath = Join-Path $env:TEMP "github-mcp-server.zip"

# Config location is resolved at runtime - see step 2.
# Claude Desktop may be installed as:
#   - MSIX / Microsoft Store  -> %LOCALAPPDATA%\Packages\Claude_*\LocalCache\Roaming\Claude\
#     (the app writes to %APPDATA%\Claude but Windows redirects it into the package)
#   - classic installer       -> %APPDATA%\Claude\  or  %LOCALAPPDATA%\Claude-3p\
$ConfigDir = $null
$Config    = $null
$Backup    = $null

function Step($n, $msg) { Write-Host "`n[$n] $msg" -ForegroundColor Cyan }
function OK($msg)       { Write-Host "    OK   $msg" -ForegroundColor Green }
function Warn($msg)     { Write-Host "    WARN $msg" -ForegroundColor Yellow }
function Die($msg)      { Write-Host "`nSTOP: $msg" -ForegroundColor Red; exit 1 }

# Write UTF-8 WITHOUT BOM. Set-Content -Encoding UTF8 on PS 5.1 adds a BOM,
# which can break strict JSON parsers reading the config.
function Write-Utf8NoBom($path, $text) {
    $enc = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($path, $text, $enc)
}

Write-Host "CAIOS - GitHub MCP Setup" -ForegroundColor White
Write-Host "PowerShell version: $($PSVersionTable.PSVersion)"

# --- 1. Architecture check --------------------------------------------------
Step 1 "Checking CPU architecture"
if ($env:PROCESSOR_ARCHITECTURE -ne "AMD64") {
    Die "Architecture is '$env:PROCESSOR_ARCHITECTURE', not AMD64. Edit `$Url to use github-mcp-server_Windows_arm64.zip and update `$ExpectedHash from the release page."
}
OK "AMD64"

# --- 2. Locate the real config ----------------------------------------------
Step 2 "Locating Claude Desktop config"

# MSIX packages are checked FIRST: on a Store install %APPDATA%\Claude does not
# exist on disk at all, so path-guessing fails and only the package path works.
$searchPaths = @()
$searchPaths += (Get-ChildItem (Join-Path $env:LOCALAPPDATA "Packages") -Directory -Filter "Claude_*" -ErrorAction SilentlyContinue |
                 ForEach-Object { Join-Path $_.FullName "LocalCache\Roaming\Claude\claude_desktop_config.json" })
$searchPaths += Join-Path $env:APPDATA      "Claude\claude_desktop_config.json"
$searchPaths += Join-Path $env:LOCALAPPDATA "Claude\claude_desktop_config.json"
$searchPaths += Join-Path $env:LOCALAPPDATA "Claude-3p\claude_desktop_config.json"

$found = @()
foreach ($p in $searchPaths) {
    if (Test-Path $p) {
        $item = Get-Item $p
        $found += $item
        Write-Host ("    ..   found: {0}  ({1} bytes, {2})" -f $p, $item.Length, $item.LastWriteTime) -ForegroundColor DarkGray
    }
}

if ($found.Count -eq 0) { Die "No claude_desktop_config.json found in any known location." }

if ($found.Count -gt 1) {
    Warn "Multiple configs found. Picking the one containing 'mcpServers', else the most recently modified."
    $withServers = $found | Where-Object {
        try { (Get-Content $_.FullName -Raw -Encoding UTF8 | ConvertFrom-Json).mcpServers -ne $null } catch { $false }
    }
    $chosen = if ($withServers) { ($withServers | Sort-Object LastWriteTime -Descending)[0] }
              else              { ($found       | Sort-Object LastWriteTime -Descending)[0] }
} else {
    $chosen = $found[0]
}

$Config    = $chosen.FullName
$ConfigDir = Split-Path $Config -Parent
$Backup    = Join-Path $ConfigDir "claude_desktop_config.backup.json"
OK "using: $Config"

# --- 2b. Claude must not be running -----------------------------------------
# A running instance can rewrite the config on exit and silently discard edits.
$running = Get-Process -Name "Claude" -ErrorAction SilentlyContinue
if ($running) {
    Die "Claude Desktop is RUNNING (PID $($running.Id -join ', ')). Quit it from the SYSTEM TRAY (right-click -> Quit), then run this script again. Editing the config while it runs can be overwritten on exit."
}
OK "Claude Desktop is not running"

# --- 3. Find the GitHub token -----------------------------------------------
# Search every plausible source in order, then fall back to a secure prompt.
Step 3 "Locating GitHub token"

function Get-TokenFrom($path) {
    if (-not (Test-Path $path)) { return $null }
    try {
        $j = Get-Content $path -Raw -Encoding UTF8 | ConvertFrom-Json
        $t = $j.mcpServers.github.env.GITHUB_PERSONAL_ACCESS_TOKEN
        if ($t -and $t -ne "REPLACE_WITH_NEW_TOKEN" -and $t -ne "YOUR_KEY_HERE") { return $t }
    } catch { }
    return $null
}

$token  = $null
$source = $null

# candidates: live config, named backup, any timestamped .bak, MERGED.json
$candidates = @($Config, $Backup)
$candidates += (Get-ChildItem $ConfigDir -Filter "*.bak" -ErrorAction SilentlyContinue |
                Sort-Object LastWriteTime -Descending | ForEach-Object { $_.FullName })
$candidates += "D:\caios-workspace\config\claude_desktop_config.MERGED.json"

foreach ($c in $candidates) {
    $t = Get-TokenFrom $c
    if ($t) { $token = $t; $source = $c; break }
    if (Test-Path $c) { Write-Host "    ..   no usable token in $(Split-Path $c -Leaf)" -ForegroundColor DarkGray }
}

if ($token) {
    OK "token found in: $(Split-Path $source -Leaf)"
} else {
    Warn "No token found in any config file."
    Write-Host ""
    Write-Host "  Paste your GitHub Personal Access Token below." -ForegroundColor Yellow
    Write-Host "  Input is hidden and is written only to the Claude config." -ForegroundColor DarkGray
    Write-Host "  Leave empty to abort." -ForegroundColor DarkGray
    Write-Host ""
    $secure = Read-Host "  GITHUB_PERSONAL_ACCESS_TOKEN" -AsSecureString
    $bstr   = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    $token  = [Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)

    if (-not $token) { Die "No token provided. Aborted - nothing was changed." }
    OK "token accepted from prompt"
}

$masked = $token.Substring(0, [Math]::Min(7, $token.Length)) + "..." + $token.Substring($token.Length - 4)
OK "using token: $masked"

# --- 4. Download ------------------------------------------------------------
Step 4 "Downloading github-mcp-server v$Version"
New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$ProgressPreference = "SilentlyContinue"
Invoke-WebRequest -Uri $Url -OutFile $ZipPath -UseBasicParsing
$sizeMb = [math]::Round((Get-Item $ZipPath).Length / 1MB, 1)
OK "downloaded ($sizeMb MB)"

# --- 5. Verify checksum -----------------------------------------------------
Step 5 "Verifying SHA256 checksum"
$actual = (Get-FileHash $ZipPath -Algorithm SHA256).Hash
if ($actual -ne $ExpectedHash) {
    Remove-Item $ZipPath -Force
    Die "Checksum MISMATCH. Expected $ExpectedHash but got $actual. The download was deleted. Do not run it."
}
OK "checksum matches - file is authentic"

# --- 6. Extract -------------------------------------------------------------
Step 6 "Extracting"
Expand-Archive -Path $ZipPath -DestinationPath $BinDir -Force
Remove-Item $ZipPath -Force
if (-not (Test-Path $ExePath)) { Die "github-mcp-server.exe not found after extraction in $BinDir" }
OK $ExePath

# --- 7. Smoke test ----------------------------------------------------------
Step 7 "Testing the binary"
$verOut = (& $ExePath --version 2>&1) -join " "
OK "runs: $verOut"

# --- 8. Update config -------------------------------------------------------
Step 8 "Updating Claude Desktop config"

$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$stampBak = Join-Path $ConfigDir "claude_desktop_config.$stamp.bak"
Copy-Item $Config $stampBak
OK "timestamped backup: claude_desktop_config.$stamp.bak"

$raw = Get-Content $Config -Raw -Encoding UTF8
if (-not $raw -or $raw.Trim().Length -eq 0) {
    Warn "Config file is EMPTY. Starting a fresh object."
    $cfg = [PSCustomObject]@{}
} else {
    $cfg = $raw | ConvertFrom-Json
}
if (-not $cfg) { $cfg = [PSCustomObject]@{} }

# Show what is actually in the file - useful when things are not as expected.
$topKeys = @($cfg.PSObject.Properties.Name)
if ($topKeys.Count -gt 0) {
    OK ("existing top-level keys: " + ($topKeys -join ", "))
} else {
    Warn "config has NO top-level keys"
}

# mcpServers may be missing entirely - create it rather than failing.
if (-not $cfg.PSObject.Properties.Name -contains "mcpServers" -or $null -eq $cfg.mcpServers) {
    $cfg | Add-Member -NotePropertyName "mcpServers" -NotePropertyValue ([PSCustomObject]@{}) -Force
    Warn "'mcpServers' was missing - created it"
} else {
    OK ("existing mcpServers: " + (@($cfg.mcpServers.PSObject.Properties.Name) -join ", "))
}

$githubEntry = [PSCustomObject]@{
    command = $ExePath
    args    = @("stdio")
    env     = [PSCustomObject]@{ GITHUB_PERSONAL_ACCESS_TOKEN = $token }
}

# -Force makes Add-Member overwrite an existing property, so one call covers both cases.
$cfg.mcpServers | Add-Member -NotePropertyName "github" -NotePropertyValue $githubEntry -Force
OK "'github' entry written"

# Make sure obsidian survives even if the file had lost it.
if (-not $cfg.mcpServers.obsidian) {
    Warn "'obsidian' entry was missing - restoring it"
    $obsidianEntry = [PSCustomObject]@{
        command = "node"
        args    = @("D:/caios-workspace/mcp-servers/obsidian-mcp/index.js")
        env     = [PSCustomObject]@{ VAULT_PATH = "D:/caios-workspace/vault" }
    }
    $cfg.mcpServers | Add-Member -NotePropertyName "obsidian" -NotePropertyValue $obsidianEntry -Force
}

$json = $cfg | ConvertTo-Json -Depth 25
Write-Utf8NoBom $Config $json
OK "config written (UTF-8, no BOM)"

# --- 9. Verify --------------------------------------------------------------
Step 9 "Verifying result"
$final = Get-Content $Config -Raw -Encoding UTF8 | ConvertFrom-Json
OK ("mcpServers: " + ($final.mcpServers.PSObject.Properties.Name -join ", "))

if ($final.mcpServers.obsidian)  { OK "obsidian entry intact" }        else { Warn "obsidian entry MISSING" }
if ($final.mcpServers.github)    { OK "github entry present" }         else { Warn "github entry MISSING" }
if ($final.coworkUserFilesPath)  { OK "coworkUserFilesPath preserved" } else { Warn "coworkUserFilesPath MISSING" }
if ($final.preferences) {
    OK ("preferences preserved (" + $final.preferences.PSObject.Properties.Count + " keys)")
} else {
    Warn "preferences MISSING - restore from $stampBak"
}

Write-Host ""
Write-Host "------------------------------------------------------------" -ForegroundColor Cyan
Write-Host "  Done. One thing left:" -ForegroundColor Cyan
Write-Host "------------------------------------------------------------" -ForegroundColor Cyan
Write-Host ""
Write-Host "  1. Quit Claude Desktop from the SYSTEM TRAY (right-click -> Quit)"
Write-Host "     Closing the window is not enough."
Write-Host "  2. Start it again."
Write-Host "  3. Ask it: 'list my GitHub repos'"
Write-Host ""
Write-Host "  If it fails, check the logs folder under:"
Write-Host "     $ConfigDir"
Write-Host ""
Write-Host "  To roll back:"
Write-Host "     copy `"$stampBak`" `"$Config`""
Write-Host ""
