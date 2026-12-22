/** Types for send-check.mjs (one last look at an email before it leaves). */
export const SEND_CHECK_FILE: string;
export const SEND_CHECK_MS: number;
export interface OutgoingEmail {
  kind: string;
  to?: string;
  cc?: string;
  bcc?: string;
  subject?: string;
  body?: string;
  bodyFile?: string;
  files?: string;
  rest: string[];
}
export function emailOf(words: string[]): OutgoingEmail | null;
export function emailsInLine(line: string): OutgoingEmail[];
export function sendProblems(mail: OutgoingEmail, readFile?: (file: string) => string): string[];
export function holdSend(dataDir: string | undefined, emails: OutgoingEmail[], now?: number, gate?: 'hook' | 'tool'): string;
export function noteSent(dataDir: string | undefined, emails: OutgoingEmail[], now?: number, gate?: 'hook' | 'tool'): void;
