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

New in 1.2.0, including the setup push that landed just before this one:

- **Setup wizard.** Six steps: welcome, connect Antigravity, permissions (or the Windows check), pick a bot, floating-cloud tour, all set. Closing the window no longer marks setup finished. The connection check follows the live Antigravity service, a wait that runs long shows troubleshooting, and the first prompt runs on the bot you picked. `npm run dev` sets its env on Windows too.
- **Talks like a person.** When you hand Nimbus a job it answers On it, Got it, Yes on it, or I'm in, then comes back with the result. No help-desk filler and no tool narration.
- **Install buttons follow the latest release.** The landing page download links stay on `releases/latest`, and the version label is read from that release each time the page loads.
