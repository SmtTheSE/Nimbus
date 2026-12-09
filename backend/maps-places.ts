import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport, StreamableHTTPError } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { CallToolResultSchema, type CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
  isUnspecifiedPlaceArea, PLACE_AREA_LIMIT, PLACE_QUERY_LIMIT,
  type PlaceSearchResult, type PlaceSource,
} from '../shared/places.ts';

const MAPS_MCP = 'https://mapstools.googleapis.com/mcp';
const SEARCH_TIMEOUT_MS = 20_000;
const SEARCH_LIMIT = 5;

const searchInput = z.object({
  query: z.string().trim().min(1).max(PLACE_QUERY_LIMIT),
  area: z.string().trim().min(1).max(PLACE_AREA_LIMIT),
});

const providerResult = z.object({
  summary: z.string().max(24_000).optional(),
  places: z.array(z.object({
    attribution: z.object({ title: z.string().max(800).optional(), url: z.string().max(4096).optional() }).optional(),
    googleMapsLinks: z.object({ placeUrl: z.string().max(4096).optional() }).optional(),
  })).max(SEARCH_LIMIT).optional(),
});

function mapsUrl(value?: string): string | undefined {
  if (!value) return;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return;
    if (url.hostname === 'maps.app.goo.gl') return value;
    if (url.hostname === 'maps.google.com' && (url.pathname === '/' || /^\/maps(?:\/|$)/.test(url.pathname))) return value;
    if ((url.hostname === 'www.google.com' || url.hostname === 'google.com') &&
        /^\/(?:maps(?:\/|$)|search$)/.test(url.pathname)) return value;
  } catch {
    // Bad links have no action in the result.
  }
}

function parseSearchResult(raw: unknown): PlaceSearchResult {
  const parsed = providerResult.safeParse(raw);
  if (!parsed.success || (!parsed.data.places && parsed.data.summary === undefined)) {
    return { ok: false, error: 'Google Maps returned an unreadable result. Try another search.' };
  }
  const sources: PlaceSource[] = [];
  for (const place of parsed.data.places ?? []) {
    const title = place.attribution?.title;
    const url = mapsUrl(place.attribution?.url);
    if (!title?.trim() || !url) {
      return { ok: false, error: 'Google Maps returned a place without a usable source link. Try a narrower search.' };
    }
    const placeUrl = mapsUrl(place.googleMapsLinks?.placeUrl);
    sources.push({ title, url, ...(placeUrl && placeUrl !== url ? { placeUrl } : {}) });
  }
  if (sources.length === 0) return { ok: true, summary: '', sources: [] };
  return { ok: true, summary: parsed.data.summary?.trim() ?? '', sources };
}

export async function findPlaces(
  input: unknown,
  apiKey: string | null,
  { fetcher = fetch, deadline = AbortSignal.timeout(SEARCH_TIMEOUT_MS) } = {},
): Promise<PlaceSearchResult> {
  const request = searchInput.safeParse(input);
  if (!request.success || isUnspecifiedPlaceArea(request.data.area)) {
    return { ok: false, error: 'Enter what to find and a specific city, neighborhood, or landmark.' };
  }
  if (!apiKey) return { ok: false, error: 'Set up Google Maps in Connected apps to search.' };

  const client = new Client({ name: 'Nimbus', version: '1' });
  let status: number | undefined;
  const transport = new StreamableHTTPClientTransport(new URL(MAPS_MCP), {
    requestInit: { headers: { 'X-Goog-Api-Key': apiKey } },
    reconnectionOptions: { maxRetries: 0, initialReconnectionDelay: 0, maxReconnectionDelay: 0, reconnectionDelayGrowFactor: 1 },
    fetch: async (url, options) => {
      const signal = options?.signal ? AbortSignal.any([deadline, options.signal]) : deadline;
      const response = await fetcher(url, { ...options, redirect: 'error', signal });
      if (!response.ok) status = response.status;
      return response;
    },
  });
  try {
    await client.connect(transport, { signal: deadline });
    const reply = await client.callTool({
      name: 'search_places',
      arguments: {
        textQuery: `${request.data.query} near ${request.data.area}`,
        pageSize: SEARCH_LIMIT,
        includeExtendedDetails: false,
      },
    }, CallToolResultSchema, { signal: deadline }) as CallToolResult;
    if (reply.isError) {
      return { ok: false, error: 'Google Maps could not complete the search. Check your Maps key, usage limit, and search area.' };
    }
    if (reply.structuredContent) return parseSearchResult(reply.structuredContent);
    const text = reply.content.find((part) => part.type === 'text')?.text;
    return parseSearchResult(typeof text === 'string' && text.length <= 100_000 ? JSON.parse(text) : null);
  } catch (err) {
    if (deadline.aborted) return { ok: false, error: 'Google Maps took too long. Try again.' };
    const code = err instanceof StreamableHTTPError ? err.code || status : status;
    if (code === 400 || code === 401 || code === 403) {
      return { ok: false, error: 'Google Maps rejected the request. Check your Maps key and enable Maps Experience agent tools.' };
    }
    if (code === 429) return { ok: false, error: 'Your Google Maps usage limit was reached. Try again later.' };
    if (err instanceof SyntaxError) return parseSearchResult(null);
    return { ok: false, error: 'Could not reach Google Maps. Check your connection and try again.' };
  } finally {
    await client.close().catch(() => {});
  }
}
