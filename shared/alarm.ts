/**
 * Alarms that are hard to miss. A reminder made as an alarm, timer or wake-up ("set an alarm for 7",
 * "set a timer for 10 minutes", "wake me up at 7") rings: on a Mac a loud sound repeats under an alert
 * with Stop and Snooze until you answer (at most a minute), with the volume brought up if it is muted
 * or low and put back after; on Windows it is Windows' own alarm toast, which loops its sound and stays
 * until dismissed; on the phone it repeats on Telegram and rings on the Wi-Fi page.
 *
 * Pure: the scripts and decisions. backend/alarm-sound.ts runs them. See tests/alarm.test.ts.
 */

export type AlarmKind = 'alarm' | 'timer' | 'wake';

/** How long an alarm rings when nobody answers it. */
export const ALARM_RING_MS = 60_000;
/** Snooze moves the alarm this far ahead. */
export const SNOOZE_MINUTES = 5;
/** Telegram repeats an unanswered alarm this many times, this far apart. */
export const PHONE_REPEATS = 2;
export const PHONE_REPEAT_MS = 60_000;
/** The volume an alarm rings at when the Mac is muted or quieter than this (0-100). */
export const ALARM_VOLUME = 70;

/** An alarm, timer or wake-up from its routine name ("Alarm", "Timer: the pasta", "Wake up"); null for a plain reminder. */
export function alarmKindOf(name: string): AlarmKind | null {
  const m = /^(Alarm|Timer|Wake up)(?::|$)/.exec(name.trim());
  return m ? (m[1] === 'Alarm' ? 'alarm' : m[1] === 'Timer' ? 'timer' : 'wake') : null;
}

/** "Alarm", "Timer", "Wake up": the title an alarm shows with. */
export function alarmTitle(kind: AlarmKind): string {
  return kind === 'alarm' ? 'Alarm' : kind === 'timer' ? 'Timer' : 'Wake up';
}

/**
 * The volume to ring at, from what `get volume settings` printed, or null to leave it as it is.
 * "output volume:20, input volume:50, alert volume:100, output muted:false" gives 70.
 */
export function alarmVolume(settings: string): { set: number; restore: { volume: number; muted: boolean } } | null {
  const volume = Number(/output volume:\s*(\d+)/.exec(settings)?.[1]);
  const muted = /output muted:\s*true/.test(settings);
  if (!Number.isFinite(volume)) return null;
  return muted || volume < ALARM_VOLUME ? { set: ALARM_VOLUME, restore: { volume, muted } } : null;
}

/**
 * osascript arguments for the alert: title and text go in as arguments, never into the script, so
 * quotes or Unicode in them change nothing. Prints the button pressed ("" when it gave up).
 */
export function macAlertArgs(title: string, body: string): string[] {
  return [
    '-e', 'on run argv',
    '-e', 'activate',
    '-e', `set r to display alert (item 1 of argv) message (item 2 of argv) as critical buttons {"Snooze ${SNOOZE_MINUTES} min", "Stop"} default button "Stop" giving up after ${ALARM_RING_MS / 1000}`,
    '-e', 'return button returned of r',
    '-e', 'end run',
    title,
    body,
  ];
}

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/** Windows' alarm toast: stays on screen and loops the alarm sound until Snooze or Dismiss. */
export function windowsAlarmToastXml(title: string, body: string): string {
  return [
    '<toast scenario="alarm" launch="nimbus-alarm">',
    `<visual><binding template="ToastGeneric"><text>${xml(title)}</text><text>${xml(body)}</text></binding></visual>`,
    '<audio src="ms-winsoundevent:Notification.Looping.Alarm" loop="true"/>',
    '<actions><action activationType="system" arguments="snooze" content=""/><action activationType="system" arguments="dismiss" content=""/></actions>',
    '</toast>',
  ].join('');
}

/** What Telegram sends again for an alarm nobody answered: "Reminder: X (2 of 3)". */
export function phoneRepeatText(text: string, n: number): string {
  return `${text} (${n + 1} of ${PHONE_REPEATS + 1})`;
}
