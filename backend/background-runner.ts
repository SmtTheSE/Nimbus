import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { compiledScript } from '../shared/paths.ts';
import { getOfficialWindowsExe, getOfficialWindowsInstallDir } from './installer.ts';

/**
 * Optional OS login agent that keeps the bot working when the Nimbus app is closed:
 * - macOS: launchd LaunchAgent (`com.nimbus.background-runner`) re-checks every 5 minutes.
 * - Windows: Task Scheduler task (`NimbusBackgroundRunner`) running a hidden WScript launcher every 5 minutes.
 * The runner exits right away while the app is open (the app holds the runner lock), so there is
 * never more than one host running routines.
 */
export const AGENT_LABEL = 'com.nimbus.background-runner';
export const WINDOWS_TASK_NAME = 'NimbusBackgroundRunner';

export interface AgentPlistOptions {
  nodePath: string;
  runnerScript: string;
  dataDir: string;
  logFile: string;
  env?: Record<string, string>;
  /**
   * Ties the agent to the Nimbus app, so Login Items lists it under Nimbus. macOS then keeps a code
   * requirement for the agent's program. Only for a build signed with a developer ID: an unsigned
   * build has a new identity every release, so after each update macOS would kill the agent at launch
   * ("Nimbus quit unexpectedly", Launch Constraint Violation).
   */
  associated?: boolean;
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

export function buildAgentPlist({ nodePath, runnerScript, dataDir, logFile, env = {}, associated = false }: AgentPlistOptions): string {
  const extraEnv = Object.entries(env)
    .map(([k, v]) => `\n    <key>${xml(k)}</key><string>${xml(v)}</string>`)
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${AGENT_LABEL}</string>${
    associated
      ? `
  <key>AssociatedBundleIdentifiers</key>
  <array>
    <string>io.github.smtthese.nimbus</string>
  </array>`
      : ''
  }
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

type Launchctl = (args: string[]) => Promise<{ ok: boolean; out: string }>;

/**
 * Unloads and loads the agent again, safely. `launchctl bootout` returns before launchd has finished
 * tearing the job down, so a bootstrap straight after it can be undone by the late teardown: the
 * agent runs once (RunAtLoad) and is gone, and routines stop while Nimbus is closed. This waits for
 * the old job to be gone, retries a bootstrap launchd refuses while still busy, and checks the new
 * job is still loaded a moment later, loading it again once if not.
 */
export async function reloadAgent(
  domain: string,
  label: string,
  plist: string,
  { run = launchctl, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)) }: { run?: Launchctl; sleep?: (ms: number) => Promise<void> } = {}
): Promise<{ ok: boolean; out: string }> {
  const target = `${domain}/${label}`;
  const loaded = async () => (await run(['print', target])).ok;
  const bootstrap = async () => {
    let res = { ok: false, out: '' };
    for (let attempt = 0; attempt < 3; attempt++) {
      res = await run(['bootstrap', domain, plist]);
      if (res.ok) break;
      await sleep(500);
    }
    return res;
  };
  // Only an agent that is loaded needs unloading (an update already unloaded it): no teardown to race
  if (await loaded()) {
    await run(['bootout', target]);
    for (let i = 0; i < 25 && (await loaded()); i++) await sleep(200);
  }
  let res = await bootstrap();
  if (!res.ok) return res;
  // A late teardown can still remove it seconds later: look again over ~12 s and load it back if gone
  for (const wait of [1000, 3000, 8000]) {
    await sleep(wait);
    if (!(await loaded())) {
      res = await bootstrap();
      if (!res.ok) return res;
    }
  }
  return res;
}

const schtasks = (args: string[]): Promise<{ ok: boolean; out: string }> =>
  new Promise((resolve) =>
    execFile('schtasks.exe', args, { windowsHide: true }, (err, stdout, stderr) =>
      resolve({ ok: !err, out: `${stdout}${stderr}`.trim() })
    )
  );

