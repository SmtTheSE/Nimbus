import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findPlaces } from '../backend/maps-places.ts';
import { placeSearchFromPrompt } from '../shared/places.ts';

const fakeKey = 'fake-a9-key-for-MCP-test-only';
const query = { query: 'quiet cafés open after 8 pm', area: 'Bến Thành Market' };
const sample = {
  summary: 'The listing for Night Café shows closing at 10 pm [0].',
  places: [{
    attribution: { title: 'Night Café – Google Maps', url: 'https://www.google.com/maps?cid=42' },
    googleMapsLinks: { placeUrl: 'https://maps.google.com/?cid=42' },
  }],
};

function mockMaps(result: Record<string, unknown> | Response) {
  const calls: unknown[] = [];
  const fetcher: typeof fetch = async (url, options) => {
    assert.equal(String(url), 'https://mapstools.googleapis.com/mcp');
    assert.equal(new Headers(options?.headers).get('X-Goog-Api-Key'), fakeKey);
    assert.equal(options?.redirect, 'error');
    if (options?.method === 'GET') return new Response(null, { status: 405 });
    const request = JSON.parse(String(options?.body));
    if (request.method === 'initialize') {
      return Response.json({
        jsonrpc: '2.0',
        id: request.id,
        result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'maps', version: '1' } },
      });
    }
    if (request.method === 'notifications/initialized') return new Response(null, { status: 202 });
    assert.equal(request.method, 'tools/call');
    calls.push(request.params);
    if (result instanceof Response) return result;
    return Response.json({ jsonrpc: '2.0', id: request.id, result });
  };
  return { calls, fetcher };
}

test('Find Places opens only for explicit searches and requests an anchor when near me is ambiguous', () => {
  assert.deepEqual(placeSearchFromPrompt('/places quiet cafés near Bến Thành Market'), {
    query: 'quiet cafés', area: 'Bến Thành Market',
  });
  assert.deepEqual(placeSearchFromPrompt('Find a quiet café near Bến Thành Market that’s open after 8 pm'), {
    query: 'a quiet café that’s open after 8 pm', area: 'Bến Thành Market',
  });
  assert.deepEqual(placeSearchFromPrompt('Where can I find cafés near me?'), { query: 'cafés', area: '' });
  assert.deepEqual(placeSearchFromPrompt('Find the nearest pharmacy'), { query: 'the nearest pharmacy', area: '' });
  assert.deepEqual(placeSearchFromPrompt('/places'), { query: '', area: '' });
  assert.equal(placeSearchFromPrompt('Find my restaurant receipt in Gmail'), null);
  assert.equal(placeSearchFromPrompt('Find cafés near the market and then book one'), null);
  assert.equal(placeSearchFromPrompt('Write a guide to restaurants in Hanoi'), null);
});

test('one submitted search uses the current Google MCP schema and retains source links', async () => {
  const { calls, fetcher } = mockMaps({ content: [{ type: 'text', text: JSON.stringify(sample) }] });
  const result = await findPlaces(query, fakeKey, { fetcher });
  assert.deepEqual(calls, [{
    name: 'search_places',
    arguments: { textQuery: 'quiet cafés open after 8 pm near Bến Thành Market', pageSize: 5, includeExtendedDetails: false },
  }]);
  assert.deepEqual(result, {
    ok: true,
    summary: sample.summary,
    sources: [{ title: 'Night Café – Google Maps', url: 'https://www.google.com/maps?cid=42', placeUrl: 'https://maps.google.com/?cid=42' }],
  });
});

test('unconfigured and underspecified searches send no network request', async () => {
  const fetcher: typeof fetch = async () => assert.fail('should never make a request');
  assert.deepEqual(await findPlaces(query, null, { fetcher }), {
    ok: false, error: 'Set up Google Maps in Connected apps to search.',
  });
  assert.equal((await findPlaces({ ...query, area: 'me' }, fakeKey, { fetcher })).ok, false);
});

test('MCP errors do not expose credentials or produce unverified results', async () => {
  const { calls, fetcher } = mockMaps(new Response(fakeKey, { status: 429 }));
  assert.deepEqual(await findPlaces(query, fakeKey, { fetcher }), {
    ok: false, error: 'Your Google Maps usage limit was reached. Try again later.',
  });
  assert.equal(calls.length, 1);
  const unsafe = mockMaps({ content: [{ type: 'text', text: JSON.stringify({
    ...sample,
    places: [{ attribution: { title: 'Unverified place', url: 'https://www.google.com.attacker.test/maps' } }],
  }) }] });
  assert.equal((await findPlaces(query, fakeKey, unsafe)).ok, false);
});

test('empty place results stay empty and pending requests time out', async () => {
  const empty = mockMaps({ structuredContent: { places: [] }, content: [] });
  assert.deepEqual(await findPlaces(query, fakeKey, empty), { ok: true, summary: '', sources: [] });

  const controller = new AbortController();
  const { fetcher } = mockMaps({ content: [] });
  const pending: typeof fetch = async (url, options) => {
    if (options?.body && JSON.parse(String(options.body)).method === 'tools/call') {
      controller.abort();
      throw controller.signal.reason;
    }
    return fetcher(url, options);
  };
  assert.deepEqual(await findPlaces(query, fakeKey, { fetcher: pending, deadline: controller.signal }), {
    ok: false, error: 'Google Maps took too long. Try again.',
  });
});
