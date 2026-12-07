/** Types for sign-in-pause.mjs (no screen access while a "Sign in once" card waits). */
export const PAUSE_FILE: string;
export const PAUSE_MS: number;
export type SignInPause = { site: string; threadId: string; until: string };
export function readSignInPause(dataDir: string | undefined | null, now?: number): SignInPause | null;
export function startSignInPause(dataDir: string, input: { site: string; threadId: string }, now?: number): { site: string; threadId: string; startedAt: string; until: string };
export function endSignInPause(dataDir: string, threadId?: string): boolean;
