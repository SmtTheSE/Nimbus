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

New in 1.6.2:

- **Report buttons work again.** Share and Close in a report now respond to every click. Before, the window's title bar caught the clicks. On Windows they also sit below the window's own buttons.
- **Copy link says Copied.** The button shows a check and "Copied" when the link is on your clipboard.
- **Same handwriting everywhere.** Reports carry their own handwriting font (Shantell Sans), so a report looks the same on a Mac, a Windows PC or a phone, even offline.

New in 1.6.1:

- **Antigravity stays quiet.** Nimbus works through Antigravity in the background, so it now turns off Antigravity's own pop-up notifications and sounds for agents when it connects. You see your bots' progress in Nimbus only. You can turn them back on in Antigravity's Settings > Notifications.
- **Long reports no longer fail.** A long research report could come back as "The report data was not valid JSON". Nimbus now reads the bot's full reply, and also forgives a stray trailing comma.

New in 1.6.0:

- **Share a report with a link.** In a report, click Share and choose Anyone with the link. Nimbus copies a link anyone can open, on any device, with no account. Choose Only you again and the link stops working.
- **Private by default.** Reports stay on your computer until you share one. Shared pages are kept out of search engines, each link has random letters so it can't be guessed, and every page is isolated from the others.

New in 1.5.0:

- **Reports your bots draw.** Ask any bot to research something or make a report, and it answers with a short finding and a report page: a hand-sketched look with handwriting, dotted paper, drawn boxes, bar charts and tabs, like a quick whiteboard talk.
- **Built from real numbers.** A report with numbers has to say where they came from, and lists its sources at the bottom. A report that can't be drawn says why instead of disappearing.
- **Open and share.** The report opens full window in Nimbus. Share saves it as a PDF or a web page you can send to anyone (it opens offline), or opens it in your browser.

New in 1.4.1:

- **The Business team is now five bots that run a business.** A Chief of Staff drives four specialists: Constraint finds the one thing holding the business back and asks your leaders if they agree; Creative makes content that brings customers, proves it for free, then boosts the winners; Deal is your sales manager; Brand grows demand through reach and reputation.
- **Bots work from your real business.** Team bots use only data from your connected apps, files and memory, and say where each number came from. They never make up figures, and when something is missing they ask one question and remember the answer.
- **One business brief for the whole team.** What you sell, to whom, your goals, your leaders and your current constraint live in the memory every bot shares, so the team aims at the same thing. Each bot keeps a work log and learns from what worked.
- **Smarter hand-offs.** The Chief of Staff knows what each bot does, sends each job to the right one, and checks the work before it reaches you.
- **Back office team.** A Chief of Staff with Finance, Support and Inbox.

New in 1.4.0:

- **Bot teams for your business.** Add a whole team from the bot library in one click. A Chief of Staff leads: you give it one request, it hands each job to the right bot and brings back one list of what needs your OK. The Business team has Sales, Marketing, Finance, Support and Operations; the Founder's office has Inbox, Meetings, Research and Docs.
- **You approve what goes out.** Team bots draft emails, posts, replies and reports for you to read first, and never pay or send money. Their suggested routines are added switched off until you turn them on.
- **Bots you already have join the team.** A bot you added from the library before is reused, not duplicated.

New in 1.3.1:

- **MCP servers start from the Dock and Start menu.** Servers that run `node`, `dart`, `npx` or `uvx` no longer fail with "spawn … ENOENT" when Nimbus is opened from the Dock, Finder or the Start menu. Nimbus finds the programs the way your terminal does, runs Node servers on its own built-in Node when Node isn't installed, and otherwise says which program to install.

New in 1.3.0 (this also ships the 1.2.0 changes, which never had their own release):

- **MCP servers set up in Nimbus only.** Add any MCP server in Tools & MCP and your bots can use it right away, with nothing to set up in Antigravity. Nimbus passes it to the bots itself, and your approval cards and permissions still apply.
- **Sign in from Nimbus.** Servers like Supabase, Postman and Figma get a Sign in button that logs in with your browser, or you can paste a token. Nimbus keeps the sign-in and renews it.
- **Tells you what to connect.** Ask for an email, a spreadsheet or a Slack post before that app is connected, and Nimbus says so with a link to connect it, instead of failing.
- **The mascot stays where you drop it.** No jump or snap when you let go, and it can sit right up at the top of the screen.
- **A real app in the Dock and taskbar.** Nimbus shows its own name and mascot icon, and the icon follows your bot's custom mascot.
- **Easier add-server form.** A token field for web servers, environment variables for local ones, and plain messages when something is missing.

- **Setup wizard.** Six steps: welcome, connect Antigravity, permissions (or the Windows check), pick a bot, floating-cloud tour, all set. Closing the window no longer marks setup finished. The connection check follows the live Antigravity service, a wait that runs long shows troubleshooting, and the first prompt runs on the bot you picked. `npm run dev` sets its env on Windows too.
- **Talks like a person.** When you hand Nimbus a job it answers On it, Got it, Yes on it, or I'm in, then comes back with the result. No help-desk filler and no tool narration.
- **Install buttons follow the latest release.** The landing page download links stay on `releases/latest`, and the version label is read from that release each time the page loads.
