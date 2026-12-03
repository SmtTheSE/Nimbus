# Security Policy

Nimbus drives your computer on your behalf, so security reports matter.

## Reporting a vulnerability

Please do **not** open a public issue. Use GitHub's private reporting:
<https://github.com/SmtTheSE/Nimbus/security/advisories/new>

Include what you found, how to reproduce it, and the impact. You should get a first reply within a few days.

## Scope

In scope: the device-permission engine (`mcp-server/permissions.mjs`), the OS Control MCP server, safe deletes (`mcp-server/safe-delete.mjs`), the Antigravity approval hook, and the local HTTP gateway (token, Host/Origin checks).

Known limits: command-line matching decides when to ask; it is not a sandbox. See the README's permissions section.

## Supported versions

Only the latest release receives fixes.
