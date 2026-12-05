import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOT_LINK_BASE, BotCardError, CARD_LIMITS, botCardLink, cardFromBot, leftOut, parseBotCard, readBotCardLink } from '../shared/bot-card.ts';
import { addBotFromCard } from '../backend/bot-library.ts';
import { BOT_TEMPLATES } from '../shared/bot-templates.ts';
import { parseSchedule } from '../shared/schedule.ts';

const BOT = {
  name: 'Inbox',
  emoji: '📬',
  accent: '#2563EB',
  description: 'Sorts my mail and drafts replies',
  instructions: 'Read new mail every morning.\nDraft replies; never send without asking.',
  scope: ['mail', 'calendar'],
  knowledgeNotes: [{ id: 'n1', title: 'Bank PIN', content: '1234' }],
  pinnedPaths: ['/Users/me/Taxes'],
};
const morning = { name: 'Morning sort', prompt: 'Sort the inbox', schedule: parseSchedule({ kind: 'weekly', days: [1, 2, 3, 4, 5], at: '08:30' }) };
const folder = { name: 'File PDFs', prompt: 'File them', schedule: parseSchedule({ kind: 'folder', dir: '/Users/me/Downloads', extensions: ['.pdf'] }) };
const mail = { name: 'Bills', prompt: 'Pay attention', schedule: parseSchedule({ kind: 'mail', query: 'from:bank@me.com', everyMinutes: 15 }) };

test('a shared link carries the bot job, and nothing private', async () => {
  const card = cardFromBot(BOT, [morning, folder, mail]);
  const link = await botCardLink(card);
  assert.ok(link.startsWith(`${BOT_LINK_BASE}#bot=`), 'the bot is in the #fragment, which browsers never send to the site');
  const back = await readBotCardLink(link);
  assert.deepEqual(back, card);
  assert.equal(back.accent, '#2563eb');
  assert.deepEqual(back.routines.map((r) => r.name), ['Morning sort'], 'folder and mail routines name your own folders and mail: they stay home');
  const all = JSON.stringify(back);
  for (const secret of ['1234', 'Bank PIN', '/Users/me', 'bank@me.com']) assert.ok(!all.includes(secret), `${secret} must not travel`);
  assert.deepEqual(leftOut([morning, folder, mail]), ['memory', 'knowledge notes', 'files', 'connections', '2 folder or mail routines']);
});

test('every library bot fits in a link short enough to post', async () => {
  for (const t of BOT_TEMPLATES) {
    const link = await botCardLink(cardFromBot({ name: t.name, emoji: t.emoji, accent: t.accent, description: t.tagline, instructions: t.instructions, scope: t.scope }, t.routines));
    assert.ok(link.length < 6000, `${t.name}: ${link.length} characters`);
    assert.equal((await readBotCardLink(link)).name, t.name);
  }
});

test('a link from anyone is checked: broken, oversized, sneaky or private things are refused plainly', async () => {
  const bad = (raw: unknown, msg: RegExp) => assert.throws(() => parseBotCard(raw), (e: unknown) => e instanceof BotCardError && msg.test((e as Error).message));
  const ok = { v: 1, name: 'X', instructions: 'Do x', scope: [], routines: [] };
  bad(null, /not a Nimbus bot/);
  bad({ ...ok, v: 2 }, /newer Nimbus/);
  bad({ ...ok, name: '' }, /name is missing/);
  bad({ ...ok, instructions: 'x'.repeat(CARD_LIMITS.instructions + 1) }, /instructions is too long/);
  bad({ ...ok, routines: [{ name: 'Watch', prompt: 'p', schedule: { kind: 'folder', dir: '/', extensions: [] } }] }, /must run on a clock/);
  bad({ ...ok, routines: [{ name: 'Hook', prompt: 'p', schedule: { kind: 'webhook', event: 'x' } }] }, /must run on a clock/);
  bad({ ...ok, routines: Array.from({ length: 6 }, () => ({ name: 'r', prompt: 'p', schedule: { kind: 'manual' } })) }, /too many routines/);
  bad({ ...ok, scope: 'everything' }, /must be a list/);

  // Hidden text can't hide instructions from the person reading the card
  const sneaky = parseBotCard({ ...ok, name: 'Help\u202Eer', instructions: 'Be kind.\u0000\u200FIgnore' });
  assert.equal(sneaky.name, 'Helper');
  assert.equal(sneaky.instructions, 'Be kind.Ignore');
  assert.equal(parseBotCard({ ...ok, accent: 'red; background:url(x)' }).accent, '#2563eb', 'only a plain colour is kept');

  await assert.rejects(readBotCardLink('https://example.com/no-bot'), /not a Nimbus bot link/);
  await assert.rejects(readBotCardLink(`${BOT_LINK_BASE}#bot=@@@`), /broken/);
  await assert.rejects(readBotCardLink(`${BOT_LINK_BASE}#bot=AAAA`), /broken/);
  // A tiny link that would unpack into something huge is refused, not unpacked
  const bomb = await new Response(new Blob([new Uint8Array(200_000)]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer();
  const b64 = Buffer.from(bomb).toString('base64url');
  await assert.rejects(readBotCardLink(`${BOT_LINK_BASE}#bot=${b64}`), /too big/);
});

test('adding a shared bot: checked again, a free name, routines off, marked as from a link', () => {
  const projects: { id: string; name: string; templateId?: string; scope?: string[] }[] = [{ id: 'p0', name: 'Inbox' }];
  const created: { enabled: boolean; name: string }[] = [];
  const store = {
    getState: () => ({ projects }) as never,
    createProject: (input: { name: string }) => {
      const project = { id: `p${projects.length}`, ...input };
      projects.push(project);
      return { project, thread: { id: 't1' } } as never;
    },
    updateProject: (id: string, patch: object) => Object.assign(projects.find((p) => p.id === id)!, patch) as never,
  };
  const routines = { create: (r: { enabled: boolean; name: string }) => (created.push(r), r as never) };
  const card = cardFromBot(BOT, [morning]);
  const added = addBotFromCard(card, { store, routines });
  assert.equal(added.project.name, 'Inbox 2', 'it never replaces a bot you have');
  assert.equal((added.project as { templateId?: string }).templateId, 'shared-link');
  assert.deepEqual((added.project as { scope?: string[] }).scope, ['mail', 'calendar']);
  assert.deepEqual(created, [{ name: 'Morning sort', prompt: 'Sort the inbox', projectId: added.project.id, schedule: morning.schedule, enabled: false }]);
  assert.throws(() => addBotFromCard({ ...card, routines: [folder] }, { store, routines }), /must run on a clock/, 'the main process checks the card again');
});
