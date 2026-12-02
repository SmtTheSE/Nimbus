# Nimbus — Antigravity Cloud Orchestrator & Whole-OS Control MCP

**Open-source (MIT) cross-platform macOS & Windows AI Desktop Studio, Floating Cloud Mascot, Workspace-Free Project Threads IDE, and Whole-OS Control MCP Server.**

Nimbus connects directly with your **Antigravity Pro Account** (no Gemini API key needed!) plus optional Grok (xAI), Claude, OpenAI, or local Ollama models — combining a Claude-Projects-style workspace-free IDE, a 5-agent Quality Control orchestrator, an **Everything-MCP Hub**, and an always-on-top **Floating Cloud Mascot** on both **macOS and Windows**.

---

## Vision: Antigravity Bot

We're building **Antigravity Bot**: a personal agent that acts like a human assistant and runs entirely on your own **Antigravity (Google AI Pro) plan**, with no separate API key or token bill.

Antigravity is great when you sit in the IDE and drive it. Antigravity Bot is for everything else. You hand it a job, and it does the whole job with its tools while you do something else. It remembers every thread, follows up when background work finishes, and runs routines on a schedule. It talks like a colleague: the result first, no tool chatter, and a question only when it really needs you.

**Principles**
- **Runs on your plan.** It drives your signed-in Antigravity app locally, so every turn uses the subscription you already pay for.
- **Persistent, not one-shot.** Each thread is a long-lived conversation with memory, not a fresh prompt every time.
- **Does the work, then reports.** It finishes the task end to end before replying and leads with the outcome.
- **Proactive but quiet.** It sends only real news (results, blockers, questions), never "I've started" pings.
- **Safe by default.** It does ordinary, reversible steps on its own. It drafts and asks before anything irreversible or outward-facing: sending messages, purchases, deleting data.
- **Local-first.** Your files, apps and screen stay on your machine and are reached through the Nimbus OS Control MCP.

**Roadmap**

| Status | Capability |
| --- | --- |
| Done | Zero-config connection to the local Antigravity language server, auto-launching Antigravity when needed |
| Done | One persistent Antigravity conversation per thread, with follow-ups in the same conversation |
| Done | Human persona contract (first person, verdict-first, no tool narration, asks before irreversible actions) |
| Done | "Work landed" follow-ups: background work keeps being watched, then posted to the thread with a notification that respects your presence |
| Done | Plan-token meter per reply and per day |
| Done | Routines on an interval or daily at a set time; local HTTP + SSE gateway; `agbot` terminal client |
| Done | Clear errors (quota, signed out, overloaded, network) with one automatic retry for temporary failures |
| Done | Questions the bot needs answered come back as normal chat messages; your next message answers them |
| Done | Always-on inbox: results from subagents, background tasks, scheduled wake-ups and slow turns are delivered, and non-news stays silent |
| Done | Editable per-bot memory file (preferences, rules, facts, dated work log), updated when you say "remember" or correct it |
| Done | Messages queue while the bot is busy; reconnects if Antigravity restarts; bot log at `logs/antigravity-bot.log` |
| Done | Scenario test suite against a fake Antigravity server, run in CI on every push (no plan tokens used) |
| Done | Approval gate enforced inside Antigravity: a PreToolUse hook (opt-in: Studio toggle or `npm run approval-gate -- on`) holds the bot's email sends, calendar invites, Drive sharing, git push, publishing and bulk deletes; Antigravity's own permission pauses become Allow once / Always allow / Deny cards; unanswered approvals expire as "no" |
| Done | Skills: "Save this thread as a skill" has the bot write the corrected workflow as a SKILL.md in Antigravity's own skills folder (`~/.gemini/config/skills/nimbus-*`); one click turns a skill into a routine |
| Done | Routine run history (running / done / nothing new / needs your OK / failed with a reason), Test button, own thread per routine, pause after 7 days away or 3 failures in a row |
| Next | Milestone status and a simple to-do checklist for long jobs, instead of raw tool steps |
| Done | Background runner: `nimbus-runner` keeps routines and the inbox going when Nimbus is quit (opt-in macOS login agent, one host at a time via a lock); catches up after sleep |
| Next | Per-category device permissions (files, shell, mail, messages, computer use) with ask / always / never and clear refusal reasons |
| Next | Verify writes in code, not just in the prompt: check that files, events and messages really exist afterwards |
| Next | Messaging channels (Mail, Messages): read freely, send only with explicit opt-in |
| Next | Computer use (click / type / screenshot) through an on-demand helper, with password managers and other sensitive apps blocked |
| Later | Voice: a fast real-time talker in front, the bot working behind it, and results relayed as they land |
| Later | Multiple bots with hand-off between them and a chief-of-staff bot, plus triggers from webhooks, email and apps |
| Later | A bot that reviews the other bots' transcripts and suggests new skills, splits overloaded bots and trims costly routines |
| Later | Menu-bar avatar with a working state, and a global hotkey that can pick a window or element as context |

---

## Key Features