const vbsQuote = (s: unknown): string => String(s).replace(/"/g, '""');

export function windowsVbsPath(dataDir: string): string {
  return path.join(dataDir, 'nimbus-runner-bg.vbs');
}

/** Hidden VBScript wrapper so Windows Task Scheduler never flashes a console window every 5 minutes. */
export function buildWindowsVbs({ nodePath, runnerScript, dataDir, env = {} }: Omit<AgentPlistOptions, 'logFile'>): string {
  const envEntries: Array<[string, string]> = [['NIMBUS_DATA_DIR', dataDir], ...Object.entries(env)];
  const setLines = envEntries
    .map(([k, v]) => `env("${vbsQuote(k)}") = "${vbsQuote(v)}"`)
    .join('\r\n');
  const cmd = `"""${vbsQuote(nodePath)}"" ""${vbsQuote(runnerScript)}"""`;
  return [
    'Set sh = CreateObject("WScript.Shell")',
    'Set env = sh.Environment("PROCESS")',
    setLines,
    `sh.Run ${cmd}, 0, False`,
    '',
  ].join('\r\n');
}

/** Windows Task Scheduler XML: runs at logon and repeats every 5 minutes, completely hidden. */
export function buildWindowsTaskXml(vbsPath: string): string {
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>Keeps Nimbus routines and background work running every 5 minutes while Nimbus is closed.</Description>
  </RegistrationInfo>
  <Triggers>
    <LogonTrigger>
      <Enabled>true</Enabled>
      <Repetition>
        <Interval>PT5M</Interval>
        <StopAtDurationEnd>false</StopAtDurationEnd>
      </Repetition>
    </LogonTrigger>
  </Triggers>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <ExecutionTimeLimit>PT10M</ExecutionTimeLimit>
    <Hidden>true</Hidden>
    <Enabled>true</Enabled>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>wscript.exe</Command>
      <Arguments>//B //Nologo "${xml(vbsPath)}"</Arguments>
    </Exec>
  </Actions>
</Task>
`;
}

/** The .app folder a program lives in, if any. */
function bundleOf(program: string): string | null {
  const m = /^(.*?\.app)\/Contents\//.exec(program);
  return m ? m[1] : null;
}

/** Whether an app is signed with a developer ID (a Team ID), which stays the same from one release to the next. */
export function hasTeamSignature(bundle: string): Promise<boolean> {
  return new Promise((resolve) =>
    execFile('/usr/bin/codesign', ['-dv', bundle], (err, stdout, stderr) => {
      const team = /^TeamIdentifier=(.+)$/m.exec(`${stdout}${stderr}`)?.[1]?.trim();
      resolve(!err && !!team && team !== 'not set');
    })
  );
}

/** The agent plist this Nimbus would write now (macOS). */
export async function macAgentPlist({ nodePath = process.execPath, runnerScript = compiledScript('nimbus-runner'), dataDir, logDir, env = {} }: SetBackgroundRunnerOptions): Promise<string> {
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
  const bundle = bundleOf(effectiveNodePath);
  const associated = bundle ? await hasTeamSignature(bundle) : false;
  return buildAgentPlist({ nodePath: effectiveNodePath, runnerScript: effectiveRunnerScript, dataDir, env: effectiveEnv, logFile: path.join(logDir, 'background-runner.log'), associated });
}

/** Whether launchd has the agent loaded and its last start did not fail (macOS). */
export async function macAgentHealthy(): Promise<boolean> {
  const res = await launchctl(['print', `gui/${process.getuid!()}/${AGENT_LABEL}`]);
  return res.ok && !/job state = spawn failed|last exit reason = OS_REASON_CODESIGNING/.test(res.out);
}

export async function backgroundRunnerStatus(): Promise<BackgroundRunnerStatus> {
  if (process.platform === 'darwin') {
    const installed = await fs.access(agentPlistPath()).then(() => true, () => false);
    return { supported: true, installed, plist: agentPlistPath() };
  }
  if (process.platform === 'win32') {
    const res = await schtasks(['/Query', '/TN', WINDOWS_TASK_NAME]);
    return { supported: true, installed: res.ok };
  }
  return { supported: false, installed: false };
}

/** Installs (or with enabled=false removes) the OS background runner. Only on the user's explicit request. */
export async function setBackgroundRunner(
  enabled: boolean,
  { nodePath = process.execPath, runnerScript = compiledScript('nimbus-runner'), dataDir, logDir, env = {} }: SetBackgroundRunnerOptions
): Promise<BackgroundRunnerStatus> {
  if (process.platform === 'win32') {
    const vbsPath = windowsVbsPath(dataDir);
    if (!enabled) {
      await schtasks(['/Delete', '/TN', WINDOWS_TASK_NAME, '/F']);
      await fs.rm(vbsPath, { force: true }).catch(() => {});
      return backgroundRunnerStatus();
    }
    await fs.mkdir(dataDir, { recursive: true });
    await fs.mkdir(logDir, { recursive: true });

    let effectiveNodePath = nodePath;
    let effectiveRunnerScript = runnerScript;
    let effectiveEnv = { ...env };
    const officialWinExe = getOfficialWindowsExe();
    const officialWinScript = path.join(getOfficialWindowsInstallDir(), 'resources', 'app', 'dist-node', 'scripts', 'nimbus-runner.js');
    if (/electron(\.exe)?$/i.test(path.basename(nodePath))) {
      const hasOfficial = await fs.access(officialWinExe).then(() => true, () => false);
      if (hasOfficial) {
        effectiveNodePath = officialWinExe;
        effectiveEnv = { ...effectiveEnv, ELECTRON_RUN_AS_NODE: '1' };
        if (await fs.access(officialWinScript).then(() => true, () => false)) {
          effectiveRunnerScript = officialWinScript;
        }
      }
    }

    await fs.writeFile(vbsPath, buildWindowsVbs({ nodePath: effectiveNodePath, runnerScript: effectiveRunnerScript, dataDir, env: effectiveEnv }), 'utf8');
    const xmlPath = path.join(dataDir, 'nimbus-runner-task.xml');
    await fs.writeFile(xmlPath, `\ufeff${buildWindowsTaskXml(vbsPath)}`, 'utf16le');
    const res = await schtasks(['/Create', '/TN', WINDOWS_TASK_NAME, '/XML', xmlPath, '/F']);
    await fs.rm(xmlPath, { force: true }).catch(() => {});
    return { ...(await backgroundRunnerStatus()), loaded: res.ok, detail: res.ok ? '' : res.out };
  }

  if (process.platform !== 'darwin') return { supported: false, installed: false };
  const plist = agentPlistPath();
  const domain = `gui/${process.getuid!()}`;
  if (!enabled) {
    await launchctl(['bootout', `${domain}/${AGENT_LABEL}`]); // ignore "not loaded"
    await fs.rm(plist, { force: true });
    return backgroundRunnerStatus();
  }
  await fs.mkdir(path.dirname(plist), { recursive: true });
  await fs.mkdir(logDir, { recursive: true });
  await fs.writeFile(plist, await macAgentPlist({ nodePath, runnerScript, dataDir, logDir, env }), 'utf8');
  const res = await reloadAgent(domain, AGENT_LABEL, plist);
  return { ...(await backgroundRunnerStatus()), loaded: res.ok, detail: res.ok ? '' : res.out };
}
