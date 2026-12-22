## What's new

- **Account menu.** The foot of the sidebar now shows the email of the account your bots run on. Click it to see plan usage, switch between Antigravity and ChatGPT, change accounts, sign out, or open Settings.
- **Bot history.** Open **History** in the bot inspector to see everything the selected bot has done. **Activity** lists each job by day with its result and the files it made; **Library** groups those files by kind (pages, images, links, files) with live search and a jump-to-chat link. Both read from your saved chats, so earlier work is there already.
- **Smooth computer control.** A bot's pointer now glides through intermediate points instead of jumping straight to the target, so you can see where it is heading. Moving your own mouse or pressing ⌘⇧. while the pointer is mid-glide hands control back without stopping the job. Five move modes: glide (default), jump, human, arc and slow.
- **Reliability.** Fixed a rare "Nimbus could not open" error on startup when the background runner was already running.

## Download

| Platform | File |
| --- | --- |
| macOS, Apple Silicon (M1 and later) | `Nimbus-mac-arm64.dmg` |
| macOS, Intel | `Nimbus-mac-x64.dmg` |
| Windows 10 / 11 (64-bit) | `Nimbus-win-x64.exe` |

You need a Google account. Nimbus installs Antigravity's free engine for you and runs on your Antigravity plan, so there is no API key, no extra bill and no terminal. You do not need the Antigravity app.

### First launch

These builds are not yet notarized by Apple or signed for Windows SmartScreen, so each system asks once:

- **macOS:** open the dmg and drag Nimbus to Applications. Open it once, then go to System Settings > Privacy & Security, scroll down and click **Open Anyway**. On older macOS, right-click Nimbus and choose **Open** instead.
- **Windows:** if SmartScreen appears, click **More info**, then **Run anyway**.

A short welcome then connects Google's engine, names your first bot and adds the apps you use. Checksums for every file are in `SHA256SUMS.txt`.

## Nimbus 1
