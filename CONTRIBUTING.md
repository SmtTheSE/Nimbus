# Contributing to Nimbus Orchestrator

Thanks for helping improve **Nimbus**!

## Development Setup
1. Fork and clone the repository.
2. Run `npm install`.
3. Start development mode with `npm run dev` (runs Vite + Electron with both Studio IDE and Floating Cloud Mascot).

## Guidelines
- Keep OS MCP tools in `mcp-server/os-control-mcp.mjs` cross-platform (`darwin` + `win32`) whenever possible.
- Classify every new tool in `mcp-server/tool-risk.mjs` (`SAFE_TOOLS` vs `GUARDED_TOOLS`).
- Run `npm run typecheck`, `npm run build:web`, and `npm run test:mcp` before opening a pull request.

## Pull Requests
- Keep PRs focused and include a short description of what was tested on macOS and/or Windows.
