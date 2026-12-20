/**
 * Replies written before Nimbus checked such things itself can end with a warning that it "could not
 * check" a step that had in fact worked. Those are not shown; a warning about something found wrong is.
 */
export function withoutUncheckedNote(reply: string): string {
  const m = /\n*⚠️ Not confirmed:\n((?:[ \t]*[-•*] [^\n]*\n)+)Check it before you count on it\.\s*$/.exec(reply);
  if (!m) return reply;
  const lines = m[1].trim().split('\n');
  return lines.every((l) => /could not be (?:checked|read back)/.test(l)) ? reply.slice(0, m.index).trimEnd() : reply;
}
