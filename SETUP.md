# 🔧 CAIOS — Manual Setup Guide

This is the full, from-scratch setup for professionals who want to understand every piece rather than just run an installer. If you want the one-click experience instead, see [`installer/README.md`](installer/README.md).

Estimated time: 20–30 minutes.

## 0. Prerequisites

| Tool | Version | Check |
|---|---|---|
| Node.js | ≥ 18 (LTS recommended) | `node -v` |
| npm | ships with Node | `npm -v` |
| Git | any recent version | `git -v` |
| Claude Desktop | current release | — |
| Obsidian (optional but recommended) | current release | — |

## 1. Clone and install

```powershell
git clone https://github.com/abanobsheref216-dot/caios.git
cd caios
npm install
```

> ⚠️ **`zod` version pinning.** This repo pins `zod@^3.23.8` and `zod-to-json-schema@~3.23.0` via `overrides` in `package.json` — newer `zod-to-json-schema` versions import a path (`zod/v3`) that doesn't exist in `zod` 3.x, and Node treats that as a directory import and throws. If you ever bump these versions, bump them together, and delete **every nested** `node_modules` (not just the root one) before reinstalling, or npm will think the workspace is already satisfied and skip the update.

## 2. Point Claude Desktop at the MCP servers

CAIOS talks to Claude through [MCP servers](https://modelcontextprotocol.io) — small Node processes that expose tools (read a vault note, post a scheduled task, etc.).

1. Find your Claude Desktop config file. The common location is:
   ```
   %APPDATA%\Claude\claude_desktop_config.json
   ```
   Some builds use `%LOCALAPPDATA%\Claude-3p\claude_desktop_config.json` instead — search for it if the common path doesn't exist:
   ```powershell
   Get-ChildItem "$env:LOCALAPPDATA","$env:APPDATA" -Filter "claude_desktop_config*.json" -Recurse -ErrorAction SilentlyContinue | Select FullName
   ```
2. **Back it up first** — the real file likely has other settings (preferences, other MCP servers) you don't want to lose:
   ```powershell
   copy $cfg "$cfg.backup.json"
   ```
3. Open [`config/claude_desktop_config.json.example`](config/claude_desktop_config.json.example) and merge its `mcpServers` block into your real config — **inside** the existing `mcpServers` object, don't overwrite the file. Replace every `C:/path/to/your/caios-workspace` with the actual path where you cloned this repo.
4. Restart Claude Desktop **completely** from the system tray (closing the window isn't enough — the MCP server processes stay attached to the app process).
5. Verify: in Claude Desktop, open the 🔌 tools icon and confirm the servers listed below show up with their tool counts.

| Server | Tools | What it does |
|---|---|---|
| `obsidian` | 15 | Read/write the vault, build the knowledge graph |
| `youtube` | 10 | Transcript extraction and video analysis |
| `search` | 4 | Web search (DuckDuckGo by default, Brave as an upgrade) |
| `research` | 4 | Full research report generation |
| `instagram` / `linkedin` | 8 / 6 | Vault-note-based social tracking (no token required unless you want live posting) |
| `caios-dashboard` | 38 | Everything the dashboard exposes — notifications, publish requests, scheduled tasks, connectors, workers, token budget |

## 3. Set up the vault

```powershell
# Open Obsidian → "Open folder as vault" → point it at:
<your-clone-path>\vault
```

Copy the memory templates so Claude has somewhere to write:

```powershell
copy memory\context.md.example memory\context.md
copy memory\preferences.md.example memory\preferences.md
```

## 4. Environment variables (optional upgrades)

```powershell
copy config\.env.example config\.env
```

Everything in `.env` is **optional** — `search-mcp` works out of the box with DuckDuckGo. Add `BRAVE_API_KEY` (free, 2000 searches/month) or Google Custom Search keys to upgrade it. See the comments in `.env.example` for where to get each key.

## 5. Notifications (dashboard + Slack)

CAIOS can notify you about pending publish requests, scheduled task results, token budget overruns, and test failures — through the dashboard (always) and optionally a Slack DM.

1. Connect Slack as a Cowork/Claude connector (or configure your own Slack app if running standalone).
2. Set your Slack user ID as the notification target:
   ```powershell
   $env:CAIOS_SLACK_USER_ID = "U0XXXXXXX"
   ```
   Find your user ID in Slack: profile → "Copy member ID".
3. Or set it from the dashboard's Notifications section once it's running (step 7).

Without this, notifications are still recorded in `vault/automation/notifications/` — you just won't get a phone ping.

## 6. Run the tests

```powershell
npm test               # unit tests, every module
npm run integration     # real MCP handshakes
npm run qa              # structured bug hunt — reports findings, doesn't hide them
```

`npm run integration` will report some checks as **skipped** rather than passed if you haven't configured optional tokens (Instagram/LinkedIn Graph API, search provider keys). That's expected — a skip just means "this specific integration wasn't exercised," not "broken." The script prints every skip explicitly at the end so it can't hide behind a green summary.

## 7. Run the dashboard

```powershell
npm run dashboard:control
```

Open `http://localhost:4590`. From here you can see MCP server status, the token budget, connectors, scheduled tasks, notifications, and (if you enable the multi-agent Brain) worker status — all in one place, in light or dark theme, Arabic or English.

## 8. Optional: multi-agent "Brain"

If you use other AI coding tools (Cursor, Codex, or anything else), CAIOS can delegate work to them with explicit path ownership and a QA gate, instead of you copy-pasting context between tools by hand. This is entirely optional — the system works standalone with just Claude.

```powershell
npm run mode         # can I actually reach my other tools right now?
npm run team:doctor  # health check on registered workers
```

Read `brain/identity/claude.md` for how the delegation model works, and `brain/README.md` for the full picture.

## Troubleshooting

| Problem | Likely cause | Fix |
|---|---|---|
| Tools don't show up in Claude | Claude Desktop wasn't fully restarted | Quit from the system tray, not just the window, then reopen |
| `VAULT_PATH not found` | Wrong path in config | Confirm the vault path in your config actually exists |
| `Cannot find module '@modelcontextprotocol/sdk'` | `npm install` wasn't run, or ran in the wrong directory | Re-run `npm install` from the repo root |
| `node` not recognized | Node isn't on PATH | Install Node.js LTS from nodejs.org |
| A server crashes immediately | Malformed JSON in the config | Check for a trailing comma or unclosed brace |
| `npm test` fails with `@caios/shared` not found | The workspace symlink wasn't created | Delete `node_modules` (all nested copies, not just root) and re-run `npm install` |

Logs, if something fails silently:

```
%APPDATA%\Claude\logs\mcp-server-<name>.log
```

---

Questions or stuck somewhere this guide doesn't cover? Open an issue — see [`CONTRIBUTING.md`](CONTRIBUTING.md).
