/**
 * Every bot checks the same mail, calendar and computer, so they find the same things. One finding is
 * raised once, by one bot, however the others word it. Pure; errs on the side of telling the user.
 */
export interface Raised {
  key: string;
  title: string;
}

/** Words any offer may use; they say nothing about what it is about. */
const COMMON = new Set(
  ('a an and any are at before by check draft fix for from get help in into investigate is it its look me my new now of on open or our prep prepare ready reminder remind review save see send set start the their this to today tomorrow up update updates waiting why with you your ' +
    'yes no want would like shall could should pending').split(' '),
);

/** Dates and commit ids change from day to day for the same matter; other numbers (PR 12, KAN-40) do not. */
const DATED = /^(?:20[23]\d|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\d*|\d{4}-?\d\d-?\d\d|(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40})$/;

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/\b(sign|top|log|set|check)[- ](up|in|out)\b/g, '$1$2')
    .replace(/\bmac ?os\b/g, 'mac')
    .replace(/['’]s\b/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !DATED.test(w));
}

/** The key without dates and commit ids: "ci:nimbus-main-9314f6c" and "ci:nimbus-main" are one matter. */
export function steadyKey(key: string): string {
  const [kind, ...rest] = key.toLowerCase().split(':');
  const name = words(rest.join(':').replace(/20\d\d-\d\d-\d\d/g, '')).join('-');
  return name ? `${kind}:${name}` : key.toLowerCase();
}

export function sameFinding(a: Raised, b: Raised): boolean {
  if (steadyKey(a.key) === steadyKey(b.key)) return true;
  const about = (r: Raised) => new Set(words(r.title).filter((w) => !COMMON.has(w)));
  const x = about(a);
  const y = about(b);
  // Different numbers are different things: invoice 2041 is not invoice 2042
  const numbers = (s: Set<string>) => [...s].filter((w) => /^\d+$/.test(w)).sort().join();
  if (numbers(x) && numbers(y) && numbers(x) !== numbers(y)) return false;
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared >= 3 && shared / Math.min(x.size, y.size) >= 0.75;
}
