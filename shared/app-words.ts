/**
 * Things to do to Nimbus itself, said in the chat: "restart yourself", "use fast mode", "hide the mascot".
 * Read only from the user's own whole message, never from a page or a file, and nothing here can make a
 * bot ask less before it acts. Pure.
 */
export type AppCommand =
  | { do: 'restart' }
  | { do: 'speed'; model: 'auto' | 'fast' | 'max' }
  | { do: 'notifications'; on: boolean }
  | { do: 'mascot'; on: boolean }
  | { do: 'checkins'; on?: boolean; at?: string };

export function parseAppCommand(raw: string): AppCommand | null {
  if (raw.length > 90 || raw.includes('\n')) return null;
  const s = raw
    .toLowerCase()
    .replace(/[.!]+$/, '')
    .replace(/[,’']/g, (c) => (c === ',' ? ' ' : "'"))
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:(?:ok|okay|so|then|now|hey|please|nimbus|can you|could you|just) )+/, '')
    .replace(/ (?:please|now|for me)$/, '');
  if (/^(?:restart|relaunch|reboot)(?: (?:yourself|nimbus|the nimbus app|the app))$/.test(s)) return { do: 'restart' };
  const speed = s.match(/^(?:use|switch to|go to|change to|turn on) (?:the )?(auto|fast|max) (?:mode|speed|model)$/);
  if (speed) return { do: 'speed', model: speed[1] as 'auto' | 'fast' | 'max' };
  const onOff = (word: string) => /^(?:turn on|enable|start|show|unhide|bring back)$/.test(word);
  const note = s.match(/^(turn on|turn off|enable|disable|stop) (?:your|nimbus|nimbus's|the nimbus) notifications$/);
  if (note) return { do: 'notifications', on: onOff(note[1]) };
  const mascot = s.match(/^(show|hide|unhide|bring back|turn on|turn off) (?:the |your )?(?:floating )?(?:mascot|cloud|floating bot)$/);
  if (mascot) return { do: 'mascot', on: onOff(mascot[1]) };
  const checks = s.match(/^(turn on|turn off|enable|disable|stop|start) (?:the |your |my )?(?:daily )?check-?ins$/);
  if (checks) return { do: 'checkins', on: onOff(checks[1]) };
  const at = s.match(/^(?:check in(?: with me)?|do (?:the |your |my )?(?:daily )?check-?ins?|move (?:the |your |my )?(?:daily )?check-?ins?)(?: every day| daily)? (?:at|to) (\d{1,2})(?::(\d\d))? ?(am|pm)?$/);
  if (at) {
    let h = Number(at[1]);
    const m = Number(at[2] ?? 0);
    if (at[3]) {
      if (h < 1 || h > 12) return null;
      h = (h % 12) + (at[3] === 'pm' ? 12 : 0);
    }
    if (h > 23 || m > 59) return null;
    return { do: 'checkins', on: true, at: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}` };
  }
  return null;
}
