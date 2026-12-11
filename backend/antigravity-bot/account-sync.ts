import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * The Google account another Antigravity session on this computer signed in with, from the log it keeps.
 * The engine reads its sign-in only when it starts, so this is how Nimbus learns that the user switched.
 */
export async function signedInElsewhere(cliHome: string, { since, ownPid }: { since: number; ownPid: number | null }): Promise<{ email: string; key: string } | null> {
  const dir = path.join(cliHome, 'log');
  const names = (await fs.readdir(dir).catch((): string[] => [])).filter((n) => n.endsWith('.log') && !n.endsWith(`-${ownPid}.log`));
  const recent: { name: string; at: number }[] = [];
  for (const name of names) {
    const st = await fs.lstat(path.join(dir, name)).catch(() => null); // "cli.log" only points at one of the others
    if (st?.isFile() && st.mtimeMs > since && st.size < 20_000_000) recent.push({ name, at: st.mtimeMs });
  }
  for (const { name } of recent.sort((a, b) => b.at - a.at)) {
    const text = await fs.readFile(path.join(dir, name), 'utf8').catch(() => '');
    const last = [...text.matchAll(/OAuth: authenticated successfully as ([^\s,]+@[^\s,]+)/g)].at(-1);
    if (last) return { email: last[1].toLowerCase(), key: `${name} ${last[1].toLowerCase()}` };
  }
  return null;
}
