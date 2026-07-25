# Security Policy

## Supported Versions

This project is a personal AI operating system, not a versioned library with a support matrix — the `main` branch is always the supported version.

## Reporting a Vulnerability

If you find a security issue — a path traversal, a command injection vector in `shared/winspawn.js`, a way to bypass the publishing approval gate, exposed credentials in a config template, or anything else that could let code run or data leak without the user's consent — please **do not open a public issue**.

Instead:

1. Open a private report via GitHub's ["Report a vulnerability"](../../security/advisories/new) feature on this repo, or
2. If that's unavailable, open an issue titled `[Security] please contact maintainer` with no details, and the maintainer will follow up for a private channel.

Please include:
- What you found and where (file/function)
- A minimal reproduction if possible
- What you think the impact is

## What counts as in-scope

- Path traversal or arbitrary file write in `shared/paths.js`, `bin/*`, or any MCP server
- Command injection via `shared/winspawn.js` or the multi-agent Brain delegation
- Any way to publish content or send a notification that bypasses the `pending → approved` gate documented in `CLAUDE.md` / `ARCHITECTURE.md`
- Secrets or tokens leaking into files tracked by git (check `.gitignore` first — some of this is already handled)

## What's out of scope

- Issues that require the attacker to already have full local access to the machine running CAIOS (this is a personal local-first tool, not a hosted service)
- Missing rate limiting on the local-only dashboard (`localhost:4590` is not intended to be internet-exposed)

Thanks for helping keep this safe for people who fork and run their own copy.
