export interface PlaceSearchInput {
  query: string;
  area: string;
}

export interface PlaceSource {
  title: string;
  url: string;
  placeUrl?: string;
}

export type PlaceSearchResult =
  | { ok: true; summary: string; sources: PlaceSource[] }
  | { ok: false; error: string };

export interface MapsKeyStatus {
  configured: boolean;
  available: boolean;
  error?: string;
}

export const PLACE_QUERY_LIMIT = 280;
export const PLACE_AREA_LIMIT = 160;

const SEARCH_REQUEST = /^(?:please\s+)?(?:find(?: me)?|show me|where can i find|where (?:is|are))\s+/i;
const PLACE_CATEGORY = /\b(?:cafe|cafes|coffee shops?|restaurants?|pharmac(?:y|ies)|parks?|libraries|library|hotels?|museums?|baker(?:y|ies)|stores?|shops?|stations?|gyms?)\b|cafés?/iu;
const NON_PLACE_TASK = /\b(?:receipts?|invoices?|emails?|files?|attachments?|calendar|inbox|gmail|google drive|google docs|slack|then)\b/i;
const NEAR_ME = /\b(?:near me|nearby|near my location|around me|closest to me)\b/i;

export function isUnspecifiedPlaceArea(value: string): boolean {
  return /^(?:me|here|nearby|my (?:current )?location|current location)[.!?]*$/i.test(value.trim()) || NEAR_ME.test(value);
}

/** Offer the form for explicit /places commands and short, unambiguous discovery requests. */
export function placeSearchFromPrompt(prompt: string): PlaceSearchInput | null {
  const text = prompt.trim();
  const command = /^\/places(?:\s+|$)/i.exec(text);
  const request = SEARCH_REQUEST.exec(text);
  if (!command && (!request || !PLACE_CATEGORY.test(text) || NON_PLACE_TASK.test(text) || /[\r\n]/.test(text) ||
    !/\b(?:near|nearby|around|in|closest|nearest)\b/i.test(text))) return null;

  const search = text.slice((command ?? request)?.[0].length ?? 0).trim();
  const location = /\s+(?:near|around|in)\s+(.+?)(\s+(?:that(?:['’]s| is| are)|open(?:ing)?|with)\b.+)?[?]?$/i.exec(search);
  if (location) {
    const area = location[1].trim().replace(/[?]$/, '');
    const query = search.slice(0, location.index) + (location[2] || '');
    return { query, area: isUnspecifiedPlaceArea(area) ? '' : area };
  }
  return { query: search.replace(NEAR_ME, '').replace(/\s+/g, ' ').trim(), area: '' };
}
