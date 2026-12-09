import type { Schedule } from './schedule.ts';

export interface RoutineSuggestion {
  skillName: string;
  revision: string;
  status: 'offered' | 'dismissed' | 'added' | 'stale';
  routineId?: string;
}

export type RoutineSuggestionDecision = { threadId: string; messageId: string } & (
  | { action: 'dismiss' }
  | { action: 'add'; schedule: Schedule }
);
