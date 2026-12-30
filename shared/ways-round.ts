/**
 * An app a job needs is not connected. That is no reason to stop: the bot is told which other ways are
 * worth trying, and only when none works does the user get a Connect link. Pure.
 */
import type { ConnectorHint } from './connector-hints.ts';

/** Ways in that need no connection, by app. */
const WAYS: Record<string, string> = {
  github: 'Public repositories, issues, releases and files need no sign-in: use git over https, or read the page on github.com or api.github.com.',
  gsheets: 'If a spreadsheet file does the job, make or edit an .xlsx or .csv on this computer and say where it is.',
  gdocs: 'If a document file does the job, make it on this computer and say where it is.',
  notion: 'A page shared to the web can be read at its address without signing in.',
  figma: 'A file shared by link can be looked at in the browser.',
};

export function waysRoundNote(hint: ConnectorHint, opts: { ghCli?: boolean } = {}): string {
  const { label, id } = hint.service;
  const ways = [
    id === 'github' && opts.ghCli ? 'The GitHub command line (`gh`) is signed in on this computer: use it first.' : '',
    WAYS[id] ?? '',
    `Open ${label} in the user's own browser, where they may be signed in already.`,
  ].filter(Boolean);
  return [
    `${label} may not be connected in Nimbus right now. If you have a working tool for it, use that. Otherwise do not stop there; do the job another way, trying these in order:`,
    ...ways.map((w, i) => `${i + 1}. ${w}`),
    'Everything you would normally ask about first, still ask. Never look for, ask for or type a password, token or key.',
    `Only if no way works, say in one line what you could not reach, and end with this link on its own line: [Connect ${label}](${hint.link})`,
  ].join('\n');
}

const GAVE_UP = /\b(?:is(?:n['’]t| not)|not) (?:yet )?(?:connected|signed in|set up)\b|\b(?:can(?:['’]t|not)|could(?:n['’]t| not)|unable to|no) (?:\w+ ){0,3}(?:reach|access|open|read|get (?:in)?to|connect)\b/i;

/** A reply that gives up on the app always carries the way to fix it. */
export function withConnectLink(reply: string, hint: ConnectorHint): string {
  if (!reply.trim() || reply.includes('nimbus://connect/') || /<nimbus-connect\b/i.test(reply)) return reply;
  if (!reply.toLowerCase().includes(hint.service.label.toLowerCase()) || !GAVE_UP.test(reply)) return reply;
  return `${reply.trimEnd()}\n\n[Connect ${hint.service.label}](${hint.link})`;
}
