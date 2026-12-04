import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { compiledScript } from '../shared/paths.ts';

/**
 * Optional macOS login agent that keeps the bot working when the Nimbus app is closed:
 * launchd starts the compiled `scripts/nimbus-runner` (dist-node) at login and re-checks every 5 minutes. The
 * runner exits right away while the app is open (the app holds the runner lock), so there is
 * never more than one host running routines.
 */
export const AGENT_LABEL = 'com.nimbus.background-runner';

export interface AgentPlistOptions {
  nodePath: string;
  runnerScript: string;
  dataDir: string;
  logFile: string;
  env?: Record<string, string>;
}

export interface BackgroundRunnerStatus {
  supported: boolean;
  installed: boolean;
  plist?: string;
  loaded?: boolean;
  detail?: string;
}

export interface SetBackgroundRunnerOptions {
  nodePath?: string;
  /** Defaults to the compiled runner (launchd runs plain Node, which cannot run the .ts source). */
  runnerScript?: string;
  dataDir: string;
  logDir: string;
  env?: Record<string, string>;
}

export function agentPlistPath(): string {
  return path.join(os.homedir(), 'Library', 'LaunchAgents', `${AGENT_LABEL}.plist`);
}

const xml = (s: unknown): string => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function buildAgentPlist({ nodePath, runnerScript, dataDir, logFile, env = {} }: AgentPlistOptions): string {
  const extraEnv = Object.entries(env)
    .map(([k, v]) => `\n    <key>${xml(k)}</key><string>${xml(v)}</string>`)
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${AGENT_LABEL}</string>
  <key>AssociatedBundleIdentifiers</key>
  <array>
    <string>io.github.smtthese.nimbus</string>
  </array>
  <key>ProgramArguments</key>
  <array>
    <string>${xml(nodePath)}</string>
    <string>${xml(runnerScript)}</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>NIMBUS_DATA_DIR</key><string>${xml(dataDir)}</string>
    <key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>${extraEnv}
  </dict>
  <key>RunAtLoad</key><true/>
  <key>StartInterval</key><integer>300</integer>
  <key>ProcessType</key><string>Background</string>
  <key>LowPriorityIO</key><true/>
  <key>StandardOutPath</key><string>${xml(logFile)}</string>
  <key>StandardErrorPath</key><string>${xml(logFile)}</string>
</dict>
</plist>
`;
}

const launchctl = (args: string[]): Promise<{ ok: boolean; out: string }> =>
  new Promise((resolve) => execFile('launchctl', args, (err, stdout, stderr) => resolve({ ok: !err, out: `${stdout}${stderr}`.trim() })));

export async function backgroundRunnerStatus(): Promise<BackgroundRunnerStatus> {
  if (process.platform !== 'darwin') return { supported: false, installed: false };
  const installed = await fs.access(agentPlistPath()).then(() => true, () => false);
  return { supported: true, installed, plist: agentPlistPath() };
}

/** Installs (or with enabled=false removes) the login agent. Only on the user's explicit request. */
export async function setBackgroundRunner(
  enabled: boolean,
  { nodePath = process.execPath, runnerScript = compiledScript('nimbus-runner'), dataDir, logDir, env = {} }: SetBackgroundRunnerOptions
): Promise<BackgroundRunnerStatus> {
  if (process.platform !== 'darwin') return { supported: false, installed: false };
  const plist = agentPlistPath();
  const domain = `gui/${process.getuid!()}`;
  await launchctl(['bootout', `${domain}/${AGENT_LABEL}`]); // ignore "not loaded"
  if (!enabled) {
    await fs.rm(plist, { force: true });
    return backgroundRunnerStatus();
  }
  await fs.mkdir(path.dirname(plist), { recursive: true });
  await fs.mkdir(logDir, { recursive: true });

  // Prefer the installed /Applications/Nimbus.app binary over dev Electron so macOS Login Items shows "Nimbus", not "Electron".
  let effectiveNodePath = nodePath;
  let effectiveRunnerScript = runnerScript;
  let effectiveEnv = { ...env };
  const officialNimbusBin = '/Applications/Nimbus.app/Contents/MacOS/Nimbus';
  const officialRunnerScript = '/Applications/Nimbus.app/Contents/Resources/app/dist-node/scripts/nimbus-runner.js';
  if (/\/Contents\/MacOS\/Electron$/.test(nodePath)) {
    const hasOfficial = await fs.access(officialNimbusBin).then(() => true, () => false);
    if (hasOfficial) {
      effectiveNodePath = officialNimbusBin;
      effectiveEnv = { ...effectiveEnv, ELECTRON_RUN_AS_NODE: '1' };
      if (await fs.access(officialRunnerScript).then(() => true, () => false)) {
        effectiveRunnerScript = officialRunnerScript;
      }
    }
  }

  await fs.writeFile(
    plist,
    buildAgentPlist({ nodePath: effectiveNodePath, runnerScript: effectiveRunnerScript, dataDir, env: effectiveEnv, logFile: path.join(logDir, 'background-runner.log') }),
    'utf8'
  );
  const res = await launchctl(['bootstrap', domain, plist]);
  return { ...(await backgroundRunnerStatus()), loaded: res.ok, detail: res.ok ? '' : res.out };
}
