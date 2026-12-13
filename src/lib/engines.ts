import type { ProviderId } from '../types.ts';

/** The engines a user can switch between in one click, when they have more than one. */
export interface EngineChoice {
  id: ProviderId;
  label: string;
}

/** Which engine a provider counts as: the background Antigravity runner is still Antigravity. */
export function engineOf(provider: ProviderId | string): ProviderId | null {
  if (provider === 'antigravity-pro' || provider === 'cli-agy') return 'antigravity-pro';
  if (provider === 'cli-codex') return 'cli-codex';
  return null;
}

/** Antigravity and ChatGPT, whichever this user has ready. */
export function engineChoices({ antigravity, chatgpt }: { antigravity: boolean; chatgpt: boolean }): EngineChoice[] {
  return [
    ...(antigravity ? [{ id: 'antigravity-pro' as ProviderId, label: 'Antigravity' }] : []),
    ...(chatgpt ? [{ id: 'cli-codex' as ProviderId, label: 'ChatGPT' }] : []),
  ];
}

/** Switching engine keeps the speed (Auto, Fast or Max): both route the same way. */
export function switchEngine(next: ProviderId, currentModel: string): { provider: ProviderId; model: string } {
  return { provider: next, model: ['auto', 'fast', 'max'].includes(currentModel) ? currentModel : 'auto' };
}
