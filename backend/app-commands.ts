import { parseAppCommand } from '../shared/app-words.ts';

export interface AppControls {
  /** Jobs running now, in chats other than this one. */
  otherWork(threadId: string): number;
  /** Restarts Nimbus once this reply is saved and nothing is running. */
  restart(): void;
  speed(model: 'auto' | 'fast' | 'max'): void;
  notifications(on: boolean): void;
  mascot(on: boolean): void;
  /** Returns the time check-ins run at. */
  checkins(patch: { enabled?: boolean; at?: string }): string;
}

const SPEEDS = { auto: 'I’ll pick the speed for each job.', fast: 'Fast mode is on.', max: 'Max mode is on: slower, and the most careful.' };

/** Does what the user asked of Nimbus itself and says so; null when the message is not about Nimbus. */
export function runAppCommand(text: string, threadId: string, app: AppControls): string | null {
  const c = parseAppCommand(text);
  if (!c) return null;
  switch (c.do) {
    case 'restart': {
      const busy = app.otherWork(threadId);
      app.restart();
      return busy ? 'OK. I’ll restart as soon as the work that is running finishes.' : 'OK, restarting. Back in a moment.';
    }
    case 'speed':
      app.speed(c.model);
      return SPEEDS[c.model];
    case 'notifications':
      app.notifications(c.on);
      return c.on ? 'Notifications are on.' : 'Notifications are off.';
    case 'mascot':
      app.mascot(c.on);
      return c.on ? 'Here I am.' : 'Hidden. Say “show the mascot” to bring it back.';
    case 'checkins': {
      const at = app.checkins({ ...(c.on === undefined ? {} : { enabled: c.on }), ...(c.at ? { at: c.at } : {}) });
      return c.on === false ? 'Check-ins are off.' : `Check-ins are on, every day at ${at}.`;
    }
  }
}
