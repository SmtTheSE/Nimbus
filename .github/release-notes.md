## What's new

- **Seamless bot-to-bot hand-offs in single-stream chats.** Existing bots automatically learn about newly added or renamed teammates mid-conversation, helper bots display incoming hand-off work and live tool steps directly inside their chat, and approving MCP tools or replying to questions on a hand-off preserves full task context.
- **Cleaner floating mascot bar, sidebar, and MCP controls.** Long bot names no longer wrap the floating spotlight bar, the full width of sidebar bot rows and MCP cards is clickable, `Skills` aligns flush right in the Inspector, and MCP detail popups show full descriptions with all control actions.
- **One continuous chat per bot.** Each bot now keeps a single ongoing chat instead of scattering separate threads, with automatic context compaction, topic-shift isolation, and a **New topic** button.
- **Tiered, self-updating memory.** Bots automatically learn durable preferences and project facts live, separate **Essential** (always-on, capped) from **Searchable** (on-demand BM25) memory, update changed facts, and recall past projects when you mention them.
- **Custom-named bots skip the naming prompt.** Creating a bot from scratch with your own name greets you directly without asking for a name again.
- **Nimbus always opens.** Your bots load right away, even on a new or slow PC, and the engine is checked in the background. No more "Nimbus could not open your bots".
- **Setup shows up on Windows.** The first time you open Nimbus, the setup panel appears by itself. You never need the Antigravity app: only its free engine and your Google account.
- **Updates reopen Nimbus.** After an update, Nimbus opens again by itself. If a bot is still working, Nimbus asks once; press again to update anyway, and the chat says what was stopped.
- **The Chief of Staff never gets stuck on "working".** A bot that stops answering is stopped after a while and says so, and answers from other bots always reach it.
- **Delete several chats or bots at once,** and confirm a chat delete right in the list.

## Download

| Platform | File |
| --- | --- |
| macOS, Apple Silicon (M1 and later) | `Nimbus-mac-arm64.dmg` |
| macOS, Intel | `Nimbus-mac-x64.dmg` |
| Windows 10 / 11 (64-bit) | `Nimbus-win-x64.exe` |

You need Antigravity installed and signed in with your Google account. Nimbus runs on that plan, so there is no API key, no extra bill and no terminal. The Antigravity window does not need to be open.

### First launch

These builds are not yet notarized by Apple or signed for Windows SmartScreen, so each system asks once:

- **macOS:** open the dmg and drag Nimbus to Applications. The first time, right-click Nimbus and choose **Open**, or open it, then go to System Settings > Privacy & Security and click **Open Anyway**.
- **Windows:** if SmartScreen appears, click **More info**, then **Run anyway**.

A six-step setup then connects Antigravity, asks for the permissions your bots need, and lets you pick your first bot. Checksums for every file are in `SHA256SUMS.txt`.

## Nimbus 1

Nimbus is a personal assistant that lives on your desktop as a small cloud. You hand it a job in plain words, it does the whole job on your computer and in your apps, and it comes back with the result.

- **Does real work.** Emails, calendar, Drive, Docs and Sheets, files and folders, apps, music, brightness and a health check of your whole computer. It asks before anything risky, like sending, deleting or paying.
- **Plain progress.** You see what it is doing in your words ("Uploading your Mac files to Drive"), not tool names, and the reply flows in smoothly.
- **Works while you are away.** Finished jobs show a count on the Dock and menu-bar icon, and an alert says what was done.
- **Routines.** Each routine is one row with an on/off switch: daily, weekly, when a folder changes, when an email arrives, when a web page changes, at a set time, or when a webhook fires. Each webhook routine has its own key, sent as an `Authorization: Bearer` header, which opens only that routine.
- **Reminders and alarms in words.** "Remind me at 5pm to call mom" or "tell me when this page drops below $500" are set up instantly, with no tokens used.
- **Bot teams.** Add a ready-made team (Business, Back office, Founder's office) in one click. A Chief of Staff hands each job to the right bot and brings back one list of what needs your OK.
- **Social bot and sign in once.** A Social bot in the library makes posts and short videos and posts them to your pages after you approve, with a report of every link. When a job reaches a login, a card lets you fill in a secure form or sign in yourself in your browser. The bot never sees the password, and no bot can look at your screen until you are done.
- **Connectors that sign in.** Google Slides, Gmail, Docs and other Antigravity connectors show whether they are signed in. If one is not, click **Sign in** in Connectors or on the card in the chat, and finish on Google's own page. Connecting one no longer needs a restart, and bots are told which connectors are ready so they do not ask you to sign in again.
- **Works in your browser.** Bots can open sites in your own Chrome and do the job there, signed in as you. Turn on remote debugging once at `chrome://inspect/#remote-debugging` and allow the connection when Chrome asks. This needs Node.js installed.
- **Talk to it.** Click the mic in the prompt box or the floating cloud, or press Ctrl+M, and your words appear in the box as you speak. Press Enter to keep them, Esc to undo. Speech is recognized on your computer; macOS asks once for Microphone and Speech Recognition.
- **Reports you can share.** Ask for research and get a hand-drawn report page with real sources, shareable with a private link.
- **On your phone too.** Chat from your phone's browser on the same Wi-Fi, or through Telegram.
- **Private by default.** Everything stays on your computer until you share it. Permissions for files, shell, mail, messages and computer control are each set to Always, Ask or Never.
- **Updates itself.** When a new version is out, an **Update** button appears at the bottom of the sidebar. Click it once: Nimbus downloads it with a progress bar and restarts into it. No installer to open and no dragging to Applications. On a Mac, Accessibility and Screen Recording stay granted from one release to the next.

Open source under the MIT license.