- **Cross-Platform Whole-OS Control MCP (`mcp-server/os-control-mcp.mjs`)**
  - 24 native tools for **macOS** (AppleScript / System Events / Spotlight / `screencapture` / `zsh`) and **Windows** (PowerShell / Win32 API / `System.Drawing` / SendKeys):
    - System telemetry (`os_system_info`), running apps (`os_list_apps`, `os_open_app`, `os_quit_app`)
    - Window management (`os_list_windows`, `os_window_manage` — maximize, left/right split, center, quadrants)
    - Screenshots (`os_screenshot` with inline preview), clipboard (`os_clipboard_read` / `write`), notifications (`os_notify`), OS voice TTS (`os_speak`), volume (`os_volume_set`), Dark Mode (`os_dark_mode`)
    - Browser active tab inspection (`os_browser_active_tab`), URL launcher (`os_open_url`), Spotlight / Windows file search (`os_search_files`)
    - Workspace-free file access anywhere on disk (`os_fs_list`, `os_fs_read`, `os_fs_write`, `os_fs_search`, `os_reveal_file`)
    - Deep automation (`os_run_automation_script`, `os_ui_type`, `os_shell_exec`)
- **Floating Cloud Mascot HUD & Instant Hotkeys (macOS & Windows)**
  - Transparent, draggable, click-through always-on-top floating Cloud Mascot
  - **`⌘I`** (macOS) / **`Ctrl+I`** (Windows) summons or toggles the Floating Cloud Mascot & Command HUD from any app
  - **`⌘⇧I`** (macOS) / **`Ctrl+Shift+I`** (Windows) toggles the full Studio IDE window
  - Built-in **Install & Setup Wizard** (native `~/Applications/Nimbus.app` on macOS, Start Menu & Desktop shortcuts on Windows, Launch-at-Login, macOS Privacy checks, and live hotkey switcher)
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
3. For autonomous multi-step prompts inside Nimbus Studio & the Floating Cloud Mascot, ensure Antigravity Pro CLI (`agy`) is signed in or launch Nimbus from an Antigravity session — or switch to **Instant OS Router** (works offline immediately!) / **Grok (xAI)** / **Claude** / **Ollama**.

### Antigravity Bot (a human-like personal agent on your Antigravity plan)

`backend/antigravity-bot/` turns your signed-in Antigravity app (Google AI Pro) into a persistent personal agent that works the way a human assistant would:

- **Zero config**: finds Antigravity's local language server from `~/.gemini/antigravity/daemon/hub_*.json` (or the running `language_server`), and opens Antigravity in the background if it isn't running.
- **Persistent memory per thread**: each Nimbus thread maps to one Antigravity conversation. Follow-ups go into that same conversation, so the bot remembers the thread.
- **Human persona contract**: speaks in the first person, finishes the job before replying, leads with the result, doesn't narrate tools, sends only real news, and asks before anything irreversible.
- **Always-on inbox**: every bot conversation is watched. Results that arrive later (subagents, background tasks, Antigravity's own scheduled wake-ups, slow turns) are posted into the thread with an OS notification (skipped if you're already looking at that thread). When there's nothing worth saying, the bot replies `[silent]` and nothing is posted.
- **Clear errors**: quota used up, signed out, overloaded and network failures each get a plain message; temporary failures are retried once automatically.
- **Questions**: when the bot needs a decision, it asks in the chat with its options and a recommendation; your next message answers it.
- **Memory you can edit**: each bot keeps a memory file in Nimbus's data folder (`memory/<bot>.md`) with preferences, rules, facts and a dated work log. Say "remember…", correct it, or ask it to forget something.
- **Queue, reconnect, log**: messages sent while the bot is busy wait their turn; if Antigravity restarts mid-task the bot reconnects; events (no message text) are logged to `logs/antigravity-bot.log`.
- **Plan meter**: each reply shows the plan tokens it used; today's total is at `GET /api/antigravity/status`.
- **Routines**: run every N minutes or **daily at HH:MM** (e.g. a morning briefing).

```bash
npm run agbot -- -t research "what's on my calendar today?"   # one turn, persistent thread "research"
npm run agbot -- -t research                                  # interactive chat
npm run agbot -- --status                                     # connection, plan, today's usage
npm run test:bot                                              # scenario tests against a fake Antigravity (no tokens)
```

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

Run the automated MCP + Multi-Agent Orchestrator integration test suite:
```bash
npm run typecheck
npm run build:web
npm run test:mcp
```

---

## Project Structure

```text
nimbus-orchestrator/
├── mcp-server/
│   ├── os-control-mcp.mjs      # 24-tool cross-platform macOS & Windows MCP server
│   ├── macos-control-mcp.mjs   # Compatibility alias entrypoint
│   └── tool-risk.mjs           # Smart Guard risk classification
├── backend/
│   ├── antigravity-pro.mjs     # Antigravity Pro Account & MCP config sync
│   ├── antigravity_bridge.py   # Optional Google Antigravity Python SDK bridge
│   ├── mcp-hub.mjs             # Multi-MCP client hub + Smart Guard approval queue
│   ├── orchestrator.mjs        # 5-agent orchestrator + Quality Guardian QC
│   ├── llm-providers.mjs       # Multi-model provider catalog & tool-calling adapters
│   └── store.mjs               # Persistent workspace-free Projects & Threads store
├── electron/
│   ├── main.mjs                # Studio IDE window, Floating Cloud Mascot overlay & Tray
│   ├── preload.mjs             # Secure contextBridge IPC API
│   └── tray-icon.mjs           # Programmatic cross-platform Cloud tray PNG generator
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
└── scripts/
    └── test-mcp.mjs            # Automated end-to-end MCP + Orchestrator test
```

---

## License

Released under the [MIT License](LICENSE). Contributions welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).
