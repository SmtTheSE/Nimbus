/**
 * Which bots may use which signed-in account. One list per account, chosen in Settings → Connected
 * apps: no list means every bot (bots added later too), an empty list means none.
 */
export type AccountBots = Record<string, string[]>;

export const googleKey = (email: string): string => `google:${email.trim().toLowerCase()}`;
/** A web app's account is a server of its own, so its key is the server's id. */
export const serverKey = (id: string): string => `mcp:${id}`;

/** `botId` null: nobody knows which bot is asking, so only what every bot may use is open. */
export function accountOpenTo(access: AccountBots | undefined, key: string, botId: string | null): boolean {
  const list = access && Object.hasOwn(access, key) ? access[key] : undefined;
  return !Array.isArray(list) || (botId !== null && list.includes(botId));
}

/** An app turned off for a bot: ids are "plugin:gmail", "agy:gmail", "mcp:figma" or the bare name. */
export function appIsOff(disabled: readonly string[] | undefined, ...names: string[]): boolean {
  const bare = (id: string): string => id.replace(/^(?:mcp|agy|plugin):/, '');
  const off = new Set((disabled || []).map(bare));
  return names.some((n) => off.has(bare(n)));
}

const GOOGLE_PROGRAMS = ['gmail', 'gdrive', 'gdocs', 'gsheets', 'gslides', 'gcalendar'];

/** The Google programs a shell command runs. */
export function googlePrograms(command: string): string[] {
  // Also Windows forms: gmail.exe, .\\gmail.exe, & 'C:\\…\\gmail.exe' (quoted, any case)
  return GOOGLE_PROGRAMS.filter((p) => new RegExp(`(?:^|[;&|(\`'"/\\\\]|\\s)${p}(?:\\.exe)?['"]?(?=\\s+(?:readonly|mutate|help|auth|--)|\\s*$)`, 'im').test(command));
}
