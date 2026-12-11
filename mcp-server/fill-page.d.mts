export interface PageJob {
  do: 'look' | 'login' | 'values' | 'clear';
  host: string;
  values?: Record<string, string>;
  /** Page labels and what to fill in for each. */
  fields?: [string, string][];
}
export interface Look {
  url: string;
  host: string;
  ready: string;
  pass: boolean;
  /** Asks for a new password: a sign-up page rather than a login. */
  signUp: boolean;
  code: boolean;
  user: boolean;
  human: boolean;
  filled: number;
  /** Labels not found on the page. */
  missing?: string[];
}
export function inPage(job: PageJob): Look;
