/** What the user gave one bot to keep: notes, links, files and folders. Told to it on every engine. Pure. */
export interface Knowledge {
  knowledgeNotes?: { title: string; content: string }[];
  pinnedPaths?: string[];
}

export const MAX_NOTE = 2000;
/** All notes of one bot together: they go with every message. */
export const MAX_NOTES = 6000;
export const MAX_PATHS = 20;

export function knowledgeNote(k: Knowledge): string {
  const notes = (k.knowledgeNotes ?? []).filter((n) => n.content?.trim());
  const paths = (k.pinnedPaths ?? []).filter((p) => p?.trim());
  if (!notes.length && !paths.length) return '';
  let room = MAX_NOTES;
  const lines = notes.map((n) => {
    const content = n.content.trim().slice(0, Math.max(0, room));
    room -= content.length;
    if (!content) return `- ${n.title} (too long to send; ask the user for it when it matters)`;
    return n.title && !content.startsWith(n.title.replace(/…$/, '')) ? `- ${n.title}: ${content}` : `- ${content}`;
  });
  return [
    '<knowledge>',
    'The user gave you these to keep. Use them when they bear on the job, before searching elsewhere. Open a file, folder or link when its content matters; do not guess what is in it.',
    ...lines,
    ...paths.slice(0, MAX_PATHS).map((p) => `- On this computer: ${p}`),
    '</knowledge>',
  ].join('\n');
}

/** What one line typed into "Keep" is: a path on this computer, or a note (links are notes). */
export function readKept(raw: string): { path: string } | { title: string; content: string } | null {
  const text = raw.trim();
  if (!text) return null;
  if (!text.includes('\n') && /^(?:~?\/|[a-z]:\\|\\\\)\S/i.test(text)) return { path: text };
  const line = text.split('\n')[0].trim();
  return { title: line.length > 60 ? `${line.slice(0, 59).trimEnd()}…` : line, content: text.slice(0, MAX_NOTE) };
}
