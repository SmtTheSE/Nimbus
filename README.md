# ☁️ Nimbus — Antigravity Cloud Orchestrator & Whole-OS Control MCP

**Open-source (MIT) cross-platform macOS & Windows AI Desktop Studio, Floating Cloud Mascot, Workspace-Free Project Threads IDE, and Whole-OS Control MCP Server.**

Nimbus connects directly with your **Antigravity Pro Account** (no Gemini API key needed!) plus optional Grok (xAI), Claude, OpenAI, or local Ollama models — combining a Claude-Projects-style workspace-free IDE, a 5-agent Quality Control orchestrator, an **Everything-MCP Hub**, and an always-on-top **Floating Cloud Mascot** on both **macOS and Windows**.

---

## ✨ Key Features

- **🖥️ Cross-Platform Whole-OS Control MCP (`mcp-server/os-control-mcp.mjs`)**
  - 24 native tools for **macOS** (AppleScript / System Events / Spotlight / `screencapture` / `zsh`) and **Windows** (PowerShell / Win32 API / `System.Drawing` / SendKeys):
    - System telemetry (`os_system_info`), running apps (`os_list_apps`, `os_open_app`, `os_quit_app`)
    - Window management (`os_list_windows`, `os_window_manage` — maximize, left/right split, center, quadrants)
    - Screenshots (`os_screenshot` with inline preview), clipboard (`os_clipboard_read` / `write`), notifications (`os_notify`), OS voice TTS (`os_speak`), volume (`os_volume_set`), Dark Mode (`os_dark_mode`)
    - Browser active tab inspection (`os_browser_active_tab`), URL launcher (`os_open_url`), Spotlight / Windows file search (`os_search_files`)
    - Workspace-free file access anywhere on disk (`os_fs_list`, `os_fs_read`, `os_fs_write`, `os_fs_search`, `os_reveal_file`)
    - Deep automation (`os_run_automation_script`, `os_ui_type`, `os_shell_exec`)
- **☁️ Floating Cloud Mascot HUD & Instant Hotkeys (macOS & Windows)**
  - Transparent, draggable, click-through always-on-top floating Cloud Mascot
  - **`⌘I`** (macOS) / **`Ctrl+I`** (Windows) summons or toggles the Floating Cloud Mascot & Command HUD from any app
  - **`⌘⇧I`** (macOS) / **`Ctrl+Shift+I`** (Windows) toggles the full Studio IDE window
  - Built-in **Install & Setup Wizard** (native `~/Applications/Nimbus.app` on macOS, Start Menu & Desktop shortcuts on Windows, Launch-at-Login, macOS Privacy checks, and live hotkey switcher)
- **🧵 Workspace-Free Projects & Threads IDE**
  - Works like Claude Projects + Threads — **no forced project folder path**
  - Shared per-project system instructions, knowledge notes, optional pinned paths, and live OS file browser/editor
- **🛡️ 5-Agent Orchestration & Smooth Quality Control**
  - `Nimbus Core` (Lead Orchestrator) • `OS Operator` • `Code Architect` • `MCP Connector` • `Quality Guardian` (QC verification badge & score on every run)
  - **Smart Guard** safety engine: auto-runs safe inspect/read tools, requests approval in both Studio IDE and the Floating Cloud Mascot for guarded writes/shell/scripts — plus an instant **Full Auto** toggle
- **🔌 Antigravity Pro & Connected MCP Everything**
  - Uses your **Antigravity Pro Account** (via `agy` CLI or local `ConversationService`, zero Gemini API key required)
  - **1-click register** `nimbus-os-control` directly into `~/.gemini/antigravity/mcp_config.json`
  - **1-click import** existing MCP servers from Antigravity or Claude Desktop (macOS & Windows)
  - Add any external **Stdio** or **Streamable HTTP** MCP server

---

## 🚀 Quick Start (macOS & Windows)

### Prerequisites
- **Node.js 20+** (`node -v`)
- **macOS 13+** or **Windows 10/11**

### 1. Install & Launch Nimbus Desktop App
```bash
git clone https://github.com/your-org/nimbus-orchestrator.git
cd nimbus-orchestrator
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

### Antigravity Bot (Grok-Bot-style human agent on your Antigravity plan)

`backend/antigravity-bot/` turns your signed-in Antigravity app (Google AI Pro) into a persistent personal agent, mirroring how Grok Bot works:

- **Zero config**: finds Antigravity's local language server from `~/.gemini/antigravity/daemon/hub_*.json` (or the running `language_server`), and opens Antigravity in the background if it isn't running.
- **Persistent memory per thread**: each Nimbus thread maps to one Antigravity conversation. Follow-ups go into that same conversation, so the bot remembers the thread.
- **Human persona contract**: speaks in the first person, finishes the job before replying, leads with the result, doesn't narrate tools, sends only real news, and asks before anything irreversible.
- **Work landed**: if work continues in the background, a watcher follows it. When it finishes, the bot posts the result into the thread and sends an OS notification (skipped if you're already looking at that thread).
- **Plan meter**: each reply shows the plan tokens it used; today's total is at `GET /api/antigravity/status`.
- **Routines**: run every N minutes or **daily at HH:MM** (e.g. a morning briefing).

```bash
npm run agbot -- -t research "what's on my calendar today?"   # one turn, persistent thread "research"
npm run agbot -- -t research                                  # interactive chat
npm run agbot -- --status                                     # connection, plan, today's usage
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

## 🧪 Testing & Verification

Run the automated MCP + Multi-Agent Orchestrator integration test suite:
```bash
npm run typecheck
npm run build:web
npm run test:mcp
```

---

## 🏗️ Project Structure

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

## 📄 License

Released under the [MIT License](LICENSE). Contributions welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).
