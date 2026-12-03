# Phase 5: channels, reach, distribution, and the open Phase 4 decisions

Roadmap rows:

- **Channels and reach.** Mail and Messages: read freely, send only with explicit opt-in; verified
  Google Workspace coverage through Antigravity; drop files on the floating bot; dictation in the
  composer. Done when each landing page example in "Real requests" runs end to end.
- **Distribution.** Apple notarization and Windows code signing, auto-update from GitHub Releases. Done
  when first launch needs no right-click or SmartScreen bypass and installed apps update themselves.

Two Phase 4 decisions were left open and are settled here first.

## Decision 1: shared memory without lost updates

Phase 4 accepted last-writer-wins for `about-me.md`. That was wrong for a file every bot and Studio
rewrite: a bot that read the file, then wrote it a moment after another bot, silently dropped the other
bot's line. The reason given ("a lock needs a tool we do not own") does not hold: the bots write files
through our own MCP server, and the approval hook sees every built-in write.

**Design.** One module, `mcp-server/memory-file.mjs`, used by the MCP server and the backend:

- `readMemoryFile(file)` returns `{ text, hash }` (sha256 of the text, 16 hex chars; a missing file is
  empty text).
- `writeMemoryFile(file, text, { expectedHash, limit })` is a compare-and-swap. Under an exclusive lock
  file (`<file>.lock`, created with `O_EXCL`, holding pid and time) it re-reads the file; if the hash is
  not `expectedHash` nothing is written and the current text and hash come back. Otherwise the text goes
  to a temp file that is renamed into place, so readers never see half a file. A lock whose writer is no
  longer running, or older than 10 s, is taken over; a live fresh lock is waited on (short random
  backoff) up to a timeout, then the write fails with "Memory is busy".
- `expectedHash` is required. There is no "force" path: Studio and the bots both pass the version they
  read.

**Who writes how.**

- Bots: new MCP tools `os_memory_read` (text and hash) and `os_memory_write` (path, complete new text,
  expected hash). On conflict the tool returns `currentText` and `currentHash`; the profile tells the bot
  to merge and write again. Both tools accept only `<dataDir>/about-me.md` and `<dataDir>/memory/<bot>.md`.
- Every other route to those files is refused with a pointer to the safe one: `os_fs_write`, Antigravity's
  own `write_to_file`/edit tools, and shell redirects classify as a new lock kind `memory` (reads stay
  ordinary). The refusal tells the bot what to do instead, unlike the other locks, which say "cannot be
  allowed". Files > Create/change on Never still covers `os_memory_write`.
- Studio: `getMemory` returns the hash; `setMemory(text, expectedHash)` returns `ok` or `conflict` with the
  newer text. The editor keeps the user's edit, shows the newer version, and the next Save replaces it
  knowingly.

**Proof.** A test runs six Node processes that each append twelve lines with read, CAS, retry; every line
of every writer lands, in order, and no lock or temp file is left. A stale-lock test covers a dead writer
and a live, fresh one.

## Decision 2: no auto-continue after a hand-off reply

When the receiving bot replies, the reply is posted into the asking thread. Should the asking bot then
run again on its own to continue the job? **No, and there is no setting for it.**

- The reply is already where the user looks: the asking thread shows it with a chip back to the other
  thread. Continuing is one message from the user away.
- The receiving bot's reply can carry untrusted content it read (mail, web pages, files). Feeding it
  straight into another bot's turn lets that content steer a second bot with no human between them. Hand-
  off prompts already fence the earlier thread as data; a human checkpoint at the end of each hop keeps it
  that way. This follows the usual guidance for agent systems: prefer the simplest composition and keep
  a human checkpoint where one agent's output would drive another's actions.
- It costs plan tokens for a turn the user may not want, and turns a depth-limited chain into a loop that
  needs its own budget.

