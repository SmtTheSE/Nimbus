#!/usr/bin/env python3
"""
Nimbus × Google Antigravity SDK Bridge
--------------------------------------
Run Nimbus's cross-platform OS Whole-Control MCP Server (macOS & Windows)
with a hierarchical multi-agent team using the official `google-antigravity` Python SDK.

Setup:
    pip install google-antigravity
    export GEMINI_API_KEY="your-key-from-aistudio.google.com"
    python3 backend/antigravity_bridge.py "Check my system status and list running apps"
"""

import asyncio
import os
import sys
from pathlib import Path

try:
    from google.antigravity import Agent, LocalAgentConfig, policy, types
except ImportError:
    print(
        "google-antigravity is not installed yet.\n"
        "Install it with: pip install google-antigravity\n"
        "Get a Gemini API key at: https://aistudio.google.com/app/api-keys"
    )
    sys.exit(1)

MCP_SERVER_PATH = str(Path(__file__).resolve().parent.parent / "mcp-server" / "os-control-mcp.mjs")


def build_nimbus_antigravity_config(safety_mode: str = "smart") -> LocalAgentConfig:
    os_mcp = types.McpStdioServer(
        name="nimbus_os_control",
        command="node",
        args=[MCP_SERVER_PATH],
    )

    os_operator = types.SubagentConfig(
        name="os_operator",
        description="Controls macOS & Windows apps, windows, screenshots, clipboard, voice, and OS scripts.",
        capabilities=types.SubagentCapabilities(
            agent_behavior=types.AgentBehavior.AUTONOMOUS,
        ),
    )

    code_architect = types.SubagentConfig(
        name="code_architect",
        description="Reads, searches, edits code, and runs commands anywhere on disk without a locked workspace path.",
        capabilities=types.SubagentCapabilities(
            agent_behavior=types.AgentBehavior.AUTONOMOUS,
        ),
    )

    quality_guardian = types.SubagentConfig(
        name="quality_guardian",
        description="Performs smooth quality control: verifies outputs, catches regressions, and validates completion.",
        capabilities=types.SubagentCapabilities(
            agent_behavior=types.AgentBehavior.AUTONOMOUS,
        ),
    )

    if safety_mode == "auto":
        policies = [policy.allow(os_mcp)]
    else:
        safe_tools = [
            "os_system_info",
            "os_list_apps",
            "os_list_windows",
            "os_screenshot",
            "os_clipboard_read",
            "os_search_files",
            "os_browser_active_tab",
            "os_fs_list",
            "os_fs_read",
            "os_fs_search",
            "os_reveal_file",
            "os_notify",
            "os_reminder_set",
            "os_list",
            "os_speak",
            "os_open_app",
            "os_open_url",
            "os_window_manage",
            "os_volume_set",
            "os_dark_mode",
            "os_clipboard_write",
        ]
        policies = [
            policy.deny_all(),
            policy.allow(os_mcp, safe_tools),
        ]

    return LocalAgentConfig(
        api_key=os.environ.get("GEMINI_API_KEY"),
        mcp_servers=[os_mcp],
        subagents=[os_operator, code_architect, quality_guardian],
        policies=policies,
        capabilities=types.CapabilitiesConfig(
            enable_subagents=True,
            max_subagent_depth=2,
            allowed_subagents=["os_operator", "code_architect", "quality_guardian"],
        ),
    )


async def main() -> None:
    prompt = " ".join(sys.argv[1:]).strip() or "Inspect OS system status and list currently running apps."
    config = build_nimbus_antigravity_config(safety_mode=os.environ.get("NIMBUS_SAFETY_MODE", "smart"))
    async with Agent(config) as agent:
        response = await agent.chat(prompt)
        print(await response.text())


if __name__ == "__main__":
    asyncio.run(main())
