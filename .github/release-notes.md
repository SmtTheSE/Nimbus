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

- Persistent assistant on your Antigravity plan: mail, files, documents and apps, from chat or the floating mascot.
- Per-category device permissions (files, shell, mail, messages, computer use) as Always / Ask / Never, with an audit log and locked credential paths.
- Automatic Gemini model routing per conversation.
- Local gateway protected by a token, local Host and Origin checks, and JSON-only requests.
