# Security Policy

Nimbus drives your computer on your behalf, so security reports matter.

## Reporting a vulnerability

Please do **not** open a public issue. Use GitHub's private reporting:
<https://github.com/SmtTheSE/Nimbus/security/advisories/new>

Include what you found, how to reproduce it, and the impact. You should get a first reply within a few days.

## Scope

In scope: the device-permission engine (`mcp-server/permissions.mjs`), the OS Control MCP server, safe deletes (`mcp-server/safe-delete.mjs`), the Antigravity approval hook, the local HTTP gateway (token, Host/Origin checks), memory writes (`mcp-server/memory-file.mjs`), hand-offs between bots, and the update check and download (`backend/updates.ts`: downloads are opened only after their SHA-256 matches the release's `SHA256SUMS.txt`).

Known limits: command-line matching decides when to ask; it is not a sandbox. See the README's permissions section. Release builds are not yet notarized or code-signed until signing certificates are added, so the checksum is what ties a download to its release.

## Supported versions

Only the latest release receives fixes.
