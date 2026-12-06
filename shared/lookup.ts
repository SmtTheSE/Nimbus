/**
 * Whether a request needs facts from the web. Most jobs (code, files, email, calendar, a task the
 * user described in full) don't: the bot works from what it has and what its tools return, and a web
 * search there only costs time. News, prices, weather, people, places and "latest" anything do.
 *
 *   needsLookup  true when the request asks for outside or recent facts
 *
 * Pure and deterministic: see tests/lookup.test.ts.
 */
const LOOKUP =
  /\b(?:news|headlines?|weather|forecast|temperature|prices?|pricing of|stocks?|shares? price|market|exchange rate|crypto|bitcoin|scores?|who won|election|latest|recent|current events|trending|research|look (?:it |this |that )?up|search (?:the web|online|for)|google|find out|competitors?|reviews|flights?|hotels?|restaurants?|near me|who is|who's|when did|when is|where is|how much (?:is|does|are)|what happened|release date|opening hours)\b/i;

/** "what's the weather in Hanoi" -> true; "fix the login bug in app.ts" -> false. */
export function needsLookup(prompt: unknown): boolean {
  return LOOKUP.test(String(prompt || ''));
}
