## Download

| Platform | File |
| --- | --- |
| macOS, Apple Silicon (M1 and later) | `Nimbus-mac-arm64.dmg` |
| macOS, Intel | `Nimbus-mac-x64.dmg` |
| Windows 10 / 11 (64-bit) | `Nimbus-win-x64.exe` |

You need the Antigravity app, signed in with your Google account. Nimbus uses that plan; it needs no API key and no terminal.

### First launch

These builds are not yet notarized by Apple or signed for Windows SmartScreen, so each system asks once:

- **macOS:** open the dmg and drag Nimbus to Applications. The first time, right-click Nimbus and choose **Open**, or open it, then go to System Settings > Privacy & Security and click **Open Anyway**.
- **Windows:** if SmartScreen appears, click **More info**, then **Run anyway**.

Checksums for every file are in `SHA256SUMS.txt`.

### What is in this release

New since v1.0.0:

- **Bots you can see.** A bot library (Inbox, Research, Meetings, Desktop, Docs, Files) with one Bots button to add and manage them, and a mascot you can customize per bot.
- **Computer use.** Bots can point, click and type in your apps. A bar shows when Nimbus is driving, a key lets you take over, and password managers and other sensitive apps are off limits.
- **Safer actions.** Deletes from bots go to the Trash. Sends wait for your OK, and Edit draft sends exactly your text.
- **Verified writes.** After each turn Nimbus reads sends, events and files back. Anything it could not confirm is flagged, never reported as done.
- **Schedules and triggers.** Routines run daily, on weekdays, on a chosen day, or when a folder or your mail changes. Initiative offers a daily "Want me to...?" list.
- **Bots that work together.** Hand-offs between bots, and a shared "about me" memory with safe concurrent writes.
- **New Studio.** Chat history sidebar, command palette, a new composer with attachments and dictation, toasts, light and dark themes, and a restyled inspector.
- **Floating mascot.** Drag it anywhere, drop files on it, and it stays on screen.
- **Updates and signing.** Updates come from GitHub Releases and are checked against SHA256SUMS.txt. The release workflow can sign and notarize builds.
- **Fixes.** No title tooltip over the mascot on Windows, and several Windows file-race fixes.
