# CAIOS Installer

Three ways to get CAIOS running, from least to most technical:

## 1. The `.exe` (easiest)

If a compiled `CAIOS-Setup.exe` is attached to a [GitHub Release](../../releases), just run it. It will:

1. Check for Node.js (and send you to nodejs.org if it's missing)
2. Download CAIOS to `%USERPROFILE%\caios-workspace`
3. Run `npm install`
4. Create a "CAIOS Dashboard" shortcut on your desktop
5. Open a welcome page explaining what CAIOS is and how it works

## 2. The PowerShell script directly

No compiling needed — this is what the `.exe` runs internally:

```powershell
powershell -ExecutionPolicy Bypass -File installer.ps1
```

Optional parameters:

```powershell
powershell -ExecutionPolicy Bypass -File installer.ps1 -InstallDir "D:\caios-workspace" -Branch "main"
```

## 3. Build the `.exe` yourself

You need [Inno Setup](https://jrsoftware.org/isinfo.php) (free) installed.

1. Open `caios-installer.iss` in Inno Setup
2. Build → Compile
3. Find `Output\CAIOS-Setup.exe`

The `.iss` script doesn't bundle the project itself — `installer.ps1` downloads it from GitHub at install time, so the `.exe` stays small and always fetches the current `main` branch.

## After installing

The installer gets you the dashboard and the project files, but Claude Desktop still needs to be told where the MCP servers are — that step can't be automated safely (it means editing your Claude config). See [`../SETUP.md`](../SETUP.md) step 2 for that, or run `bin\install-dashboard-shortcut.ps1` again any time to re-link the dashboard MCP server after moving the install.
