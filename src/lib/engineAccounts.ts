import type { ChatgptAccount, ProviderId } from '../types.ts';
import { engineOf } from './engines.ts';

/** One AI account bots can run on, as the account menu shows it. */
export interface EngineAccount {
  id: 'antigravity-pro' | 'cli-codex';
  engine: 'Antigravity' | 'ChatGPT';
  signedIn: boolean;
  /** Bots run on this one now. */
  active: boolean;
  /** The email, or a plain line when there is none to show. */
  label: string;
}

/** Antigravity's and ChatGPT's accounts. `null` means that one has not answered yet. */
export function engineAccounts({ provider, antigravityReady, antigravityEmail, chatgpt }: {
  provider: ProviderId;
  antigravityReady: boolean | null;
  antigravityEmail: string;
  chatgpt: ChatgptAccount | null;
}): EngineAccount[] {
  const current = engineOf(provider);
  const line = (signedIn: boolean | null, email: string | undefined, other: string) =>
    signedIn === null ? 'Checking…' : signedIn ? email || other : 'Not signed in';
  return [
    {
      id: 'antigravity-pro',
      engine: 'Antigravity',
      signedIn: antigravityReady === true,
      active: current === 'antigravity-pro',
      label: line(antigravityReady, antigravityEmail, 'Signed in'),
    },
    {
      id: 'cli-codex',
      engine: 'ChatGPT',
      signedIn: chatgpt?.signedIn === true,
      active: current === 'cli-codex',
      label: line(chatgpt ? chatgpt.signedIn : null, chatgpt?.email, chatgpt?.apiKey ? 'API key' : 'Signed in'),
    },
  ];
}

/** "49% used", or nothing when the plan's usage is not known. */
export function usedLabel(percent: number | null | undefined): string {
  return typeof percent === 'number' && Number.isFinite(percent) ? `${Math.round(percent)}% used` : '';
}
