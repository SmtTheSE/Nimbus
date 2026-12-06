# agy-fast, bundled with Nimbus

[agy-fast](https://github.com/INK-Q/agy-fast) v0.3.4 (MIT, see LICENSE), from the npm package
`agy-fast@0.3.4` (integrity `sha512-ErNYK1L4GDnK5pwOLezDmcrefMDw+DHpz3MR5+0DKPKWqwIacS2uwLoKfD+ifAg3ecLO7cxy1T7tCf2UO9gqRg==`).
The files here are byte for byte the package's `plugin.json`, `LICENSE`, `assets/logo.svg`, `rules/AGENTS.md`,
`dist/mcp-server.mjs` and `dist/session-start.mjs`.

Nimbus writes the plugin into Antigravity's plugins folder on start (backend/agy-fast.ts), with its
own `mcp_config.json` and `hooks.json`:

- Run by Nimbus's own runtime (Electron as Node), so it works without Node installed.
- Tools load lazily: on Antigravity CLI 1.5.25 eager loading left four of the five tools disabled.
- No auto-updater (`dist/updater.mjs` is left out): a new version comes with a Nimbus update.

To update: `npm pack agy-fast@<version>`, check the files, copy the six files above, and bump
`AGY_FAST_VERSION` in backend/agy-fast.ts.
