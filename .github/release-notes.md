## What's new

- **Safer approvals.** The last version said every way of pushing code asks first. That was not true: some bots could push, publish or merge a pull request without asking when they used Nimbus's own command tool. Now a command gets the same check whichever tool runs it, so these ask first unless you turn on Autonomous mode.
- **You see the real command.** An approval shows the exact command, not the name of a tool, and "always" covers that kind of command only.
- **Fewer needless questions.** Software bots run tests, list branches and merge on their own branch without stopping to ask.
- **A new home for your bots.** Browse every bot by what it does, search, and open a page that says what it does, what it leaves to others, what happens on the first day and what to ask it.
- **Software teams.** Add a team led by a Tech Lead, with bots for frontend, backend, review, testing, security and releases. Each works on its own branch, whoever writes the code never checks it, and pushing, releasing or deploying waits for your yes unless you turn on Autonomous mode.
- **Better playbooks.** Every bot in the library now has written ways of doing its main jobs. Bots you already added get them too, unless you changed their instructions.
- **Teams that work together better.** Bots share what they learn, the lead checks the whole result before you see it, and a piece that gets stuck goes to another bot that fits.
- **Smoother.** Replies flow in without redrawing the window, and long chats open faster.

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
- **On your phone too.** Chat from your phone's browser on the same Wi-Fi, or through Telegram.
- **Private by default.** Everything stays on your computer until you share it. Permissions for files, shell, mail, messages and computer control are each set to Always, Ask or Never.
- **Updates itself.** When a new version is out, an **Update** button appears at the bottom of the sidebar. Click it once: Nimbus downloads it with a progress bar and restarts into it. No installer to open and no dragging to Applications. On a Mac, Accessibility and Screen Recording stay granted from one release to the next.

Open source under the MIT license.
