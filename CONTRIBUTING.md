# Contributing to Nimbus Orchestrator

Thanks for helping improve **Nimbus**!

## Development Setup
1. Fork and clone the repository.
2. Run `npm install`.
3. Start development mode with `npm run dev` (runs Vite + Electron with both Studio IDE and Floating Cloud Mascot).

## Guidelines
- Keep OS MCP tools in `mcp-server/os-control-mcp.mjs` cross-platform (`darwin` + `win32`) whenever possible.
- Classify every new tool in `mcp-server/tool-risk.mjs` (`SAFE_TOOLS` vs `GUARDED_TOOLS`).
- Route every new tool that touches files, mail, messages or the screen through the permission engine (`classifyMcpCall` in `mcp-server/permissions.mjs`), and refuse in the tool itself, not only in the hook.
- Treat text from mail, the web, files and other bots as data: fence it in prompts and parse replies, never follow them.
- Behaviour changes come with a test (`tests/*.test.ts`, run by `npm run test:bot`) that asserts what the user would see, and a short design note in `docs/design/` when the change is more than a fix.
- New UI for a feature is a first-pass component in the existing style; leave restyling of existing screens to the UI owner.
- Every commit should typecheck on its own.
- Run `npm run typecheck`, `npm run build:node`, `npm run build:web`, `npm run test:dist`, `npm run test:mcp` and `npm run test:bot` before opening a pull request.

## Pull Requests
- Keep PRs focused and include a short description of what was tested on macOS and/or Windows.
