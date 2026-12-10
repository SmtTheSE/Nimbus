/**
 * Which connected apps a bot may use, changed for many bots at once (Settings → Connected apps → Give
 * apps to bots). A bot uses every connected app except the ones in `disabledIntegrationIds`; bots run
 * with an API key also have a list of servers made when the bot was added, so an app added later has
 * to be put on it. Approval settings and a bot's job scope are never touched here.
 */

/** One app as the bots know it: its integration ids, and its servers (one per signed-in account). */
export interface AppRef {
  integrationIds: string[];
  serverIds: string[];
}

export interface BotAppAccess {
  enabledServerIds?: string[];
  disabledIntegrationIds?: string[];
}

export const appIsOn = (bot: BotAppAccess, app: AppRef): boolean =>
  !app.integrationIds.some((id) => bot.disabledIntegrationIds?.includes(id));

/** The bot's app access with `apps` turned on or off, or null when nothing changes. */
export function withApps(bot: BotAppAccess, apps: readonly AppRef[], on: boolean): Required<BotAppAccess> | null {
  const off = new Set(bot.disabledIntegrationIds || []);
  const servers = new Set(bot.enabledServerIds || []);
  const before = [off.size, servers.size];
  for (const app of apps) {
    for (const id of app.integrationIds) on ? off.delete(id) : off.add(id);
    // An empty list already means every server: adding to it would take the others away
    if (on && servers.size) for (const id of app.serverIds) servers.add(id);
  }
  if (off.size === before[0] && servers.size === before[1]) return null;
  return { disabledIntegrationIds: [...off], enabledServerIds: [...servers] };
}

const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length < 200).slice(0, 200) : []);

/** The same, from the app window: anything that is not a list of plain ids is dropped. */
export function cleanAppRequest(raw: unknown): { botIds: string[]; apps: AppRef[]; on: boolean } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { botIds?: unknown; apps?: unknown; on?: unknown };
  const apps = (Array.isArray(r.apps) ? r.apps : []).slice(0, 200).map((a) => ({ integrationIds: ids(a?.integrationIds), serverIds: ids(a?.serverIds) }));
  return { botIds: ids(r.botIds), apps, on: r.on === true };
}
