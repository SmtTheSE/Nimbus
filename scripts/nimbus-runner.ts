#!/usr/bin/env node
/**
 * nimbus-runner — keeps Antigravity Bot working while the Nimbus app is closed:
 * delivers background results, runs routines on schedule, answers the local gateway.
 *
 *   node scripts/nimbus-runner.ts           # run in the foreground (Ctrl+C to stop)
 *   node scripts/nimbus-runner.ts --once    # check once (inbox + due routines), then exit
 *
 * Exits immediately (code 0) when the Nimbus app is open: the app already does all of this.
 * The app stops this runner when it starts, so there is never more than one host.
 */
import { execFile } from 'node:child_process';
import { NimbusStore, getDataDir } from '../backend/store.ts';
import { McpHub } from '../backend/mcp-hub.ts';
import { NimbusOrchestrator } from '../backend/orchestrator.ts';
import { RoutineScheduler } from '../backend/routines.ts';
import { NimbusGatewayServer } from '../backend/gateway-server.ts';
import { acquireLock } from '../backend/runner-lock.ts';
import { antigravityAsk } from '../backend/ask.ts';
import { defaultMailSource } from '../backend/mail-source.ts';
import { Initiative } from '../backend/initiative.ts';
import { approvalHookStatus } from '../backend/antigravity-bot/approval-hook-install.ts';
import { ringAlarm } from '../backend/alarm-sound.ts';
import { ListStore } from '../backend/lists.ts';

const once = process.argv.includes('--once');
const dataDir = getDataDir();
const log = (msg: string): void => console.log(`${new Date().toISOString()} [runner] ${msg}`);

const lock = acquireLock(dataDir, 'runner');
if (!lock.ok) {
  // A failed acquire always reports the live holder, except in the rare race where it exited meanwhile
  log(`${lock.holder!.owner === 'app' ? 'Nimbus app is open' : 'another runner is active'} (pid ${lock.holder!.pid}); nothing to do.`);
  process.exit(0);
}

const store = new NimbusStore();
await store.load();
const mcpHub = new McpHub(store);
const orchestrator = new NimbusOrchestrator(store, mcpHub);
orchestrator.handoffs.reconcile(); // hand-offs cut off when the last host stopped
const ask = antigravityAsk(orchestrator.agBot, () => store.getState().projects);
const routines = new RoutineScheduler(store, orchestrator, {
  mail: defaultMailSource(ask),
  approvalGateOn: async () => (await approvalHookStatus()).installed,
});
const initiative = new Initiative({
  store,
  ask,
  startRun: ({ prompt, projectId, threadId }) => orchestrator.runPrompt({ prompt, projectId, threadId, source: 'studio' }),
  log,
});
// A check that took longer than its turn, or that the computer slept through: its answer still counts
orchestrator.agBot.on('work-landed', (ev) => initiative.landed(ev));
const gateway = new NimbusGatewayServer({ store, mcpHub, orchestrator, routines, lists: new ListStore(store.dataDir) });

// No windows here: tell the user through macOS notifications (approvals, finished work)
orchestrator.on('bot:notify', ({ title, body, reminder, alarm }: { title: string; body: string; reminder?: boolean; alarm?: { routineId: string } }) => {
  // An alarm rings until answered, with Snooze; on Windows its alarm toast is the notification
  if (alarm) {
    void ringAlarm({ title, body, onSnooze: () => routines.snooze(alarm.routineId) });
    if (process.platform === 'win32') return;
  }
  if (process.platform === 'darwin') {
    const esc = (s: unknown): string => String(s || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    execFile('osascript', ['-e', `display notification "${esc(body)}" with title "${esc(title)}"${reminder ? ' sound name "Glass"' : ''}`], () => {});
  } else if (process.platform === 'win32') {
    // A Windows toast under Nimbus's own app id; the text travels in env vars, never in the script
    const script = [
      '[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null',
      '$x = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)',
      '$t = $x.GetElementsByTagName("text")',
      '$t.Item(0).AppendChild($x.CreateTextNode($env:NIMBUS_TITLE)) > $null',
      '$t.Item(1).AppendChild($x.CreateTextNode($env:NIMBUS_BODY)) > $null',
      '[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier("io.github.smtthese.nimbus").Show([Windows.UI.Notifications.ToastNotification]::new($x))',
    ].join('; ');
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { env: { ...process.env, NIMBUS_TITLE: String(title || ''), NIMBUS_BODY: String(body || '') }, windowsHide: true }, () => {});
  }
});
routines.on('run', ({ routine, run }: { routine: { name: string }; run: { status: string; reason?: string } }) => log(`routine "${routine.name}": ${run.status}${run.reason ? ` (${run.reason})` : ''}`));

let stopping = false;
async function shutdown(reason: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  log(`stopping: ${reason}`);
  routines.stop();
  initiative.stop();
  await orchestrator.prFollowThrough.stop();
  await orchestrator.agBot.stopAll();
  await orchestrator.agBot.flush().catch(() => {});
  await gateway.stop().catch(() => {});
  await store.saveNow().catch(() => {});
  await mcpHub.shutdown().catch(() => {});
  lock.release();
  process.exit(0);
}
process.on('SIGTERM', () => shutdown('asked to stop (the app took over)'));
process.on('SIGINT', () => shutdown('interrupted'));

await mcpHub.connectAllEnabled().catch((err) => log(`MCP connect warning: ${err.message}`));
await mcpHub.syncAntigravityMcps().catch((err: Error) => log(`MCP sync warning: ${err.message}`));

if (once) {
  routines._recoverInterrupted();
  routines._tick();
  await initiative.tick().catch((err: Error) => log(`initiative: ${err.message}`));
  await orchestrator.prFollowThrough.tick().catch((err: Error) => log(`PR watches: ${err.message}`));
  await orchestrator.agBot.checkInbox().catch((err: Error) => log(`inbox: ${err.message}`));
  // let started routine runs finish
  while (routines._runningIds.size) await new Promise((r) => setTimeout(r, 1000));
  await shutdown('done');
} else {
  await gateway.start().catch((err) => log(`gateway warning: ${err.message}`));
  routines.start();
  routines._tick(); // catch up on anything due while nothing was running
  initiative.start();
  orchestrator.prFollowThrough.start();
  initiative.tick().catch((err: Error) => log(`initiative: ${err.message}`));
  orchestrator.agBot.startInbox();
  log(`running (pid ${process.pid}, data ${dataDir})`);
}
