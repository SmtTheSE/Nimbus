/** Imperative verbs and their progress form ("Find" -> "Finding"), for live progress lines. */
/** Imperative verb -> progress form. Irregular or doubled ones are listed; the rest add -ing. */
export const ING: Record<string, string> = {
  make: 'Making', write: 'Writing', create: 'Creating', fix: 'Fixing', set: 'Setting', get: 'Getting', put: 'Putting',
  run: 'Running', plan: 'Planning', shop: 'Shopping', stop: 'Stopping', ship: 'Shipping', map: 'Mapping', log: 'Logging',
  move: 'Moving', remove: 'Removing', delete: 'Deleting', save: 'Saving', share: 'Sharing', use: 'Using', type: 'Typing',
  close: 'Closing', compare: 'Comparing', schedule: 'Scheduling', organize: 'Organizing', organise: 'Organising',
  prepare: 'Preparing', update: 'Updating', change: 'Changing', merge: 'Merging', translate: 'Translating',
  summarize: 'Summarizing', summarise: 'Summarising', analyze: 'Analyzing', analyse: 'Analysing', debug: 'Debugging',
  rename: 'Renaming', resize: 'Resizing', compose: 'Composing', reply: 'Replying', tidy: 'Tidying', clean: 'Cleaning',
  draft: 'Drafting', email: 'Emailing', text: 'Texting', call: 'Calling', book: 'Booking', order: 'Ordering', pay: 'Paying',
};
export const VERBS = new Set([
  ...Object.keys(ING), 'find', 'check', 'search', 'look', 'read', 'open', 'build', 'add', 'send', 'install', 'download', 'upload',
  'research', 'review', 'test', 'deploy', 'push', 'pull', 'commit', 'convert', 'explain', 'list', 'show', 'show', 'tell', 'help',
  'turn', 'play', 'start', 'remind', 'track', 'watch', 'record', 'clean', 'sort', 'count', 'calculate', 'draw', 'design',
  'refactor', 'implement', 'learn', 'teach', 'export', 'import', 'print', 'copy', 'paste', 'edit', 'sign', 'respond', 'follow',
  'go', 'do', 'keep', 'find', 'reorganize', 'investigate', 'improve', 'stage', 'verify', 'compile', 'locate', 'inspect',
  'query', 'fetch', 'archive', 'label', 'scan', 'gather', 'collect', 'confirm', 'load', 'fill', 'attach', 'reply',
]);

export function ingOf(verb: string): string {
  const v = verb.toLowerCase();
  if (ING[v]) return ING[v];
  const stem = v.endsWith('ie') ? `${v.slice(0, -2)}y` : v.endsWith('e') && !v.endsWith('ee') ? v.slice(0, -1) : v;
  return `${stem[0].toUpperCase()}${stem.slice(1)}ing`;
}