The existing limits stay: hand-offs can be switched off, depth 1 to 5 (default 3), at most three per
reply, no cycles. Revisit only with a concrete job that needs unattended multi-hop work, and then as an
opt-in per routine with a token budget.

## Channels and reach

**Mail and Messages: read freely, send with explicit opt-in.** Defaults become `messages.read: always`
(it was `ask`); `mail.read` was already `always`; both sends stay `ask`. Changing a send to Always now needs
a confirmation shown by the main process (a native dialog), not by the page, so neither a page bug nor the
gateway can switch it silently. Existing policy files keep their saved modes. Reading is what the
"Real requests" examples need ("summarise my inbox", "what did Ann text me"); sending stays behind the
approval card, which shows the draft.

**Google Workspace coverage, verified.** Antigravity ships five Workspace CLIs (`gmail`, `gcalendar`,
`gdrive`, `gdocs`, `gsheets`) in `~/.gemini/antigravity/bin`. `backend/workspace-check.ts` checks each for
free, locally: the binary exists, `auth status` (local, no network), and that the commands the landing page
examples need are present in `readonly --help` / `mutate --help` (for example Gmail `search`, `read`,
`send`, `create-draft`; Calendar `today`, `events`, `create`). The result per service is `ready`,
`signed-out`, `missing-commands` or `not-installed`, each with the next step in words.

Signed-in state differs by where the CLI runs: inside Antigravity's terminal the CLIs use Antigravity's
Google sign-in; from a plain shell they may say "Not logged in". So there is a second, opt-in check, "Check
through Antigravity", which asks one fast-model turn to run the five `auth status` commands and reply with
JSON. The reply is parsed, never followed, and the card says it costs plan tokens.

**Drop files on the floating bot.** Files dropped on the mascot open its quick prompt with the files
attached, and the prompt carries their paths the same way Studio does. Electron 32 removed `File.path`;
both Studio and the mascot now get paths through `webUtils.getPathForFile` in the preload. (Studio's
drop was quietly sending names without paths since the Electron 35 upgrade.)

**Dictation in the composer.** A mic button next to Send. macOS: focus the composer and send
`startDictation:` to the first responder, the same action as Edit > Start Dictation: on-device OS
dictation, no audio leaves the machine through Nimbus, no tokens. Windows: there is no API to start
Voice Typing for another app's field, so the button focuses the composer and says "Press Windows + H".

## Distribution

**Signing.** `release.yml` signs and notarizes with `electron-builder.signed.yml` (both configs extend `electron-builder.base.yml`) when the secrets exist, and builds as before when they do not:
macOS needs `CSC_LINK`/`CSC_KEY_PASSWORD` (Developer ID Application certificate) and `APPLE_ID`,
`APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` for notarization; Windows needs `WIN_CSC_LINK`/
`WIN_CSC_KEY_PASSWORD`. Getting those certificates is the user's step.

**Updates.** `backend/updates.ts` checks the latest GitHub Release (public API, no token) at start and
daily, compares versions, and offers the update. Install downloads the installer for this platform and
architecture, verifies its SHA-256 against the release's `SHA256SUMS.txt` (written by the release job),
then opens it with the system (Windows: the normal installer wizard; macOS: the disk image to drag over the old app). Nothing installs silently: an installer we start without the user watching is a bigger step than a download, and in-place replacement of an app bundle that is not Developer ID signed would bypass Gatekeeper. No new dependency.

## Quality pass (whole bot)

Findings fixed at the root:

- Nimbus's own secrets were not locked: `nimbus-state.json` (API keys, MCP server settings) and
  `gateway-token` are now credentials (no read, no change).
- Live state a bot must not touch is now control (read only): `driving.json` (a bot could clear the
  take-over mark), `nimbus-runtime-mcp.json`, `runner.lock`.
- Memory writes: see Decision 1.
- Studio file drops lost their paths on Electron 35: see Drop files.

Out of scope: a real-time voice front end and the transcript-reviewing bot (roadmap "Later").
