# Contributing to CAIOS

Thanks for wanting to make this better. There are three ways to contribute, and none of them require asking permission first.

## 1. Report a bug or request a change

Open an issue using one of the templates in `.github/ISSUE_TEMPLATE/`:

- **Bug report** — something doesn't work the way the docs say it should
- **Feature request** — something you wish CAIOS did
- **Question** — anything unclear in `SETUP.md` or `ARCHITECTURE.md`

Be as specific as you can: which MCP server, what command, what you expected versus what happened. "The dashboard is broken" is hard to act on; "`npm run dashboard:control` throws `EADDRINUSE` on port 4590 when X is already running" is easy to act on.

## 2. Fork it and run your own modified copy

CAIOS is designed to be personalized — `CLAUDE.md`, `memory/`, and `brain/identity/` are meant to be edited to match *your* workflow, not the original author's. Fork the repo, make it yours, and keep it. No need to open a PR unless you want to share the change back.

## 3. Submit a pull request

1. Fork the repo and create a branch: `git checkout -b fix/short-description`
2. Make your change. If you're touching a `bin/lib/*.js` module or an `mcp-servers/*` server, add or update tests in the matching `shared/test/` or `mcp-servers/*/test/` file — this project treats an untested change as an incomplete one.
3. Run the test suite before opening the PR:
   ```powershell
   npm test
   npm run integration
   npm run qa
   ```
4. Open the PR using the template in `.github/PULL_REQUEST_TEMPLATE.md`. Describe *what* changed and *why* — not just what the diff shows.
5. A maintainer will review, may ask for changes, and will merge once it's ready. Bug fixes are usually fast; larger architectural changes (new MCP server, changes to the notification/approval gating, changes to the Brain delegation model) take longer because they touch the parts of the system that other parts depend on being predictable.

## Ground rules for code changes

- **No silent failures.** This project has a documented history of chasing "green screen, zero real API calls" bugs (see `ARCHITECTURE.md`). If your change can fail, make the failure visible — log it, count it, surface it — don't swallow it.
- **The approval gate is not optional.** Anything that publishes content or sends a notification must go through the existing `pending → approved/rejected` file-based flow. Don't add a code path that bypasses it, even for convenience.
- **Match the existing test style.** Tests in this repo run in a temp directory (`os.tmpdir()`), assert both the happy path and the specific failure mode, and usually include a comment explaining *why* a given assertion exists, not just what it checks.
- **Comments can be bilingual.** Most of the existing codebase has Arabic comments explaining the reasoning behind non-obvious decisions — that's the maintainer's native working language, and it's fine to keep writing them that way in files you touch. English is equally welcome. Just don't remove the reasoning when you edit nearby code.

## Code of Conduct

This project follows the [Code of Conduct](CODE_OF_CONDUCT.md). Be respectful, assume good faith, and keep disagreements about the code, not the person.

## Questions before you start?

Open a "Question" issue. There's no such thing as a question too small to ask before spending an hour on a PR that goes a direction the maintainer wouldn't have wanted.
