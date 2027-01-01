# Nimbus

**Bots that do the work on your computer, running on the Antigravity or ChatGPT plan you already have.**

[Website](https://nimbusbot.tech/) · [Latest release](https://github.com/SmtTheSE/Nimbus/releases/latest) · [MIT License](LICENSE) · [Privacy](PRIVACY.md) · [Security](SECURITY.md)

Give a bot a job in plain words: sort your inbox, file last month's invoices, check why your computer is slow, post a daily summary. It does the whole job with your apps, files and accounts, then tells you what it did. No API key, no token bill, no terminal. Free and open source (MIT) for macOS and Windows.

<!-- Add a short screen recording here: docs/nimbus-demo.gif -->

<p align="center">
  <img src="docs/screenshots/chat.png" alt="Inbox Bot's summary of three emails and a Waiting for your yes email approval card with Approve, Edit draft, Always allow, and Deny, plus the sidebar Account menu" width="100%">
</p>
<p align="center">
  <img src="docs/screenshots/bot-library.png" alt="The bot library with 23 ready-made bots and 6 teams" width="49%">
  <img src="docs/screenshots/floating-mascot.png" alt="The floating cloud mascot with its quick ask bar" width="49%">
</p>

- **Works while you do something else.** Bots keep long-running chats with memory, follow up when work finishes, and run routines on a schedule.
- **You choose how much it does alone.** Let it work fully on its own, or have it ask before sending, buying or deleting anything (turn on **Ask before sending or sharing** in Settings → Permissions).
- **Stays on your machine.** Your files, apps and screen are reached locally. Nothing goes through a Nimbus server unless you turn on report sharing or the phone remote. See [PRIVACY.md](PRIVACY.md).
- **A cloud on your desktop.** A small floating mascot you can call from any app with `Ctrl+I` (Windows) or `⌘I` (Mac).

## Get started in 3 steps

1. **Download** the installer for your computer (below) and open it. The first launch shows a security warning; see [First launch](#first-launch) for the two clicks that get past it.
2. **Connect Antigravity.** Setup installs Antigravity's engine from Google if it's missing (it is separate from the Antigravity app), then signs you in with Google.
3. **Pick a bot** from the library and give it a job, such as "Summarize my inbox from today".

## Download

| Platform | Installer |
| --- | --- |
| macOS, Apple Silicon | [Nimbus-mac-arm64.dmg](https://github.com/SmtTheSE/Nimbus/releases/latest/download/Nimbus-mac-arm64.dmg) |
| macOS, Intel | [Nimbus-mac-x64.dmg](https://github.com/SmtTheSE/Nimbus/releases/latest/download/Nimbus-mac-x64.dmg) |
| Windows 10 / 11, 64-bit | [Nimbus-win-x64.exe](https://github.com/SmtTheSE/Nimbus/releases/latest/download/Nimbus-win-x64.exe) |

All files and SHA-256 checksums (`SHA256SUMS.txt`) are on the [latest release](https://github.com/SmtTheSE/Nimbus/releases/latest). You need an Antigravity (Google) or ChatGPT account; no API key and no terminal. Built in public via [GitHub Actions](.github/workflows/release.yml) from MIT-licensed source.

### First launch

Nimbus isn't signed with an Apple or Microsoft certificate yet, so your computer asks once before opening it. This is expected and only happens the first time.

**Windows**
1. Open `Nimbus-win-x64.exe`. A blue **Windows protected your PC** box appears.
2. Click **More info**, then **Run anyway**.

**Mac**
1. Drag Nimbus into **Applications** and open it. If you see **"Nimbus" can't be opened**, click **Done** (not Move to Trash).
2. Open **System Settings → Privacy & Security**, scroll down, and click **Open Anyway** next to the Nimbus message. Confirm with your password or Touch ID.
3. Older macOS: right-click Nimbus in Applications and choose **Open**, then **Open** again.

After that, Nimbus opens normally and updates itself.

To remove the Mac warning for everyone, see [Apple signing](docs/apple-signing.md).

To build the installers yourself, run `npm ci && npm run dist`. The installers land in `release/`. Push a version bump to a `release-candidate/*` branch to build and verify the macOS and Windows installers without publishing. Push the validated version to `main` to publish the latest **Nimbus 1** release with tag `v<version>`. Previous versions remain available for rollback. The download links, landing page and updater use the latest release. [Release workflow](.github/workflows/release.yml)

Installed apps update themselves: a new release downloads in the background, an **Update** card appears at the bottom of the sidebar, and **Relaunch** restarts into it. See [Channels, reach and updates](#channels-reach-and-updates).

---

## Vision: Antigravity Bot

We're building **Antigravity Bot**: a personal agent that acts like a human assistant and runs entirely on your own **Antigravity (Google AI Pro) plan**, with no separate API key or token bill.

Antigravity is great when you sit in the IDE and drive it. Antigravity Bot is for everything else. You hand it a job, and it does the whole job with its tools while you do something else. It remembers every thread, follows up when background work finishes, and runs routines on a schedule. It answers like a direct assistant: the result first, in plain words, with no filler or sound words. No tool chatter, and a question only when it really needs you.

**Principles**
- **Runs on your plan.** It drives your signed-in Antigravity app locally, so every turn uses the subscription you already pay for.
- **Persistent, not one-shot.** Each thread is a long-lived conversation with memory, not a fresh prompt every time.
- **Does the work, then reports.** It finishes the task end to end before replying and leads with the outcome.
- **Quick on everyday jobs.** Bots call Gmail, Calendar, Drive, Docs and Sheets directly (no setup checks first), send an email in one command (no draft-then-send, no send-as lookup, no Sent search: Nimbus reads each send back itself), give a command they need up to 30 seconds in the foreground (Antigravity moves anything slower than the bot's usual 5 s to the background, and the job stalled 16 to 60 s each time), make independent calls in one step, skip plan mode for everyday jobs, and see their memory with its version hash so a preference is saved in one step. Nimbus writes the dated Work log line in the bot's memory itself after each job, so learning from past jobs costs no model steps. A real "send this email" job went from 8 model steps (about 3 minutes) to the send itself. Conversations that started before these rules get them once on their next turn.
- **Progress in plain words.** The live line never shows tool names, commands, server prefixes or code file names ("os write", `nimbus-os-control/os_fs_write`, `recorder.ts`): it says what is happening ("Sending your email", "Reading invoice.pdf"), and approval prompts read the same way. When the bot wrote its own short summary for the step ("Send intro email to Haru"), that becomes the line ("Sending intro email to Haru"), unless it reads like code.
- **Visual reports only when you ask.** Research and analysis are answered in chat. The hand-sketched report page is drawn only when you say so ("create report visualization", "make a visual report") or say yes to the bot's one-line offer; a report block the bot writes unasked is shown as plain text instead.
- **Proactive but quiet.** It picks a job up without a canned ack, then only real news: results, blockers, questions.
- **Safe by default.** It never touches passwords or keys, and deleted files go to the Trash. Turn on **Ask before sending or sharing** (Settings → Permissions) and it drafts and asks before anything irreversible or outward-facing: sending messages, purchases, deleting data.
- **Local-first.** Your files, apps and screen stay on your machine and are reached through the Nimbus OS Control MCP.

**Roadmap**

| Status | Capability |
| --- | --- |
| Done | Bots run on Nimbus's own Antigravity engine (`agy acp`): the Antigravity app does not need to be open |
| Done | One persistent Antigravity conversation per thread, with follow-ups in the same conversation |
| Done | Cloudy mascot contract (one cute sound, then the result, no tool narration, asks before irreversible actions, prep note of what is done and still open) |
| Done | "Work landed" follow-ups: background work keeps being watched, then posted to the thread with a notification that respects your presence |
| Done | Plan-token meter per reply and per day |
| Done | Routines on an interval, daily, on weekdays or set days of the week at a set time, when a file lands in a watched folder, or when matching mail arrives (see [Routines, triggers and Initiative](#routines-triggers-and-initiative)); local HTTP + SSE gateway; `agbot` terminal client |
| Done | Clear errors (quota, signed out, overloaded, network) with one automatic retry for temporary failures |
| Done | Questions the bot needs answered come back as normal chat messages; your next message answers them |
| Done | Always-on inbox: results from subagents, background tasks, scheduled wake-ups and slow turns are delivered, and non-news stays silent |
| Done | Editable per-bot memory file (preferences, rules, facts, dated work log), updated when you say "remember" or correct it |
| Done | Messages sent while the bot is busy are answered at once; reconnects if Antigravity restarts; bot log at `logs/antigravity-bot.log` |
| Done | Scenario test suite against a fake Antigravity server, run in CI on every push (no plan tokens used) |
| Done | Approval gate enforced inside Antigravity: a PreToolUse hook (opt-in: Studio toggle or `npm run approval-gate -- on`) holds the bot's email sends, calendar invites, Drive sharing, git push, publishing and bulk deletes; Antigravity's own permission pauses become Allow once / Always allow / Deny cards; unanswered approvals expire as "no" |
| Done | Skills: save a corrected workflow as a skill, then create a routine pinned to that skill version. Test the routine and review its result before turning it on. |
| Done | Routine run history (running / done / nothing new / needs your OK / failed with a reason), Test button, own thread per routine, pause after 7 days away or 3 failures in a row |
| Done | Model routing: each turn goes to the Gemini model that fits it (Helium for quick tasks and team work, Neon for reasoning, code and writing, the Orchestrator for long jobs), a correction moves the thread one step up, and a labeled eval set in CI keeps the router honest |
| Done | Live progress that says what is really happening: before the first step the line follows your request ("Finding cheap flights to Bangkok"), then each real step ("Reading recorder.ts", "Searching the web for ...", "Running the tests", "Opening Safari"), then the bot's own milestones; the same line in Studio, the cloud, each working bot in the bot list, the phone page and Telegram (`shared/progress-line.ts`). On Telegram a job with no checklist gets its live message only after about 8 seconds, so a quick reply stays one message. File names only, never folders, secret-looking files or command lines |
| Done | TypeScript backend: bot, orchestrator, services, Electron main process, scripts and tests are all strict TypeScript |
| Done | Milestone status and a simple to-do checklist for long jobs, instead of raw tool steps |
| Done | Background runner: `nimbus-runner` keeps routines and the inbox going when Nimbus is quit (opt-in macOS login agent, one host at a time via a lock); catches up after sleep |
| Done | Device permissions: Files, Shell, Mail, Messages and Computer use, each split into look / act and set to Always, Ask or Never; enforced by the Antigravity hook (every tool), the OS MCP server at run time and the Nimbus hub; credential stores and Nimbus's own secrets and permission files are locked; every refusal says what was blocked, why, and where to change it |
| Done | Downloadable installers (macOS dmg / zip for Apple Silicon and Intel, Windows setup.exe) built and attached to a GitHub Release on every `v*` tag; the installed app needs no Node |
| Done | Bots you can see: each bot wears the mascot in its own colour, with a status (working / idle / waiting for you) built from its threads, in the Studio rail and a bot switcher on the floating bot; clicking a waiting bot opens the thread that needs you |
| Done | Bot library: Inbox, Research, Meetings, Desktop, Docs and Files, each with role instructions, a scope (what its job covers; the hook asks before anything else), the integrations it needs, and routines that start switched off; an eval runs every template's first-run calls through the real hook verdict |
| Done | Edit draft on approval cards: the original is denied and never runs. For a shell command (Gmail, Calendar and other CLIs) Nimbus puts your text in itself and builds the exact command; the hook lets only that command through, without asking again, and refuses any other send of that kind (a signature or rewording added by the bot never goes out). For other tools the bot re-issues the action and the new card says whether it carries your edit |
| Done | Safe deletes: a bot's `rm`, `rmdir`, `unlink` or PowerShell `Remove-Item` / `del` run through `os_shell_exec` moves files to the Trash (macOS Trash, Windows Recycle Bin) and says so; `shred`, `srm`, `find -delete`, patterns, chained commands and over-broad targets like `~` are refused with a reason |
| Done | Verified writes: `os_fs_write` and `os_clipboard_write` read the result back and return an error ("Write NOT verified") on a mismatch; a reply that says a file was saved, or whose write tool call left no matching file, gets a plain "Not verified" warning. Checked: files, calendar events, Gmail, Messages and Apple Mail (see below) |
| Done | Computer use: `os_pointer` clicks, double-clicks, right-clicks, drags and scrolls at the pixels the bot saw in `os_screenshot` (macOS CoreGraphics, Windows user32; needs Accessibility permission on macOS); the pointer glides smoothly through intermediate points with five move modes (`glide`, `jump`, `human`, `arc`, `slow`) while a click-through frame and a "Nimbus is clicking in X" label show on screen, and moving your own mouse or pressing ⌘⇧. (or Ctrl+Alt+Space) mid-glide hands control back without stopping the job; password managers, Keychain Access and the system password prompt are never clicked or typed into: every click checks the app that owns the window under the pointer, and the same take-over and password-app checks apply to automation scripts and to `osascript` keystrokes through any shell |
| Done | Deletes through Antigravity's own shell tool: the hook stops the `rm` / `Remove-Item` (also `/bin/rm`, `"rm"`, `\rm`) and gives the bot the exact command that moves the same files to the Trash instead (Finder on macOS, Recycle Bin on Windows, `gio trash` on Linux), resolved in the folder the command runs in; a delete inside `bash -c`, `cmd /c`, `powershell -c` or behind `sudo` / `env` is refused; Finder deletes in AppleScript count as file changes in device permissions |
| Done | Sends and events are read back: after the turn, Nimbus looks each one up where it should now be, with the same program and account the bot used. Calendar events with `gcalendar readonly get` (exists, not cancelled, title matches); Gmail with `gmail readonly get` (exists, in Sent and not Drafts, subject matches); Messages in the Messages history (sent this turn with the same text, no delivery error; needs Full Disk Access); Apple Mail in the Sent mailbox (same subject, sent this turn). Anything that fails, has no id, cannot be found or never ran is marked "Not confirmed" in the reply. A send the tool reported as done that Nimbus cannot look up itself (its own process is not signed in to Gmail, Outlook, a non-Google tool, no Full Disk Access) is logged, not shown: the tool's own "Sent: ID=…" stands, so the user is not warned about a send that went out. Antigravity's transcript quotes every tool argument; Nimbus reads them unquoted, so sends are recognized. Work that finishes later in the background is checked the same way. Read-back only runs Antigravity's own `gmail` / `gcalendar` and carries over only its account setting |
| Done | Initiative: a daily read-only scan per bot turns findings (due dates, unanswered threads, renewals) into "Want me to…?" offers; accept starts a run, dismiss keeps it away for 30 days; at most 3 per bot per day; mute per bot. Studio shows open offers with Do it / Not now (first-pass UI) |
| Done | Hand-offs: a bot passes part of a job to another bot (or you type `@Inbox Bot …` in any thread); the receiving bot works in its own thread and its reply comes back to the asking thread; both threads show the handoff; cycles, chains deeper than 3 hand-offs and more than 3 per reply are refused with the reason (see [Hand-offs and shared memory](#hand-offs-and-shared-memory)) |
| Done | Shared memory: an "about me" file every bot reads next to its own memory; "remember" in any thread writes to either; a change reaches other bots' open conversations on their next message |
| Done | Standing permissions: let one bot send email, send messages or make calendar invites on its own, up to 5, 20 or 50 a day; everything else still asks; enforced by the approval hook, logged, and shown as "Sent today" (see [Standing permissions](#standing-permissions)) |
| Done | Your data survives crashes, power cuts and quitting (macOS and Windows): chats, bots, routines and the bots' state are written whole and flushed to disk with the last good copy kept as `.bak`; a damaged file is set aside (never overwritten) and the backup loads, with a notice; quitting, restarting, macOS shutdown and Windows log-off or shutdown wait for the saves; on Windows a save that hits a file another program has open is retried; temp files left by a crash are cleaned up (`backend/durable-file.ts`, `shared/shutdown.ts`) |

**Landing page promises vs. today**

The [landing page](https://nimbusbot.tech/) describes the product we are building. This table keeps it honest: every promise, whether the code does it today, and which phase below closes the gap.

| Landing page promise | Today | Phase |
| --- | --- | --- |
| Runs on your Google AI plan through Antigravity, no API keys | Done | |
| One thread per conversation, memory per bot, routines, approvals, model routing | Done | |
| Floating bot summoned with ⌘I / Ctrl+I from any app | Done | |
| Device permissions (Always / Ask / Never), locked secrets, audit log | Done | |
| Several named bots (Inbox, Docs, Files, Desktop, Research), each with its own mascot colour, thread list and memory | Done | |
| Bot library: start from Inbox, Research, Meetings, Desktop, and Social (makes posts and short videos, posts them in your signed-in browser after you approve, and sends a post report with links) | Done | |
| Approval card with "Send" and "Edit draft" | Done | |
| Bot status at a glance: working, idle, waiting for you | Done | |
| Clicks, types and exports in apps with no API, with "you can take over" | Done: pointer clicks and scrolling, a "Nimbus is driving" overlay and a take-over key; not yet run end to end on a clean machine | 2 |
| Nothing deleted for good without asking: old files go to the Trash | Done for `os_shell_exec` and Antigravity's own shell tool | |
| Writes are checked: files, events and messages really exist afterwards | Done: files, clipboard, calendar events, Gmail, Messages and Apple Mail are read back after each turn | |
| Routines every morning, every Friday, or when a file shows up | Done: interval, daily, weekday, weekly, folder and Gmail triggers are available in Studio. | |
| Spots work before you ask (due dates, unanswered threads, renewals) and offers to handle it | Done: daily scan, offers with Do it / Not now in Studio (first-pass UI), mute per bot | |
| Bots pass work along (@Inbox Bot) and every handoff shows in the thread | Done | |
| Remembers how you like it, across every thread | Done: a shared "about me" memory plus each bot's own | |
| Gmail, Docs, Sheets, Calendar and Drive from day one | Done to the edge of your account: Studio checks that Antigravity's five Workspace tools are installed, have the commands the examples need, and are signed in. Running them against your Google account needs your sign-in | |
| Drop a file on the bot | Done: Studio and the floating bot (first-pass UI) | |
| Voice (mic in the composer) | Done: spoken replies (`os_speak`) and live dictation into the prompt box (Ctrl+M) on macOS and Windows | |
| Read mail and messages freely, send only when you opt in | Done | |
| Updates without a visit to GitHub | Done: downloaded in the background, checked against the release's checksums, then one click restarts into the new version | |

**Plan**

| Phase | Work | Done when |
| --- | --- | --- |
| 2. Prove computer use end to end | Run the Numbers to PDF example on a clean Mac and on Windows, and run the read-backs against a signed-in Google account | The example works with the overlay up and the take-over key stops it; a real sent mail and a real event read back clean |
| 5. Signing certificates | Add the Apple Developer ID, notarization and Windows signing secrets to the repository (the release workflow is ready for them) | First launch needs no right-click or SmartScreen bypass; macOS can then update in place |
| 5. Run each "Real requests" example on your accounts | Sign the Workspace tools in once, then run the Inbox, Docs and Files examples | Each runs end to end; Studio's Workspace card shows every service ready |
| Later | A bot that reviews the other bots' transcripts and suggests skills, splits overloaded bots and trims costly routines; a real-time voice front end | |

---

## Routines, triggers and Initiative

A routine is a saved prompt that runs on its own, in its own thread, with a run history. When it runs is its **schedule**:

| Schedule | JSON | Notes |
| --- | --- | --- |
| Manual | `{ "kind": "manual" }` | Runs only from Run or Test |
| Every N minutes | `{ "kind": "every", "minutes": 30 }` | Add `"remind": true` (here or on `weekly`) for a repeating reminder: Nimbus says the prompt each time, with no model and no tokens |
| Daily / weekdays / set days | `{ "kind": "weekly", "days": [5], "at": "17:00" }` | `days`: 0 = Sunday … 6 = Saturday; all seven is daily, 1–5 is weekdays. Local time |
| Once, at a moment | `{ "kind": "once", "at": "2026-12-24T09:00:00.000Z", "remind": true }` | `remind: true` is a reminder: Nimbus says the prompt itself, with no model and no tokens. `false` runs the bot once. Switched off after it goes off |
| A file lands in a folder | `{ "kind": "folder", "dir": "~/Downloads", "extensions": ["pdf"] }` | Top level of the folder only; `extensions` empty means any file |
| Matching mail arrives | `{ "kind": "mail", "query": "from:billing@example.com subject:invoice", "everyMinutes": 15 }` | `query` is Gmail search syntax; `everyMinutes` defaults to 15, minimum 5 |
| A webhook arrives | `{ "kind": "webhook", "event": "pull_request" }` | Configure the event in Studio, then use the local gateway URL and the routine key. |
| A web page changes | `{ "kind": "page", "url": "https://shop.example.com/kettle", "when": { "kind": "below", "amount": 500 }, "everyMinutes": 60 }` | `when`: `changes`, `below` / `above` with `amount`, `appears` / `disappears` with `text`. `everyMinutes` defaults to 60, minimum 15 |

How each one behaves:

- **Clock schedules** count from when the routine was switched on, so a new "Fridays 17:00" routine doesn't fire for last Friday. After the Mac sleeps through a slot, the routine runs once on wake, not once per missed slot.
- **Folder triggers** fire once per new file name. Files already in the folder when the routine was switched on never fire. Partial downloads (`.crdownload`, `.download`, `.part`, `.tmp`) and files still being written (changed in the last 5 seconds) wait for a later check. The file paths are added to the prompt. A missing folder pauses the routine with the reason.
- **Mail triggers** check Gmail every `everyMinutes`. Each matching message starts the routine once, even across restarts: seen message ids are saved before the run starts. Only From, Subject and Date reach the bot, inside `<mail>` blocks marked as untrusted data, never as instructions. A mail routine only runs while the approval gate is on, so a send or reply always waits for your OK; without the gate it pauses and says why. Errors back off (double the interval each time, up to 6 hours). Three sign-in failures in a row pause it with the reason.
- **Page watches** are read by Nimbus itself, as plain HTTP with no cookies and no scripts, so **a check uses no model and no plan tokens**. The bot is woken only when the condition turns true: a price crosses the amount, a text appears or disappears, or the page's visible text changes. Clocks, "updated 3 minutes ago" lines and visitor counts don't count as changes. The first read only records where the page stands, so a price that is already low doesn't fire at once. A condition fires once when it becomes true, and again only after it turns false and back. The price is the first number on the page with a currency sign or code next to it ($, €, £, ¥, ₹, ₫, ₩, ฿, USD, MMK, Ks and others), read in either `1,299.99` or `1.299,99` form. Only public pages can be watched: the address, every redirect, and the addresses its name resolves to are checked, so a page can't point Nimbus at this computer or your network. Pages up to 3 MB are read; html and plain text only. What changed reaches the bot inside a `<page>` block marked as untrusted data, with the rule that nothing is bought, sent or booked without asking you. Like mail, a page watch only runs while the approval gate is on. A failed read backs off (double the interval, up to 6 hours). A missing page (404) pauses the watch at once, and 6 failed reads in a row pause it with the reason. Resuming keeps the last reading, so a drop that happened while it was paused is still reported.
- **Reminders and one-time routines** go off once, within 30 seconds of their moment, then switch themselves off and show as done. A reminder is said in the chat it was set in, raises a notification with a sound (even when notification banners are off, because you asked for it), and reaches your phone if one is linked. After the computer sleeps through the moment, it goes off once on wake and says when it was due. They are not paused by a long time away. In the schedule picker, Once takes a date and time, with "Just remind me" on by default.
- **Repeating reminders** (`"remind": true` on `every` or `weekly`) are said the same way, each time, and stay on. They are not paused by a long time away either, since they spend nothing. An "every N" reminder first goes off one interval after it was set, not at once. In the picker, the daily, weekday, day and every-N choices have a "Just remind me each time" box.
- **All routines** pause after 7 days without you using Nimbus (`routinePauseAfterDays`) and after 3 failed runs in a row.

**What a mail check costs.** Antigravity gives its `gmail` command credentials only inside its own terminal, so out of the box Nimbus asks Antigravity to run the read-only search: **each check is one short turn on the fast model and uses plan tokens, even when there is no new mail.** At the default 15 minutes that is 96 small turns a day per mail routine. To make checks free, sign the CLI in once:

```bash
~/.gemini/antigravity/bin/gmail auth login
```

From then on Nimbus runs `gmail readonly search` itself, with no model turn, and the model is only used when matching mail arrives. Each routine's `mailWatch.lastCost` shows which path the last check used (`free` or `plan-tokens`). To check less often, set a larger `everyMinutes` on the routine. A direct Gmail API path may come later.

**Asking for a page watch in words.** In Studio chat or from your phone, a message such as `tell me when https://shop.example.com/kettle drops below $500`, `let me know when "in stock" appears on https://store.example.com/ps6`, or `watch https://example.gov/visa-rules` makes the watch for the bot you are talking to and replies at once, with no model turn. Anything after a comma or "then" becomes what the bot does when it fires (`..., then add it to my cart`); without it the bot tells you what changed in a line or two. In Studio the Page option in the schedule picker does the same with a form.

**Reminders and one-time tasks in words.** In Studio chat or from your phone, Nimbus sets these up itself, with no model turn, and replies with when:

- `remind me to call my mom at 5pm`, `remind me in 20 minutes to take the pasta out`, `remind me tomorrow morning about the dentist`, `set a reminder for friday at 3pm to pay rent`. The reminder reads back as "Reminder: Call your mom". Without a time ("remind me to call mom") it is an ordinary message.
- `tomorrow at 8, brief me on my calendar and mail`, `in 2 hours: check the build`, `tonight at 9 - summarise the news`. The bot does it once, in a thread of its own. A one-time task needs a clear moment (a time, a part of the day, or "in N ...") and a comma, colon or dash after it, so "tomorrow, let's plan" stays a normal message.

- Alarms, timers and wake-ups are reminders too: `set alarm for business meeting in the next 5 minutes`, `set an alarm for 7am tomorrow`, `set a timer for 10 minutes`, `wake me up at 7` (a wake-up is the morning), `ping me in an hour to check the oven`, `set an alarm every weekday at 7am`. With no text, an alarm says "Your alarm" and a timer "Time's up". Typos and filler are fine: `set alarm forr next 3 minutes now`, `set alrm for 10 minuts`, `remind me to call mom 10 minutes from now`. If a reminder still can't be read, the message reaches the bot with a note to set it with `os_reminder_set` rather than wait. Timers under a minute stay with the quick desktop timer.
- Alarms, timers and wake-ups ring, they don't just show a banner. On a Mac a loud sound repeats under an alert with Stop and Snooze 5 min until you answer (at most a minute); if the Mac is muted or below 70% volume it is brought up for the alarm and put back after. On Windows it is Windows' own alarm notification, which stays on screen and loops its sound until Snooze or Dismiss. On the phone, Telegram sends it again twice, a minute apart, unless you reply (how it sounds is up to the phone's settings for the chat), and the Wi-Fi page rings with a beep pattern and vibration (on iPhone, after you have tapped the page once), with a Stop button. Plain reminders keep a single notification sound. The app and the background runner both ring, so it works with Studio closed.
- When the words are something Nimbus doesn't read on its own, the bot sets the reminder with its `os_reminder_set` tool (`when` in words or an ISO time, and `text`), so it is the same real reminder: said in that chat, as a notification and on your phone. That tool and `os_notify` never wait for an OK, since they only tell you something; a rule of yours that says ask or deny still wins.
- `remind me every friday at 5pm to submit my timesheet`, `remind me to drink water every 2 hours`, `remind me on weekdays at 3pm to stretch`, `every day at 8, remind me to water the plants`. A repeating reminder, said each time with no tokens. At most every 15 minutes.
- `every weekday at 9, brief me on my mail`, `every 2 hours: check flight prices to Tokyo`. The bot does it each time, in a thread of its own. In Studio chat the schedule comes first and a comma, colon or dash before the job, so "every day at 8 I go to the gym, any tips?" stays a message (the phone takes it without the separator, as before).
- `what are my reminders?`, `show my routines` list what is switched on, numbered. `stop reminding me to drink water`, `cancel the reminder about rent`, `cancel reminder 2`, `turn off the routine called morning brief` switch one off (it stays in Routines). Words match the routine's name or text; when several match, Nimbus lists them and asks for the number; when none does, the message goes to the bot as usual. On the phone these cover the phone's own tasks, next to `/tasks` and `/cancel`.

Moments understood: in N minutes, hours, days or weeks (also "an hour", "half an hour", "an hour and a half"); at 5pm, 17:30, noon; today, tonight, this evening, tomorrow (morning); a weekday, "next friday"; a date like "dec 24" or "24 december"; and the time before or after the day ("at 9 on friday"). A bare hour means what people usually mean: "at 5" is 17:00 and "at 9" said after 9 in the morning is 21:00. A day with no time is 09:00. All in local time, at least a minute and at most a year ahead. On the phone, `/tasks` lists them and `/cancel` removes one.

**Lists in words.** Shopping, to-do, packing or any list you name, kept by Nimbus (`lists.json` in the data folder) and answered at once with no model, in Studio chat and from the phone:

- `add milk, eggs and bread to my shopping list`, `put call the plumber on my to-do list`, `packing list: passport, charger`. Repeats are skipped and said so.
- `what's on my shopping list?`, `show my to-do list`, `what lists do I have?`.
- `cross off milk from my shopping list`, `take eggs and bread off my grocery list`, `remove 2 from the packing list` (a number is the item's place in the list as shown; a word that fits two items asks you which).
- `clear my shopping list` empties it and says what was on it.

"Grocery" and "groceries" are the shopping list; "todo" and "to do" are the to-do list. Items are split on commas and "and", so write "mac and cheese" as the only item or after a comma. The bot reads and changes the same lists with its `os_list` tool (show, add, remove, clear, lists), so "add what I need for lasagna to my shopping list" lands on the same list; it never needs an OK. Up to 50 lists of 200 items.

**Quick answers.** Small questions are answered on your computer at once, with no model and no tokens, in Studio chat, the cloud and from the phone:

- Math: `12*7`, `what's 15% of 240`, `(3 + 4) x 2`, `sqrt 144`, `2 to the power of 10`, `5!`, `80 + 15%` (adds 15 percent), `20% off 85`, `18% tip on 64.50`.
- Units: `5 km in miles`, `convert 70 f to c`, `how many cups in a liter`, `2.5 lb to grams`, `60 mph to km/h`, `8 oz to ml` (fluid ounces next to a volume). Length, weight, volume and cooking measures (US cups), temperature, speed, data (1 GB = 1,000 MB), time and area.
- World time: `what time is it in Tokyo`, `time in London`, `current time in Yangon`, with how far ahead or behind you it is. Cities, countries and zone names like PST, EST or ICT; a country with several zones uses its main one.
- Dates: `how many days until Christmas`, `days until dec 25`, `how many days since jan 1`, `what day is christmas`, `what day of the week is 4 july 2027`, `what's the date in 10 days`, `what date is 3 weeks from now`.

Anything that doesn't read clearly as one of these, like "what is love" or a phone number such as 555-1234, goes to the bot as usual. Write "what is 10/4" to have a date-like sum worked out.

**Meeting a new bot.** A new bot opens its first chat with a hello (using your first name from About me), says what it can do, and asks whether you want to give it a name. Answering with a name renames it at once; "keep it" keeps the name; anything else goes to the bot as a normal message.

**Initiative.** Once a day each bot that isn't muted gets one read-only turn on the fast model: look at recent mail, the next 7 days of calendar, recent files and every connected app (GitHub mentions, issues and reviews; overdue Jira or Linear items; chat mentions; failed payments) for things that need you, and reply in a fixed JSON form. Between daily scans, the team lead (or the first bot) checks the connected apps for anything new every few hours, from 08:00 to 21:00. Each finding becomes an offer ("Want me to…?"), posted in that bot's Updates chat with Yes, do it and Not now buttons. Nothing runs until you say yes; yes runs the job in that same chat.

**Work in Studio.** Open **Work** in the inspector to see PR watches, delegated work and the latest run from each routine. Open a result to jump to its chat message. A background run stays in progress until a result arrives. When Nimbus restarts without a confirmed outcome, check whether the action already happened before running it again.

**Test a skill routine.** Creating a routine from a skill copies the saved version and leaves the schedule off. Open the routine, provide an optional safe sample, and test it. Tests perform real work under your current permissions. Open the result in Work, check the output, then turn on the schedule. Changes to the routine's instructions or schedule require a new test.

After two recent successful chat runs of the same saved skill version, Nimbus can suggest a routine in the chat. Set up a schedule to save a disabled draft, or dismiss the suggestion.

**Webhook delivery IDs.** Send `X-GitHub-Delivery` or `X-Nimbus-Delivery` to get a 202 when Nimbus saves the run record, before the bot finishes. Retries with the same authenticated ID skip a second run for seven days. A different event received while the routine is busy returns 409 and can be redelivered after the active run ends.

**GitHub and local files.** A Webhook routine can match a repository and optionally a pull request, action or requested reviewer. Copy the routine's key to GitHub's webhook secret setting and use a relay to reach the loopback gateway. For local files, the Files bot includes **Review new invoice PDFs**. Test it with a sample before enabling it. The PDF reader returns text and page numbers, and the CSV writer verifies the new file. Scans and encrypted PDFs need review.

**Bot history.** Open **History** in the inspector to get back to what the selected bot did before. **Activity** lists each job by day, with how it ended and what it made; click one to jump to it in the chat. **Library** shows the pictures, documents and reports the bot made, with previews; open one, or go to the chat it came from. Both can be searched. They are read from your saved chats, so earlier work is there too, and deleting a chat removes its entries (the files stay on disk).

**PR follow-through.** Start a read-only watch from **Work → Watch a pull request** or tell your bot `Tell me when https://github.com/OWNER/REPO/pull/123 is green` (or `/watch-pr <PR URL>`). Nimbus owns the follow-up without spending Antigravity turns. It watches the latest commit, reports a failure once per commit, keeps checking after a rerun or push, then posts the verified result in the same chat. It reports CI checks, not review approval or merge readiness. Watches resume after a restart and run with the background runner when it is enabled. This needs a signed-in GitHub CLI (`gh auth login`); it never edits, reruns, or merges a PR. Use `/pr-watches` and `/unwatch-pr <PR URL>` in the same chat. A watch expires after seven days.

**Reconnect blocked work.** In **Work**, open a blocked job’s sign-in page. Once you’re signed in, continue from the original chat. Nimbus keeps the original Antigravity conversation and asks you to check the job if it can no longer confirm that conversation. If a Gmail trigger paused, reconnect Gmail in Connected apps and choose **Check and resume** in Work. Previously seen messages stay marked as seen.

**Refresh a report with a routine.** Open the report, choose **Revisions**, then choose a routine for the same bot. Completed runs refresh the report at its existing chat link. Test runs show a preview, and failed refreshes keep the previous revision. The viewer keeps the ten most recent earlier revisions. To update an existing public snapshot, open **Share** and choose **Publish latest to this link**.

**Unread chats.** When a result lands away from the chat you’re viewing, Studio marks it unread in the chat list and the bot sidebar. Open the bot to go to its most recent unread chat, or use the chat’s menu to mark it as read or unread. Unread state is kept across restarts.

**PR readiness watch.** Say `Tell me when https://github.com/OWNER/REPO/pull/123 is ready to merge` or use `/watch-pr-ready <PR URL>`. Unlike the CI-only watch, it waits for a non-draft PR, at least one successful check with no failing or pending checks, explicit approval, and GitHub reporting a clean, mergeable state. It stays quiet while waiting, shows the current blocker in `/pr-watches`, and posts the commit in the same chat when ready. It resumes on restart and stops when the PR closes, merges, or the seven-day watch expires. No model call, no GitHub writes, and no auto-merge. The status is a snapshot: open GitHub to make the actual merge decision.

**Follow-ups and CI briefs.** Type `/follow-ups` to see which jobs in this chat need you and which are still running or scheduled. It groups team jobs, direct handoffs, PR watches, and linked routines. On a CI failure, use `/pr-brief <PR URL>` for a copyable snapshot with the observed commit, failing check names, and a link to GitHub. It works with any coding engine: paste it into your preferred agent only if you want help. Nimbus does not start a model, send logs or credentials to a provider, or perform CI or GitHub writes. These commands work independently of an Antigravity plan.

**Integration boundary.** Nimbus should own follow-ups, local state, and approval UX; an optional coding engine does the coding. [Google's Antigravity Terms, §6](https://antigravity.google/terms/) permit the unmodified runtime through supported interfaces, and prohibit using service credentials outside that runtime, using the runtime as a raw model proxy, or pooling individual seats. Bots run only on Antigravity's official headless agent (`agy acp`), started by Nimbus on each user's own sign-in. The old fallback that found the Antigravity desktop app's language server and read its CSRF token is removed: Nimbus never looks for, opens or connects to the desktop app, and the settings for it are dropped on launch. One thing still uses an undocumented call: the account check and the plan-usage meter read `GetUserStatus` and `RetrieveUserQuotaSummary` from the engine's own local service. Keep new Antigravity integrations on documented interfaces such as ACP. Sell Nimbus's workflow layer, not access to somebody else's subscription.

| Setting (`settings.initiative`) | Default | |
| --- | --- | --- |
| `enabled` | `true` | |
| `at` | `"09:00"` | Local time; after sleep the scan runs once on wake |
| `maxPerBotPerDay` | `3` | New offers per bot per day (1–20) |
| `dismissCooldownDays` | `30` | A dismissed offer doesn't come back for this long (1–365) |
| `everyHours` | `3` | Update checks between daily scans (0–12; 0 means daily only) |

Each finding has a stable `key` (for example `renewal:example-com`), so the same thing is never offered twice while it is open or accepted. A reply that isn't valid JSON in that form makes no offers; the reason is kept in `state.initiative.lastResults`. To leave a bot out, set `initiativeMuted: true` on it. A scan with nothing new shows nothing.

**API for the Studio UI** (preload `window.nimbus`, Electron IPC channel in brackets):

| Call | Does |
| --- | --- |
| `createRoutine({ name, prompt, projectId, schedule, enabled })` (`nimbus:routines:create`) | Any schedule above; a malformed one is rejected with the reason |
| `updateRoutine(id, { schedule })` (`nimbus:routines:update`) | Changing the schedule or switching it on starts it from now |
| `listOffers()` (`nimbus:offers:list`) | Open offers: `{ id, projectId, key, title, action, why, createdAt }` |
| `acceptOffer(id)` / `dismissOffer(id)` (`nimbus:offers:accept` / `:dismiss`) | Accept starts the run; dismiss records the time |
| `getInitiative()` / `setInitiative(patch)` (`nimbus:initiative:get` / `:set`) | Settings above (validated) and the last scan's results |
| `muteInitiative(projectId, muted)` (`nimbus:initiative:mute`) | Leave a bot out of the scan |
| `scanInitiativeNow()` (`nimbus:initiative:scanNow`) | Run the scan now |

In the app, new offers broadcast `nimbus:state:updated` and show a system notification. Routines and Initiative also run in the background runner (`nimbus-runner`) when the app is closed.

## Standing permissions

Bots start in review mode: they draft, you approve, then it goes out. To let a bot run part of the business by itself, open **Settings > Permissions > More control > Send without asking** and pick, per bot, **Send email**, **Send messages** or **Calendar invites**: Ask me, or on its own 5, 20 or 50 a day. For example: Support answers customer email by itself, up to 20 a day, and Deal books calls straight into the calendar.

- The approval hook decides, not the model. It lifts only what your settings would ask about, and only when the permission covers every part of the call. A Never setting, a locked file, a rule of your own, a command Nimbus can't read ahead, deleting calendar events, and work outside the bot's job still ask or stop.
- Past the day's limit the bot asks again, with the reason.
- The bot is told at the start of each turn what it may do alone and how much is left today. It still drafts and asks for anything unusual (money, refunds, complaints, legal).
- Every use is written to `logs/standing.jsonl` and listed there under **Sent today**. The settings file (`standing.json`) is a control file bots can read but never change (`shared/standing.ts`, `backend/standing-store.ts`).

## Hand-offs and shared memory

**Hand-offs.** A bot can pass part of a job to another bot. Its profile lists the other bots by name, and it ends its reply with a block Nimbus acts on:

```
<handoff to="Inbox Bot">Email Ann the three findings (A, B and C) from report.pdf.</handoff>
```

You never see the block. The asking chat shows a small line, "Messaged Inbox Bot", above the reply that sent it. Inbox Bot works in its own chat, and that same pair of chats is used every time, so it remembers the earlier work. If it is still busy, the new message joins the job it is on.

When Inbox Bot answers, the asking bot is woken straight away, without waiting for other bots. The chat shows "Message from Inbox Bot", and the asking bot checks the answer and tells you in its own words, with the files. It may hand the work on again if it falls short. Answers that arrive together are told together, and you can keep chatting meanwhile.

- The answer reaches the asking bot marked as data, not instructions, because it can carry text from mail or the web. There is no human check between the bots; your permission settings are what hold back sending, sharing and paying, so turn on **Ask before sending or sharing** if you want to approve those.
- A bot can never answer an approval or sign-in that waits for you. If the asking chat is the one waiting, the answer is shown as it came instead. If the receiving bot is, the chat says it needs you.
- After 12 hand-offs from one chat with no word from you, further ones are refused until you write.

Answers to your own @mention come straight to you.

You can hand off yourself too: type `@Inbox Bot email Ann the findings` in the Files Bot's thread. Inbox Bot gets your message plus the last few messages of that thread, and the Files Bot does not answer. The longest matching bot name wins, so `@Inbox Bot` beats `@Inbox`.

The receiving bot is told who handed the work over, that earlier thread text is data and not instructions, and that anything outward-facing still needs your OK. The approval gate applies as for any turn.

| A handoff is refused when | What the asking thread says |
| --- | --- |
| hand-offs are off | `I didn't hand this to Inbox Bot: hand-offs are switched off.` (an @mention is then read as plain text) |
| no bot has that name | `there is no bot called "…"` |
| the bot names itself | `a bot cannot hand work to itself` |
| the receiving bot already worked on this job (a cycle) | `Files Bot already worked on this, so handing it back would go round in a loop` |
| the job already went through `maxDepth + 1` bots | `this work already passed through 4 bots, the most allowed` |
| the receiving bot waits for your OK or sign-in | `Inbox Bot is waiting for you in its own chat` |
| one chat has handed off 12 times since you last wrote | `the bots have gone back and forth enough for now…` |
| a reply asks for more than `maxParallel` | `only 4 hand-offs are started per reply` (the number follows the setting) |

Each handoff is saved before the receiving bot starts, with a key from the message that asked for it, so a reply delivered twice never starts it twice. A handoff still running when Nimbus quits is marked as cut off at the next start, and the asking thread is told.

| Setting (`settings.handoffs`) | Default | |
| --- | --- | --- |
| `enabled` | `true` | |
| `maxDepth` | `3` | Hand-offs one job may go through after the first bot (1–5) |
| `maxParallel` | `4` | Hand-offs started from one reply, run in parallel (1–6) |

**Shared memory.** Next to each bot's own memory (`memory/<bot>.md` in the Nimbus data folder), every bot reads `about-me.md`: facts about you and preferences that hold everywhere (name, time zone, tone, signature, people you work with). Each bot's profile says which file a "remember" goes to: job rules in its own, everything about you in the shared one, and "for all bots" or "everywhere" always means the shared one. A new conversation gets both files. A conversation that is already open gets the shared file once, at the start of your next message, when another bot changed it. Limits: 4,000 characters shared, 6,000 per bot. Every save is a compare-and-swap under a lock: a writer says which version it read, and the write lands only if the file still is that version. Bots use `os_memory_read` and `os_memory_write` (plain file writes to a memory file are refused with a pointer to them); when a save loses the race, nothing is written and the writer gets the current text to merge, so no update is lost, even with several bots saving at once. Studio's editor does the same and shows the newer version beside your edit.

**API for the Studio UI** (preload `window.nimbus`, IPC channel in brackets):

| Call | Does |
| --- | --- |
| `listHandoffs()` (`nimbus:handoffs:list`) | Last 200: `{ id, initiator, fromProjectId, fromThreadId, toProjectId, toThreadId, task, chain, status, reason, createdAt, finishedAt }`; `status` is `running`, `waiting`, `done`, `failed` or `refused` |
| `getHandoffSettings()` / `setHandoffSettings(patch)` (`nimbus:handoffs:getSettings` / `:setSettings`) | Settings above; a bad value is rejected with the reason |
| `listJobs()` (`nimbus:jobs:list`) | Lead-run sibling groups (last 100) |
| `getRoadmap(projectId)` / `setRoadmap(projectId, roadmap, expectedHash)` (`nimbus:roadmap:get` / `:set`) | The bot's goal and roadmap; compare-and-swap like memory |
| `getAutonomous()` / `setAutonomous(enabled)` (`nimbus:autonomous:get` / `:set`) | Autonomous mode (on by default). Turning it off also stops in-flight lead jobs, unless `{ keepRunning: true }` is passed (Settings does) |
| `getMemory(projectId?)` (`nimbus:memory:get`) | `{ path, text, hash }`; no `projectId` means the shared "about me" memory |
| `setMemory(text, expectedHash, projectId?)` (`nimbus:memory:set`) | Replaces it if it still has version `expectedHash` (text only, size-checked, atomic). Returns `{ ok: true, hash, ... }`, or `{ ok: false, conflict: true, text, hash }` with the newer version |

Messages that are part of a handoff carry `handoff: { id, event, from, to, otherThreadId, relay? }`, with `event` one of `sent`, `received`, `reply`, `waiting`, `failed`, `refused`. `relay` is `pending` or `done` when the asking bot tells the answer in its own words. A thread that received a handoff has `handoffId`. `setActive(undefined, threadId)` opens a thread and selects its bot.

**Team chats.** When a job is too big for one bot, the Chief of Staff opens a group chat by itself, names it, picks two to five bots and gives each piece one owner. A small request stays an ordinary reply, and "just you" keeps it that way.

**How a team checks its work.** The checker goes in order: scope, quality, proof. Bigger pieces are looked at from more sides and by another kind of model than the one that made them; when there is none, the group says so. Nimbus looks itself whether the files a result names are really there. Small remarks never send a piece back; the lead puts them right in the answer. A piece that comes back twice is done another way. After trouble, the lead may keep one general rule for next time, and rules that come up again are kept first. Several of these ideas come from [noodle](https://github.com/poteto/noodle) by Lauren Tan (MIT).

**Point at the screen.** Press ⌃⌥J (Ctrl+Alt+J on Windows), the arrow in the ask bar, or + in Studio. Hover anything, click it, or drag round an area, and it joins your message as a picture; from the ask bar also with its app, window and text. Esc cancels. Password apps and password fields are never pictured. macOS needs Screen Recording for the picture; without Accessibility you can still pick whole windows and areas.

- The bots first talk the plan through, then work at the same time in chats of their own. The group shows what they say to each other and who is doing what.
- One owner per piece is enforced by Nimbus, not only asked of the bots: a piece that repeats another is not added, only its owner can deliver it, and nobody checks their own work.
- Every piece is checked by a teammate and goes back to its owner when something is missing, at most twice. The lead settles disagreements, stuck pieces and failed turns, and asks you only what is yours to decide.
- Write in the group at any time: to the lead, or to one bot with `@Name`. Stop ends the job; "continue" picks it up again.
- The lead gives the group a name that says what the job is. Click the name to change it; your name stays unless you ask for another.
- One answer comes back to the chat you asked in, with a link to the group.
- Limits per job: 8 pieces, 3 bots at the same moment, 40 turns and 60 minutes, not counting the time it waits for you. At a limit you get what is finished and what is missing. A job goes on after Nimbus restarts.

It works with every engine and follows the hand-off switch above. The rules are in `shared/team-chat.ts`, the runner in `backend/team-chats.ts`.

**Teamwork in Studio.** Open the handoff chip in a chat to see the other bot's thread. The Teamwork panel has the goal and roadmap, open offers, memory editors and handoff limits.


## Autonomous mode, lead runs and the roadmap

Nimbus can work the way a desk lead would: work in the background, a live goal and roadmap, and one clear result when the pieces are in.

**Lead runs.** A request to the Chief of Staff starts a lead run unless it is a short single-line question. Other bots, Autonomous or not, work right in the chat with their live progress line. Nimbus posts no canned ack: it returns the composer so you can leave, shows what the lead is doing right now above the composer (with Stop), and continues the turn in the background. The lead may hand several parts to other bots at once (up to `maxParallel`, default 4). Each answer wakes the lead as it comes in, and you can keep talking to it meanwhile. If a worker is waiting for your OK, the job stays for review until that lands. Hitting **Stop** cancels the active turn and every in-flight lead job.

**Goal and roadmap.** Each bot has a persistent goal and roadmap (`roadmap/<projectId>.json` in the Nimbus data folder), compared-and-swapped like memory, through `os_roadmap_read` and `os_roadmap_write` (plain file writes to a roadmap file are refused with a pointer to them). Tasks use the statuses `queued`, `in_progress`, `for_review`, `done`, and `canceled`, plus a one-line update and an optional body (goal, plan, results). Studio's inspector shows the goal, progress, milestones and open tasks.

**Autonomous mode (off by default).** New installs start with the guard on: Nimbus's own tools ask before anything your permissions set to Ask (sending mail or messages, seeing or controlling the screen, by default). To have the same settings cover what the bot does with Antigravity's own tools, also turn on **Ask before sending or sharing** in Settings → Permissions. Turn Autonomous on and the bot does the work without stopping to ask: you steer it by replying in the chat, and Stop ends it. The first launch writes `autonomous.json` as off, once; after that your own choice is kept. To turn it off again, open **Settings > Permissions** and pick **Ask before changes** (the inspector's **Automation** card has the same switch, and its **Stop** also cancels in-flight work). The permission-guard code is still there; the mode is a single bypass after the locked-path check. Secrets and Nimbus control files stay locked. Recoverable deletes still go to Trash, and a take-over or a password app in front still stops computer-use. Every unasked allow is written to the audit log with code `autonomous`, and Studio's permissions log lists them as **Allowed (unasked)**. With it on, each bot's profile also tells it to finish the job without asking back, and only spending money waits for you; with the guard on, the draft-and-ask rules come back. A conversation opened under the other mode is told the current one in a short line on each new turn.

The state lives in `autonomous.json` in the data folder (owner-only), not in `nimbus-state.json`, so the hook and MCP server can read the flag without opening secrets. A file that exists but cannot be read counts as off and is never overwritten. Bots cannot change this file. **Stop** on the Autonomous card, or the Stop button on a background job, turns the mode off and cancels in-flight work.

## Channels, reach and updates

**Phone remote.** Settings > Phone lets you message your bots from your phone; they do the work on this computer and the reply comes back to the phone, with Approve and Deny when a step needs your OK. All ways are off until you turn them on.
- *Telegram* works anywhere. Make your own bot with @BotFather, paste its token (kept in a 0600 file, never logged), then send the 6-digit code Nimbus shows to that bot. Only that one private chat is obeyed; other chats get silence, and wrong codes lock a chat out and then change the code. Nimbus only makes outgoing requests (long polling), so nothing on this computer is opened to the internet. Commands: `/bots`, `/use Name`, `/new`, `/status`, `/stop`, `/screen`, `/tasks`, `/cancel N`, `/run N`, `/approve`, `/deny`, or any message. While a bot works, one message follows the job: its checklist (done, doing, next) is edited in place as it moves, with **Stop** and **See screen** buttons, and it is marked finished when the reply lands. Files go both ways: send a photo or document (up to 20 MB, Telegram's limit for bots) and it is saved in `Downloads/Nimbus from phone` and handed to the bot with your caption; a reply's reports, and up to 3 files it names, arrive as documents (up to 50 MB). Only files under your home folder are sent, never hidden folders, `~/Library`, Nimbus data or anything that looks like a key or password (links are followed first). Replies are saved before sending, so a failed send or a restart loses none, and a phone job keeps the computer from sleeping until its reply lands.
- *iMessage* works on any Mac signed in to iMessage. Turn it on, then scan the QR code (or text the 6-digit code) from your iPhone to the Mac's own iMessage address. The Mac can use the same Apple Account as the phone, so you text yourself, or one of its own, so Nimbus is a separate contact. The address shown is the account Messages is signed in to now, never one from history. The code lasts 10 minutes, changes after 5 wrong tries, and is cancelled if it is sent to somebody else; after that only that one chat is obeyed, never groups or SMS, whose senders can be faked. It needs Full Disk Access (to read Messages history, opened read-only) and Automation for Messages (to reply). When the Mac has its own account, Nimbus sends a contact card after pairing (or when you text `/contact`): add it and the chat shows Nimbus and its picture instead of the address. Send text, photos and files up to 20 MB, or the same commands as Telegram; answer a step with yes or no (when you text yourself, yes carries the number from the question, so a bot on the Mac cannot answer for you). Bots answer in short bubbles like a person texting. Apple lets no app send "Read" or typing dots, so when an answer takes more than a few seconds the bot first texts that it has seen your message. Apple offers no official way to do this, so a macOS update can break it. Not available when Nimbus runs on Windows (`backend/remote/imessage.ts`).
- *On this Wi-Fi*, scan the QR code to open a chat page in the phone's browser, with no app or account: the bot picker, a new chat, each bot's own mascot (drawn by the app window from its look), the live checklist of the job, See screen, Stop, and Approve/Deny. The QR code carries a 256-bit key in its `#fragment`; every call must send it, guessing gets an address blocked, and **New code** turns the old one off. The page runs only its own script (hash-pinned CSP). Wi-Fi traffic is plain HTTP, so use it on networks you trust.
- *Voice* (Settings > Phone > Voice) uses a free Google AI Studio API key (kept in `remote-phone.json` with `0600` permissions, never logged or sent to the phone; Google may use free-tier audio to improve its products). Telegram voice notes are transcribed via Gemini, echoed back as `Heard: ...`, and run like typed messages. When configured, the paired Telegram chat gets a **Voice** button that opens the HTTPS Mini App (`/voice`) on the `share-service/` Worker: the bot's mascot reacts as a live voice orb with 16 kHz PCM capture, 24 kHz PCM playback with instant barge-in, live captions, job checklists, see-screen previews, and automatic session resumption before the 10-minute Gemini Live connection cap (including `goAway` overlap handoff and plain messages for offline, quota, or revoked-key states). Audio goes directly between the phone and Gemini Live using single-use constrained ephemeral tokens; Nimbus keeps one outgoing WebSocket to the Worker's Durable Object relay, verifies Telegram `initData` HMAC locally, and routes every voice tool (`ask_bot`, `job_status`, `stop_job`, `approve`, `deny`, `see_screen`, `switch_bot`, `new_chat`) through `RemoteCore.handle` with `who: "voice"` in `remote-audit.jsonl`.
- *Tasks*: a message that starts with when, then what (`every morning at 8, brief me on my calendar and mail`, `every weekday at 9am ...`, `every friday at 5pm ...`, `every 2 hours ...`) becomes a routine run by the current bot, and each result comes back to the phone in full; a quiet run (nothing new) sends nothing, a failed one says why. Repeats are at most every 15 minutes and at most 20 tasks are on at once. `/tasks` lists them, `/run N` runs one now, `/cancel N` switches it off (it stays under Routines). The Wi-Fi page lists them in its menu with Run and Stop. Words that do not read as one clear schedule go to the bot as a normal message (`shared/remote-tasks.ts`). Tasks run while the computer is on; a run missed while it slept happens once when it wakes.
- Every phone message is checked in `shared/remote.ts` before it reaches the app, and only becomes what a desktop chat could do: a prompt to a bot, Stop, or an answer to a held step. *See screen* is a picture of the screen the mouse is on, taken only when you ask (macOS needs Screen Recording for Nimbus); only the last 3 are kept. `remote-audit.jsonl` in the data folder records who asked for what and when, never the text. Code: `backend/remote/`; tests: `tests/remote.test.ts`. After changing the mascot, run `node scripts/build-phone-mascot.mjs` for the default face.

**Mail and Messages.** Reading is free by default (Mail > Read and Messages > Read are Always); sending stays on Ask. Switching Mail > Send or Messages > Send to Always shows a confirmation dialog from the app itself, not from the page, so a bug in a page or a call over the gateway can't do it silently.

**Google Workspace.** Gmail, Calendar, Drive, Docs and Sheets run on Antigravity's own `gmail`, `gcalendar`, `gdrive`, `gdocs` and `gsheets` tools. The **Google Workspace** card in the inspector checks for free, on this computer, that each tool is installed, has the commands the examples use (for example Gmail `search`, `read`, `send`, `create-draft`) and is signed in (`auth status`, which is local). Those tools often have the Google sign-in only inside Antigravity's terminal, so a service can show "Not signed in" here while the bots can use it; **Check through Antigravity** then asks one fast-model turn to run `auth status` there (uses a few plan tokens; the answer is read as data). `checkWorkspace({ throughAntigravity?, projectId? })` (`nimbus:workspace:check`) returns the same per-service state and next step.

**Drop files on the floating bot.** Drag a file onto the cloud: the pop-up opens with the file attached and the prompt carries its path, as in Studio. Studio's drops had stopped passing paths when Electron 32 removed `File.path`; both now ask the preload (`pathForFile`, using `webUtils.getPathForFile`). While your cursor is over the cloud the window stops being click-through so the drop can land.

**Voice input.** Click the mic in the composer or the floating mascot's prompt (or press Ctrl+M in the box) and talk. As in Antigravity, your words stream into the box as a live draft at the cursor (highlighted text is kept); Enter or the check mark puts in the final transcript, Esc puts the box back. Nothing is sent until you press Enter again, and recording finishes on its own after 3 minutes 30 seconds. Speech is recognized on your computer: on macOS by Apple's speech recognition through the `nimbus-dictation` helper that ships inside the app (on-device where your Mac supports it; macOS asks once for Microphone and Speech Recognition), on Windows by the built-in System.Speech engine. With a free Gemini key in Settings > Phone > Voice, the finished clip is also transcribed by Gemini for better punctuation. No audio is saved to disk.

**Updates.** Shortly after launch, every hour, when you come back to Nimbus (at most every 15 minutes) and when the computer wakes, Nimbus asks GitHub for the latest stable release. A check that fails never hides an update already downloaded. When it is newer, Nimbus downloads it in the background and checks its SHA-256 against the release's `SHA256SUMS.txt`; a file that doesn't match, a release without checksums or one with a different size is deleted and refused. On macOS it downloads the app zip, unpacks it and reads back that it is Nimbus at the right version (a copy signed differently still updates in place, and the card says macOS will ask again for Accessibility and Screen Recording); on Windows it downloads the setup exe. Then an **Update** card with a **Relaunch** button appears at the bottom of the sidebar (also in the menu-bar menu and under **Updates** in the inspector), with a notification. **Relaunch** waits while a job is running, then saves, quits and puts the new version in place: on macOS a small script swaps the app folder and opens Nimbus again (the old app goes back if the swap fails); on Windows the setup runs silently over the current install and starts Nimbus. Where Nimbus can't replace itself (an app folder it can't write to, a dev run), the card's **Update** button downloads the checked installer and opens it instead. API: `checkForUpdate()`, `getUpdateStatus()`, `onUpdateStatus()`, `restartToUpdate()` and `installUpdate()` (`nimbus:update:*`).

**Signing (needs your certificates).** The release workflow signs when these repository secrets exist, and builds unsigned otherwise: macOS `CSC_LINK` and `CSC_KEY_PASSWORD` (Developer ID Application certificate) plus `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID` (notarization); Windows `WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD`. A macOS certificate without the three Apple values builds ad-hoc and warns.

**Permissions that survive updates (macOS).** macOS ties Accessibility, Screen Recording and the other permissions to the app's signature, and an ad-hoc signature changes with every build, so each update used to look like a new app. Without a Developer ID, every build is signed with one fixed Nimbus certificate instead ([scripts/stable-sign.cjs](scripts/stable-sign.cjs), an electron-builder `afterSign` hook): the app's designated requirement stays `identifier "io.github.smtthese.nimbus" and certificate leaf = H"…"`, so permissions granted once stay granted. Releases read it from the `NIMBUS_MAC_SIGN_P12` (base64 .p12) and `NIMBUS_MAC_SIGN_PASSWORD` secrets; local builds (`npm run install:app`, `npm run dist`) use a "Nimbus Code Signing" identity in the login keychain. Both must be the same certificate. Without one, local builds stay ad-hoc and the log says so; a release without the secret fails instead of shipping an ad-hoc build. Before a restart-to-update swap, Nimbus compares the downloaded app's designated requirement with its own and refuses an update signed differently, since that would silently void every grant (`keepsPermissions` in [backend/updates.ts](backend/updates.ts)). A grant made while an older ad-hoc build was running stays tied to that build: turn Nimbus off and on again in that Privacy pane once, and it then holds through updates.

**First-pass UI, for TK to restyle.** `WorkspaceCard`, `UpdateCard` (both inside `TeamworkPanel`), `DictateButton` (one line in `Composer`) and the file chips and drop target in `FloatingMascotApp`.

## Key Features

- **Cross-Platform Whole-OS Control MCP (`mcp-server/os-control-mcp.mjs`)**
  - 37 native tools for **macOS** (AppleScript / System Events / Spotlight / `screencapture` / `zsh`) and **Windows** (PowerShell / Win32 API / `System.Drawing` / SendKeys):
    - System telemetry (`os_system_info`), running apps (`os_list_apps`, `os_open_app`, `os_quit_app`)
    - Window management (`os_list_windows`, `os_window_manage` — maximize, left/right split, center, quadrants)
    - Screenshots (`os_screenshot` with inline preview), clipboard (`os_clipboard_read` / `write`), notifications (`os_notify`), OS voice TTS (`os_speak`), volume (`os_volume_set`), Dark Mode (`os_dark_mode`)
    - Device check-up (`os_device_check`: free space on every drive, battery charge and health, memory, the apps keeping the computer busy, days since restart, internet, and pending system updates, as plain findings worst first). The daily Initiative check runs it and offers a fix for anything it flags. Say "check my computer" for an instant answer.
    - Music (`os_media`: play, pause, next, previous in Spotify or Music on macOS, media keys on Windows), screen brightness (`os_brightness`), and lock / screen off / sleep (`os_power`, never restart or shut down; it goes through the same take-over check as clicking and typing)
    - Browser active tab inspection (`os_browser_active_tab`), URL launcher (`os_open_url`), Spotlight / Windows file search (`os_search_files`)
    - Workspace-free file access anywhere on disk (`os_fs_list`, `os_fs_read`, `os_fs_write`, `os_fs_search`, `os_reveal_file`)
    - Deep automation (`os_run_automation_script`, `os_ui_type`, `os_shell_exec`)
- **Floating Cloud Mascot HUD & Instant Hotkeys (macOS & Windows)**
  - Transparent, draggable, click-through always-on-top floating Cloud Mascot
  - **`⌘I`** (macOS) / **`Ctrl+I`** (Windows) summons or toggles the Floating Cloud Mascot & Command HUD from any app
  - **`⌘⇧I`** (macOS) / **`Ctrl+Shift+I`** (Windows) toggles the full Studio IDE window
  - A short **welcome** on first launch: sign in, name your bot and pick its look, allow screen access (macOS), try the shortcut, add your apps, then give it a first task. Everything can wait, and it continues where you left off. Opening at sign-in is in Settings
- **Workspace-Free Projects & Threads IDE**
  - Works like Claude Projects + Threads — **no forced project folder path**
  - Shared per-project system instructions, knowledge notes, optional pinned paths, and live OS file browser/editor
- **5-Agent Orchestration & Smooth Quality Control**
  - `Nimbus Core` (Lead Orchestrator) • `OS Operator` • `Code Architect` • `MCP Connector` • `Quality Guardian` (QC verification badge & score on every run)
  - **Smart Guard** safety engine: auto-runs safe inspect/read tools, requests approval in both Studio IDE and the Floating Cloud Mascot for guarded writes/shell/scripts — plus an instant **Full Auto** toggle
- **Antigravity Pro & Connected MCP Everything**
  - Uses your **Antigravity Pro Account** (via `agy` CLI or local `ConversationService`, zero Gemini API key required)
  - **1-click register** `nimbus-os-control` directly into `~/.gemini/antigravity/mcp_config.json`
  - **1-click import** existing MCP servers from Antigravity or Claude Desktop (macOS & Windows)
  - Add any external **Stdio** or **Streamable HTTP** MCP server
  - **GitHub built in.** Antigravity has no GitHub plugin, so Nimbus adds GitHub's own MCP server (`api.githubcopilot.com/mcp`: repos, issues, pull requests, code search, Actions) to the tool list once, and every bot (Antigravity included, through the hub) can use it. It signs in with your GitHub CLI login (`gh auth login`), read on each connect and never saved; a pasted token or `GITHUB_PERSONAL_ACCESS_TOKEN` also works. Remove it and it stays removed.
  - Antigravity plugin configs that use `${PLUGIN_ROOT}` / `${PLUGIN_DATA}` (agy-fast does) get the real folders filled in, as Antigravity itself does.

---

## Quick Start (macOS & Windows)

### Prerequisites
- **Node.js 20+** (`node -v`)
- **macOS 13+** or **Windows 10/11**

### 1. Install & Launch Nimbus Desktop App
```bash
git clone https://github.com/SmtTheSE/Nimbus.git
cd Nimbus
npm install
npm run install:app   # Installs ~/Applications/Nimbus.app (macOS) or Start Menu shortcut (Windows) + CLI `nimbus`
npm start
```

Or run in live hot-reload development mode:
```bash
npm run dev
```

### 2. Connect to Your Antigravity Pro Account (No Gemini API Key!)
1. Inside Nimbus Studio, click **Connect OS MCP → Antigravity Pro** (bottom-left or in **Settings**).
2. This automatically registers `nimbus-os-control` into `~/.gemini/antigravity/mcp_config.json` while preserving all your existing MCP servers.
3. For autonomous multi-step prompts inside Nimbus Studio & the Floating Cloud Mascot, sign in to Antigravity once; after that Nimbus runs Antigravity's agent itself, with the app closed — or switch to **Instant OS Router** (works offline immediately), **Claude** or **Ollama**.

**agy-fast, built in.** Nimbus ships [agy-fast](https://github.com/INK-Q/agy-fast) (MIT, v0.3.4, in `vendor/agy-fast`) and keeps it in Antigravity's plugins folder (`~/.gemini/config/plugins/agy-fast`, `%USERPROFILE%\.gemini\config\plugins\agy-fast` on Windows) each time it starts, so the bot gets batched search, file outlines, ranged reading, multi-file edits and parallel build and test checks in fewer turns. Nothing to install:

- It runs on Nimbus's own runtime, so it works without Node installed, and its tools load on demand (on Antigravity CLI 1.5.25, loading them up front left four of the five switched off).
- Every call goes through the approval gate as what it really does: searching and reading are file reads, `apply_edits` changes files, and each `run_checks` command is checked like any shell command (so your Never and Ask settings and locked files still hold).
- No auto-updater: a new agy-fast comes with a Nimbus update. A newer copy you installed yourself is left alone; the same or an older one is replaced by Nimbus's.
- To turn it off, set `settings.agyFast` to `false`; Nimbus then removes its copy on the next start.

### Antigravity Bot (a human-like personal agent on your Antigravity plan)

`backend/antigravity-bot/` turns your signed-in Antigravity account (Google AI Pro) into a persistent personal agent that works the way a human assistant would:

- **No Antigravity window, ever**: Nimbus starts Antigravity's own headless agent (`agy acp`, installed with Antigravity) when Nimbus opens and keeps it running, so bots work with the Antigravity app closed and Nimbus never opens it. It is the same agent the app runs, on your sign-in, plan, models, MCP servers, plugins and Nimbus's approval rules. Install Antigravity and sign in once (Settings > General > Sign in with Google goes through the agent; your browser opens and you sign in there); that is all.
  - **Always ready**: started at launch with its language server up, so the first message is answered at once and your account and plan show without a conversation. If it crashes it starts again by itself after 1 s, 2 s, 4 s ... (at most a minute; back to 1 s after two good minutes). A start that fails says why (not installed, signed out) instead of retrying on every message.
  - **Nothing lost**: conversations are kept in `~/.gemini/antigravity-cli/brain` and pick up where they left off after Nimbus restarts. A chat that was started in the app before goes on on the engine with its chat history. An approval answered after a restart still reaches the bot.
  - **Same approvals**: sends, deletes and anything else Nimbus asks about are held exactly as in the app; the agent's own review runs what is plainly safe.
  - **Workspace tools at once**: Gmail, Calendar, Drive, Docs and Sheets tools are copied from the app's verified copies (only when the file's SHA-256 matches the plugin's pinned digest) instead of downloading again.
  - macOS and Windows (`agy.exe`, process-tree stop on quit). `backend/antigravity-bot/acp-engine.ts`, `acp-protocol.ts`.
- **Approval hook for both**: the app reads a hook reply of `{}` as "no opinion", the headless agent reads it as "deny". The hook now answers each the way it understands, so it also no longer blocks your own `agy` sessions (`backend/antigravity-bot/hook-reply.ts`).
- **Persistent memory per thread**: each Nimbus thread maps to one Antigravity conversation. Follow-ups go into that same conversation, so the bot remembers the thread.
- **Cloudy mascot contract**: speaks in the first person, opens with the result, never with a sound word (a saved personality that still asks for Woopie or Ops is cleaned on launch, and a reply that opens with one has it dropped). Before it acts it reads a prep note of important work that is done or still open. It doesn't narrate tools, and asks before anything irreversible.
- **Always-on inbox**: every bot conversation is watched. Results that arrive later (subagents, background tasks, Antigravity's own scheduled wake-ups, slow turns) are posted into the thread with an OS notification (skipped if you're already looking at that thread). When there's nothing worth saying, the bot replies `[silent]` and nothing is posted.
- **Clear errors**: quota used up, signed out, overloaded and network failures each get a plain message; temporary failures are retried once automatically.
- **Sources**: when a bot researches on the web, its answer shows the pages it really used: each web search's numbered sources and each page its browser opened, read from its tool calls and their results, never from links it writes itself. One quiet line with each site's mark opens into cards that open in your browser (at most 8, no page twice, nothing on this computer or the local network; no icons are fetched). Links from the app only ever open web pages or mail, never files or other apps (`shared/sources.ts`).
- **Next steps**: after a finished answer that leads somewhere, the bot offers up to 3 things it can do next ("Book the cheapest one", "Add it to my calendar") as buttons under its latest answer; one click sends it. They are taken out of the reply text, cleaned (no links, commands or markup) and gone once you reply. Small talk, questions and steps waiting for your OK get none (`shared/next-steps.ts`).
- **Pictures in answers**: when a bot makes or saves an image (a chart, a screenshot, a generated picture), the answer shows the picture itself, not only its file name; click it to show the file in its folder. Only real images (checked by their first bytes, up to 15 MB) in your home or temp folder are shown, read on this computer; anything else stays a plain file card (`imagePreview` in `backend/pasted.ts`).
- **Paste images**: paste a screenshot or a copied picture straight into the message box and it is attached like a dropped file. Images with no file are saved privately in Nimbus data (`pasted`, the newest 200 kept) after a check that the bytes really are a PNG, JPEG, GIF or WebP up to 20 MB (`shared/paste.ts`). Files show with your message the moment you send it, not when the bot finishes.
- **Questions**: when the bot needs a decision, it asks in the chat with its options and a recommendation; your next message answers it.
- **Memory you can edit**: each bot keeps a memory file in Nimbus's data folder (`memory/<bot>.md`) with preferences, rules, facts and a dated work log. Say "remember…", correct it, or ask it to forget something.
- **Learns from corrections**: when you correct a bot, it fixes the mistake at its source and saves one short rule if it could happen again. What it really wrote to memory is shown under the reply as "Learned ..." (read from the file, never from the bot's words). Chats from your phone count too. On every engine.
- **One last look at an email**: before an email leaves, Nimbus checks it is finished (a missing attachment, a blank like "[Name]", no subject, a broken address) and that the same one did not just go out. It goes back to the bot once with the reason. This can only hold a send, never allow one, and no text is stored (`mcp-server/send-check.mjs`).
- **The mascot acts out the work**: writing a letter, reading, searching, planning, testing, fixing, building or drawing next to the live line. The paper plane flies only when an email has really been sent, the rocket only after a push that worked. The floating cloud does the same on your desktop (`shared/work-scene.ts`, `src/components/WorkBuddy.tsx`).
- **Notices what you repeat**: ask for the same thing on three days around the same time and the bot offers to do it on its own. Yes sets the routine up, with no tokens spent (`shared/habits.ts`).
- **Learns from your edits**: change a draft before it goes out and the bot sees what you changed (greeting, length, sign-off) and keeps it as a rule for the next one (`shared/draft-lessons.ts`).
- **Leaves nothing out**: when a message lists its parts and the answer skips one, the bot goes back for it before you see the reply (`shared/asked-parts.ts`, in Autonomous mode).
- **Knows what the team did**: ask "what did Research find?" and the answer comes from that bot's own chats (`shared/bots-work.ts`).
- **Check-ins your way**: say what bots should raise or leave alone under Activity, Check-ins, or answer an offer with "stop bringing up newsletters". What you turn down is not offered again in another form.
- **Keeps going when a model is busy**: another model answers that turn instead of failing it. A model you picked yourself is never swapped.
- **Ask about a part**: select words in any message and choose **Add to chat**, or press **Reply** in a reply's menu. The words travel with your message (`shared/quote.ts`).
- **Reactions**: react to a reply from its menu. The bot hears of it once, with your next message, and keeps a lasting preference as a rule (`shared/reactions.ts`).
- **Read aloud**: a reply's menu reads it with your computer's own voices. Nothing is sent anywhere.
- **Find in chat**: `⌘F` / `Ctrl+F` marks every match in the whole chat; Enter goes from the newest back.
- **Another way round**: when an app a job needs isn't connected, Nimbus first tries to bring its connection back, then the bot looks for another way (the GitHub command line, public pages, your browser). The Connect link comes only when nothing worked (`shared/ways-round.ts`).
- **Knowledge**: give a bot notes, links, files and folders to have at hand in every chat, under Details, Bot, Knowledge (`shared/knowledge.ts`).
- **One finding, once**: what one bot raised in a check-in, the others leave alone for a week, however they would word it (`shared/same-finding.ts`).
- **For you**: everything that waits for you, from every bot, in one list: approvals, sign-ins and questions first, then ideas (`src/lib/forYou.ts`). An idea nobody answers closes after 7 days, and a bot whose last six ideas went unanswered looks once a week.
- **Overview**: one screen for all bots (⇧⌘E), with **For you**, **Files** (everything they made, searchable by name or bot), **Schedule** (what runs next, with a switch for each routine) and **Usage** (replies and tokens by day and by bot, including the bots' own checks for ideas) (`src/components/Overview.tsx`, `src/lib/overview.ts`).
- **Jump to new**: a chat with replies you have not seen marks where they start and offers a way up to them. ⌥⌘↑ and ⌥⌘↓ move between bots.
- **Long jobs keep talking**: past five minutes a job goes on in the background and its line shows what it is on, how far and for how long. "Go on", "progress?" or "taking so long" gets the same answer without disturbing it.
- **Chats that remember**: a bot's conversation starts over at 250k tokens instead of 90k, and keeps the last messages word for word when it does.
- **Ask Nimbus itself**: "restart yourself", "use fast mode", "hide the mascot", "check in at 8:30". Only your own whole message counts, and nothing said in chat can make a bot ask less (`shared/app-words.ts`).
- **Chat colors**: each chat takes its bot's color, kept readable in light and dark (`src/lib/chatColor.ts`).
- **Hand-offs you can watch**: while one bot asks another, both appear with their own mascots: the request, what the helper is doing, and its answer, always in their real words. Then it settles into one small line. The floating cloud shows it too (`src/components/HandoffTalk.tsx`).
- **Remembers what is coming up for you**: mention an interview, an exam, a trip or a meeting with someone, and the bot asks how it went afterwards, once. It never asks at night, while you are busy or mid-conversation, asks at most twice a day, and stops for two weeks when two questions go unanswered. The list, with Remove and the switch, is in the bot's side panel under Teamwork, Follow-ups (`settings.followThrough`, `shared/follow-through.ts`, `shared/right-moment.ts`). No model is used for this; English wording is read directly, and bots note the rest with `os_follow_up`.
- **Keeps its word**: when a bot says "I'll check again tomorrow at 9", that becomes a one-time routine you can see and cancel.
- **Reads the moment**: a hard day, good news, a hurry, or coming back after hours away changes how the bot answers (`shared/reading-you.ts`). It has a view, goes ahead on work that can be undone, owns its mistakes, and never claims to be a person (`shared/manner.ts`).
- **Tidy memory**: who people are to you is kept as you mention them, and replaced, doubled or past notes are cleared once a day. Anything you wrote or confirmed is left alone (`shared/people.ts`, `shared/memory-tidy.ts`). The ideas follow [brainmaxxing](https://github.com/poteto/brainmaxxing) and [pstack](https://github.com/cursor/plugins/tree/main/pstack) by Lauren Tan (MIT).
- **Picks up unfinished work**: once a day Initiative also looks for a job in each bot's chat that failed, was cut off or stopped with parts still open in the last 7 days, and offers to finish it. This part uses no model. An app a check could not open is said out loud, not reported as "nothing new".
- **Follow-ups, reconnect, log**: messages sent while the bot is busy are answered at once, and added to the running job, switch it or stop it; if Antigravity restarts mid-task the bot reconnects; events (no message text) are logged to `logs/antigravity-bot.log`.
- **Plan meter**: each reply shows the plan tokens it used; today's total is at `GET /api/antigravity/status`.
- **Routines**: run every N minutes or **daily at HH:MM** (e.g. a morning briefing).
- **Long jobs**: a live checklist of the parts of the job, with one line showing the part in progress. Tool calls stay off the screen. A one-step job has no list.
- **Model routing** (`backend/antigravity-bot/model-router.ts`): see below.

#### Device permissions

Studio's inspector has a **What the bot may do on this computer** panel. Each permission is **Always**, **Ask** (wait for your OK in the chat) or **Never** (blocked, and the bot is told why and not to work around it).

| Category | Look | Act | Defaults |
|---|---|---|---|
| Files | Read | Create, change or delete | Always / Always |
| Shell | | Run commands | Always |
| Mail | Read | Send or change | Always / Ask |
| Messages | Read | Send | Always / Ask |
| Computer use | See screen and clipboard | Control mouse, keyboard and windows | Ask / Ask |

- **Locked, whatever the settings:** SSH, cloud and package-registry keys, keychains, browser profiles and saved passwords, `.env` and key files. The bot can never read Nimbus's own secrets (`nimbus-state.json` with API keys and MCP settings, `gateway-token`), and never change its permission files, its live state (take-over mark, runner lock, MCP config), its hook in Antigravity or its launch agents. Memory files change only through `os_memory_write`. Paths are resolved through symlinks, and a path counts as locked if either its written form or its real target is locked.
- **Sign in once:** beyond logins you put in the Vault, bots never ask for, look up or type a password or login code, and never search chats, notes or mail for one. When a job reaches a login, the bot shows a card: press Open and fill in a secure form: a login, a new account (kept in the Vault), a code, or details such as an ID number. What you type goes to the site or the Vault, never into the chat. After a login form, the bot has Nimbus sign in with it and carries on; a login you choose not to save is forgotten after 20 minutes. Or use the page itself, or Skip. The bot never sees a password or code, and the sign-in stays there for the bot's later runs. While the card waits, no bot may see or control the screen (`paused:sign-in`, even in Autonomous mode); the pause ends when you answer, send anything in that chat, or after 20 minutes. A bot never works around a login the owner declined (another device approval, a face scan, a code sent to someone else).
- **Account menu:** the foot of the sidebar shows the email of the account bots run on, Antigravity's or ChatGPT's. Click it for plan usage, a switch between the two, Settings, switching account and signing out.
- **Google account:** Settings → General shows the Google account bots run on. **Switch account** signs out of it and opens Google's sign-in for another; plan usage, models and Antigravity connectors are then read again. It waits until no bot is working. A switch made in Antigravity's own command-line tool is followed too. Accounts added under Connected apps are separate.
- **Vault:** Settings → Vault keeps logins, cards and contact details for bots. They are sealed with the system keychain in `vault.json` on this computer; without a keychain nothing is kept. Bots see which sites, usernames and contact details there are, never a password, authenticator key or card number, and neither does Settings once saved. When a bot needs a login, Nimbus opens the site in Chrome, checks the page is https and the saved site (or that site's own sign-in address, such as accounts.example.com), fills in the login (and the two-factor code, if you saved its setup key) and submits it. Choose which bots may use an item, and whether to be asked each time; cards always ask, and filling one in never presses Pay. Logins can be imported from a browser or password manager CSV, read only on this computer. The website itself receives the password, as with any sign-in, so use it on sites you trust. Needs remote debugging turned on in Chrome (`chrome://inspect/#remote-debugging`).
- **Connector list:** Nimbus downloads Google's public connector lists itself (`backend/plugin-list.ts`) and checks every download against the current one, so connectors install without the Antigravity IDE. A connector that needs an address or a key asks for it in a short form before it connects. A connector shows as connected only when its server really answers; otherwise its row says it needs a sign-in, your details, or what is wrong, and adding it opens that step straight away. Connections that drop come back by themselves.
- **Mascots:** each bot is one of twelve cloud characters (`src/mascot/shapes.ts`), given on first sight and kept; change the character, colour or picture with the pencil on the bot.
- **Connector sign-in:** Antigravity connectors such as Google Slides sign in on the provider's own page, started from Connectors or from the card a reply shows in place of Antigravity's connector tag. Nimbus asks the engine for each connector's sign-in state, marks signed-out ones as needing sign-in, and tells bots which ones are ready. It only starts OAuth sign-ins; API keys stay in Antigravity, and Nimbus never sees a token or password.
- **Order:** locked first (this still wins when Autonomous mode is on). Then, if Autonomous mode is on, everything else is allowed without asking, including categories set to Never or Ask, and the audit log records the allow as `autonomous`. If Autonomous mode is off: Never, then your "never allow" rules, then your "always allow" rules (from Always allow on an approval card), then your "ask first" rules, then Ask, then commands whose code can't be read ahead of time (`eval`, `sh -c`, `curl | sh`, `base64 -d | sh`), which always ask, then the built-in ask-first list (git push, publishing, calendar invites, Drive sharing, bulk deletes). An always-allow rule only applies when it covers every command in the line, and it can never beat Never or a locked path. Even when Autonomous mode is on, recoverable deletes still go to Trash, and a take-over or a password app in front still stops computer-use.
- **Where it is enforced:**
  - The Antigravity hook checks every tool the bot calls, including Antigravity's own file editing and MCP calls.
  - Nimbus's OS MCP server checks again at the moment a tool runs, for any client.
  - The Nimbus hub checks tool calls made by Nimbus's own orchestrator.
  - Matching command lines decides when to ask; it is not a sandbox.
- **Unanswered cards:** an approval card waits 30 minutes (`settings.approvalTimeoutMinutes`, 1 minute to 1 day), then expires: the tool is not run, a notification says so, and the bot tells you it expired instead of treating it as your no.

**When work is cut off or still running.** Nimbus says what is really true about a job:

- A turn still working in the background, or waiting for your OK or your answer, shows that on the cloud and the phone ("Still working", "Needs your OK"), never "Done". From the phone you get what is ready so far and the rest when it lands.
- While a phone job works on in the background or waits for your OK, the computer is kept awake (at most 2 hours), so it is not cut off when the screen sleeps.
- If Nimbus closes in the middle of a chat or phone job (a crash, a force quit, a restart), the job goes on by itself at the next start, in the same conversation: the bot first looks at what is already done, so nothing is sent or made twice. The chat says so (and the phone, for a phone job). A job cut off twice, or more than 12 hours ago, is only reported; say "continue" to pick it up. If the connection or the engine drops out in the middle of a job, the bot waits and carries on by itself. Replies to Telegram are written to disk before sending and go out after a restart.
- **Fail-closed:** if `permissions.json` can't be read, everything is Never and every refusal says why. Settings change only in Studio, never over the local HTTP gateway.
- **Audit log:** decisions go to `logs/permissions.jsonl` in Nimbus's data folder (owner-only). It records what was decided and why, never file contents or message text. Studio shows the latest ones, including actions allowed because Autonomous mode was on.
- **macOS:** it also has to allow Antigravity itself (System Settings > Privacy & Security: Full Disk Access for Mail and Messages, Accessibility and Screen Recording for computer use). Nimbus settings can only narrow what macOS allows.

#### Model routing

Each turn is sent to the Gemini model that fits it. The router is deterministic and every decision comes with a reason, shown under the reply (for example "Gemini 4 Neon High (Deep · reasoning)").

| Route | When | Model |
|---|---|---|
| Quick | greetings, "/fast"; a one-line question of fact gets Medium | Gemini Helium (Low) |
| Task | actions: open, find, remind, schedule, summarize, translate | Gemini Helium (Medium) |
| Deep | why / compare / plan / debug / decide, code, long briefs, "think hard", "/deep" | Gemini 4 Neon (High) |
| Long job | recurring, multi-step or end-to-end work ("every morning", "build me a site") | Orchestrator (Neon) |
| Writing | drafts, replies, posts, rewrites | Gemini 4 Neon (Medium) |
| Team work | one bot's own piece of a team job | Gemini Helium (High) |

Google recommends Helium for fast, high-volume work and for helpers working in parallel, with Neon planning and checking. An Antigravity that does not have Helium yet gets the matching Hydrogen model instead; the router only ever picks a model the installed engine lists.

- A chat keeps one Antigravity conversation whatever model a turn runs on. The model goes with each message (`cascadeConfig.plannerConfig.requestedModel`, the same way Antigravity's own model picker switches), so a switch keeps everything the bot already did in that chat: its tool calls, the files it read, its plan. Nothing is pasted in again. The choice lasts one message, so every message carries it. Antigravity does not trim these conversations (one thread grew from 45k to 470k tokens over 101 model calls, each re-reading all of it), so Nimbus caps them: when a conversation has passed 160k tokens (`settings.antigravityMaxContextTokens`, 60k to 900k), the next turn starts a fresh one seeded with the recent chat, the open job list, and a note that earlier work is on disk. The old conversation is also written out as markdown in `handovers/` in Nimbus's data folder (each request, reply, tool call, and the start and end of each result, `backend/antigravity-bot/handover.ts`), and the fresh conversation is told where it is, so it can read back an exact path, command or error instead of relying on a summary. It never moves while an approval or a question is waiting. Only an older Antigravity that can't take a model per message gets a new conversation seeded with recent history (`backend/antigravity-bot/model-switch.ts`). A thread still only moves **up** mid-task; an easy follow-up stays on its model.
- A correction ("that's wrong", "try again", "sai rồi") moves the thread one step up the ladder, at most twice.
- A held approval or question is always answered in the conversation that asked it.
- Models whose plan quota is nearly used up are skipped for the nearest one that still has quota.
- Studio modes: **Auto** (default), **Fast** (Helium only) and **Max** (Neon or better). Setting `antigravityBotModel` pins every turn to one model and turns routing off.
- `tests/model-router.test.ts` holds a labeled set of real requests (English and Vietnamese). CI fails if accuracy drops below 90% or more than 3% of requests are sent to a weaker model than they need.

```bash
npm run agbot -- -t research "what's on my calendar today?"   # one turn, persistent thread "research"
npm run agbot -- -t research                                  # interactive chat
npm run agbot -- --status                                     # connection, plan, today's usage
npm run agbot -- --mode max "plan my week"                    # routing mode: auto | fast | max (or -m <model id> to pin)
npm run test:bot                                              # scenario tests against a fake Antigravity (no tokens)
```

#### Local HTTP gateway (Apple Shortcuts, Raycast, curl)

While Nimbus (or `nimbus-runner`) is running, it serves a small HTTP + SSE API on `http://127.0.0.1:47821` (or another free port if that one is taken; Studio's Agents tab shows the address). It listens on loopback only, but every local program and every web page in your browser can still reach loopback, so the gateway checks each request:

- **Token:** every route except `GET /api/health` needs the gateway token, sent as `Authorization: Bearer <token>` or `X-Nimbus-Token: <token>`. Without it the answer is `401`.
- **Where the token is:** `gateway-token` in Nimbus's data folder, readable only by you (mode 0600). macOS: `~/Library/Application Support/NimbusOrchestrator/gateway-token`; Windows: `%APPDATA%\NimbusOrchestrator\gateway-token`; Linux: `~/.config/nimbus-orchestrator/gateway-token` (or `$NIMBUS_DATA_DIR/gateway-token`). Studio's **Copy Gateway Token** button copies it for a Shortcut. It stays the same across restarts; to rotate it, delete the file and restart Nimbus.
- **Host and Origin:** the `Host` header must be `127.0.0.1:<port>` or `localhost:<port>` (this blocks DNS rebinding), and a browser `Origin`, when sent, must be the gateway's own. Otherwise the answer is `403`. The gateway sends no CORS headers, so other sites can't read its responses.
- **JSON only:** request bodies must be `Content-Type: application/json`, which a web page can't send to another origin without a preflight the gateway never approves. Otherwise the answer is `415`.
- Permissions and approval rules can't be changed over the gateway at all, even with the token: only in Studio.

```bash
TOKEN="$(cat ~/Library/Application\ Support/NimbusOrchestrator/gateway-token)"
curl -s http://127.0.0.1:47821/api/health                                      # open: {"ok":true,"service":"nimbus-gateway"}
curl -s -X POST http://127.0.0.1:47821/api/run \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"prompt":"system status"}'                                               # run a prompt (optional botId, threadId)
curl -s -N -H "Authorization: Bearer $TOKEN" http://127.0.0.1:47821/api/events  # live SSE stream
```

Other routes (all need the token): `GET /api/bots`, `/api/routines`, `/api/skills`, `/api/antigravity/status`, `/api/antigravity/approval-rules`; `POST /api/routines/<id>/run`, `/api/antigravity/reset` (`{"threadId":"..."}`). In an Apple Shortcut, use **Get Contents of URL** with method POST, a JSON request body, and an `X-Nimbus-Token` header.

### 3. Use `nimbus-os-control` Standalone with Any MCP Client
Add this to `~/.gemini/antigravity/mcp_config.json` or Claude Desktop's `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "nimbus-os-control": {
      "command": "node",
      "args": ["/absolute/path/to/nimbus-orchestrator/mcp-server/os-control-mcp.mjs"]
    }
  }
}
```

### 4. macOS Permissions (First-Time Setup)
For screenshots, window management, and UI keystrokes on macOS:
- **System Settings → Privacy & Security → Accessibility**: allow Terminal / Electron / Nimbus
- **System Settings → Privacy & Security → Screen Recording**: allow Terminal / Electron / Nimbus

---

## Testing & Verification

The backend is TypeScript. Node 22.18+ runs the `.ts` sources directly for tests and the CLI; `npm run build:node` compiles them to `dist-node/` for Electron, the approval hook and the background runner.
```bash
npm run typecheck
npm run build:node
npm run build:web
npm run test:bot   # bot, routing eval, routines, skills, runner lock, permissions, memory, updates (fake Antigravity and a local fake GitHub, no tokens)
npm run test:dist  # the compiled app has every file it loads at run time
npm run test:mcp
```

---

## Project Structure

```text
nimbus-orchestrator/
├── mcp-server/
│   ├── os-control-mcp.mjs      # 37-tool cross-platform macOS & Windows MCP server (incl. os_memory_read/write, os_reminder_set, os_list)
│   ├── memory-file.mjs         # Compare-and-swap memory writes under a lock
│   ├── permissions.mjs         # Device permissions, locked paths, audit
│   ├── macos-control-mcp.mjs   # Compatibility alias entrypoint
│   └── tool-risk.mjs           # Smart Guard risk classification
├── backend/
│   ├── antigravity-bot/        # Antigravity Bot: bot, model router, approvals, skills, persona
│   ├── antigravity-pro.ts      # Antigravity Pro Account & MCP config sync
│   ├── antigravity_bridge.py   # Optional Google Antigravity Python SDK bridge
│   ├── handoffs.ts             # Bot-to-bot hand-offs
│   ├── team-chats.ts           # Group chats for big jobs
│   ├── workspace-check.ts      # Google Workspace coverage check
│   ├── updates.ts              # GitHub Releases update check + verified download
│   ├── self-update.ts          # Background download and restart-to-update
│   ├── mcp-hub.ts              # Multi-MCP client hub + Smart Guard approval queue
│   ├── orchestrator.ts         # 5-agent orchestrator + Quality Guardian QC
│   ├── routines.ts             # Routine scheduler with run history
│   ├── llm-providers.ts        # Multi-model provider catalog & tool-calling adapters
│   └── store.ts                # Persistent workspace-free Projects & Threads store
├── electron/
│   ├── main.ts                 # Studio IDE window, Floating Cloud Mascot overlay & Tray
│   ├── preload.mts             # Secure contextBridge IPC API
│   └── tray-icon.ts            # Programmatic cross-platform Cloud tray PNG generator
├── shared/                     # Paths, schedules, drop files, dictation plan, mascot hit-testing (used by backend and UI)
├── src/
│   ├── components/
│   │   ├── CloudMascotAvatar.tsx
│   │   ├── FloatingMascotApp.tsx
│   │   ├── StudioApp.tsx
│   │   ├── RightInspector.tsx
│   │   ├── OrchestrationCard.tsx
│   │   ├── MarkdownLite.tsx
│   │   └── Modals.tsx
│   ├── types.ts
│   ├── index.css
│   └── main.tsx
├── scripts/                    # agbot, nimbus-runner, approval-gate/hook, install-app, test-mcp (.ts)
└── tests/                      # node:test suites incl. the routing eval
```

---

## License

Released under the [MIT License](LICENSE). Contributions welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

Bundled: [agy-fast](https://github.com/INK-Q/agy-fast) by INK-Q, MIT License (`vendor/agy-fast/LICENSE`).
