/**
 * Finished-job count and alert while you are away from Nimbus: the number on the Dock icon and next
 * to the menu-bar cloud, and the words of the "job done" alert. Pure: see tests/done-badge.test.ts.
 */

/** What the badge shows: nothing at zero, the count, or "99+". */
export function badgeLabel(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '';
  return count > 99 ? '99+' : String(Math.floor(count));
}

/** The first plain line of a reply, without markdown, links or extra spaces, cut to `max`. */
export function plainPreview(text: string, max = 140): string {
  const line = String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'a link')
    .replace(/[#`*_>]/g, '')
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean) || '';
  const flat = line.replace(/\s+/g, ' ');
  return flat.length > max ? `${flat.slice(0, max - 1).replace(/\s+\S*$/, '')}…` : flat;
}

/** The alert for a job that ended while you were away, titled with the bot that did it. */
export function doneAlert(input: { botName?: string | null; reply?: string | null; failed?: boolean }): { title: string; body: string } {
  const name = (input.botName || '').trim() || 'Nimbus';
  if (input.failed) return { title: `${name} couldn't finish`, body: 'Open Nimbus to see what happened.' };
  return { title: `${name} finished`, body: plainPreview(input.reply || '') || 'Your job is done.' };
}
