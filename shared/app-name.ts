/**
 * Whether the text after "open", "launch" or "quit" names a desktop app ("Notes", "Visual Studio
 * Code") rather than a job ("a pull request from my branch", "issue 9"). Only app names take the
 * instant shortcut; everything else goes to the bot, which can do the job.
 *
 * Pure and deterministic: see tests/app-name.test.ts.
 */
const LEADING = /^(?:a|an|the|my|our|your|this|that|these|those|it|its|his|her|their|some|all|every|new|another)\b/i;
const LINKING = /\b(?:from|to|for|with|about|into|onto|on|in|at|of|and|then|so|that|which)\b/i;
const WORK = /\b(?:pull requests?|prs?|issues?|tickets?|branch(?:es)?|commits?|repos?|repository|merge|draft|invoice|report|thread|conversation)\b/i;

export function looksLikeAppName(target: unknown): boolean {
  const t = String(target || '').trim().replace(/[.!?]+$/, '');
  if (!t || t.length > 40) return false;
  const words = t.split(/\s+/);
  if (words.length > 4) return false;
  return !LEADING.test(t) && !LINKING.test(t) && !WORK.test(t) && !/#?\d+$/.test(t);
}
