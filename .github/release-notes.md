## What's new

- **Text Nimbus from your iPhone.** Turn on iMessage in Settings > Phone, scan the code, and message your bots like a person: they show as read, type, and reply in short texts. Works on any Mac signed in to iMessage, with your own Apple Account.
- **A mascot that acts out the work.** Next to the live line it writes letters, searches, chases bugs, ticks off tests, stacks a build and more. The paper plane flies only when an email was really sent, the rocket only after a push that worked. The floating cloud on your desktop does the same.
- **Watch bots hand work over.** Both bots appear with their own mascots: the request, what the helper is doing, and its answer. You see it in the chat and above the floating cloud.
- **One last look before an email leaves.** An unfinished email (missing attachment, "[Name]" left in, no subject) or the same one twice goes back to the bot first.
- **Learns and follows up.** Correct a bot and it saves the lesson and shows you what it learned. Once a day it can offer to finish work that was cut off.
- **Steps that tell the truth.** Results now always land on the right step, and a command moved to the background is no longer shown as finished too early.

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

Nimbus is a personal assistant that lives on your desktop as a small cloud. You hand it a job in plain words, it does the whole job on your computer and in your apps, and it comes back with the result.

- **Does real work.** Emails, calendar, Drive, Docs and Sheets, files and folders, apps, music, brightness and a health check of your whole computer. It asks before anything risky, like sending, deleting or paying.
- **Plain progress.** You see what it is doing in your words ("Uploading your Mac files to Drive"), not tool names, and the reply flows in smoothly.
- **Works while you are away.** Finished jobs show a count on the Dock and menu-bar icon, and an alert says what was done.
- **Routines.** Each routine is one row with an on/off switch: daily, weekly, when a folder changes, when an email arrives, when a web page changes, at a set time, or when a webhook fires. Each webhook routine has its own key, sent as an `Authorization: Bearer` header, which opens only that routine.
- **Reminders and alarms in words.** "Remind me at 5pm to call mom" or "tell me when this page drops below $500" are set up instantly, with no tokens used.
- **Bot teams.** Add a ready-made team (Business, Back office, Founder's office, Software and more) in one click. A Chief of Staff hands each job to the right bot and brings back one list of what needs your OK.
- **Social bot and sign in once.** A Social bot in the library makes posts and short videos and posts them to your pages after you approve, with a report of every link. When a job reaches a login, a card lets you fill in a secure form or sign in yourself in your browser. The bot never sees the password, and no bot can look at your screen until you are done.
- **Connectors that sign in.** Google Slides, Gmail, Docs and other Antigravity connectors show whether they are signed in. If one is not, click **Sign in** in Connectors or on the card in the chat, and finish on Google's own page. Connecting one no longer needs a restart, and bots are told which connectors are ready so they do not ask you to sign in again.
- **Works in your browser.** Bots can open sites in your own Chrome and do the job there, signed in as you. Turn on remote debugging once at `chrome://inspect/#remote-debugging` and allow the connection when Chrome asks. This needs Node.js installed.
- **Talk to it.** Click the mic in the prompt box or the floating cloud, or press Ctrl+M, and your words appear in the box as you speak. Press Enter to keep them, Esc to undo. Speech is recognized on your computer; macOS asks once for Microphone and Speech Recognition.
- **Reports you can share.** Ask for research and get a hand-drawn report page with real sources, shareable with a private link.
- **On your phone too.** Chat through iMessage (Mac), Telegram, or your phone's browser on the same Wi-Fi.
- **Private by default.** Everything stays on your computer until you share it. Permissions for files, shell, mail, messages and computer control are each set to Always, Ask or Never.
- **Updates itself.** When a new version is out, an **Update** button appears at the bottom of the sidebar. Click it once: Nimbus downloads it with a progress bar and restarts into it. No installer to open and no dragging to Applications. On a Mac, Accessibility and Screen Recording stay granted from one release to the next.

Open source under the MIT license.
