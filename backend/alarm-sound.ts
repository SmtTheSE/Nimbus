/**
 * Rings an alarm on this computer (see shared/alarm.ts for what each platform does). Used by the app
 * (electron/main.ts) and the background runner (scripts/nimbus-runner.ts), so an alarm rings whichever
 * of them is running.
 */
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { ALARM_RING_MS, alarmVolume, macAlertArgs, windowsAlarmToastXml } from '../shared/alarm.ts';

const MAC_SOUND = '/System/Library/Sounds/Sosumi.aiff';

function run(cmd: string, args: string[], env?: NodeJS.ProcessEnv): Promise<string> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: ALARM_RING_MS + 15_000, windowsHide: true, ...(env ? { env } : {}) }, (_err, stdout) => resolve(String(stdout || '').trim()));
  });
}

export interface RingOptions {
  title: string;
  body: string;
  /** The user pressed Snooze. */
  onSnooze?: () => void;
  /**
   * Windows only: show the toast here (Electron's Notification with toastXml). Without it a
   * PowerShell toast under Nimbus's app id is shown.
   */
  showWindowsToast?: (xml: string) => void;
}

/** Rings until the alert is answered or a minute passes. Resolves when it stops. Never throws. */
export async function ringAlarm({ title, body, onSnooze, showWindowsToast }: RingOptions): Promise<void> {
  try {
    if (process.platform === 'darwin') return await ringMac(title, body, onSnooze);
    if (process.platform === 'win32') {
      const xml = windowsAlarmToastXml(title, body);
      if (showWindowsToast) return showWindowsToast(xml);
      const script = [
        '[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null',
        '[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] > $null',
        '$x = New-Object Windows.Data.Xml.Dom.XmlDocument',
        '$x.LoadXml($env:NIMBUS_TOAST_XML)',
        '[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier("io.github.smtthese.nimbus").Show([Windows.UI.Notifications.ToastNotification]::new($x))',
      ].join('; ');
      await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { ...process.env, NIMBUS_TOAST_XML: xml });
    }
  } catch {
    /* an alarm that cannot ring still shows as a notification and a chat message */
  }
}

async function ringMac(title: string, body: string, onSnooze?: () => void): Promise<void> {
  const volume = alarmVolume(await run('osascript', ['-e', 'get volume settings']));
  if (volume) await run('osascript', ['-e', `set volume output volume ${volume.set} without output muted`]);
  let stopped = false;
  let player: ChildProcess | null = null;
  const started = Date.now();
  const play = () => {
    if (stopped || Date.now() - started > ALARM_RING_MS) return;
    player = spawn('afplay', ['-v', '1', MAC_SOUND], { stdio: 'ignore' });
    player.on('exit', () => setTimeout(play, 150));
    player.on('error', () => {});
  };
  play();
  const pressed = await run('osascript', macAlertArgs(title, body));
  stopped = true;
  (player as ChildProcess | null)?.kill();
  if (volume) {
    const { restore } = volume;
    await run('osascript', ['-e', `set volume output volume ${restore.volume}${restore.muted ? ' with output muted' : ''}`]);
  }
  if (/snooze/i.test(pressed)) onSnooze?.();
}
