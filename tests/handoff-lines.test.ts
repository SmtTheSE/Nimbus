import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handoffLines, handoffStatus, splitMentions, resolveUnifiedBotStream } from '../src/lib/handoffLines.ts';
import { withoutHandoffs } from '../backend/orchestrator.ts';
import type { Handoff } from '../src/types.ts';

const m = (id: string, to: string, event: string, extra = {}, content = '') => ({ id, role: 'assistant', content, handoff: { id: to, event, from: 'A', to, otherThreadId: 't', ...extra } }) as never;
const say = (id: string, role = 'assistant') => ({ id, role, content: 'hi' }) as never;

test('one line says who was messaged, above the reply that asked; "still working" needs none', () => {
  const r = handoffLines([say('u', 'user'), say('r'), m('1', 'J', 'sent'), m('2', 'D', 'sent'), m('3', 'J', 'waiting', {}, 'J is still working on it in the background.')]);
  assert.deepEqual(r.lines.get('r')!.map((l) => [l.kind, l.notes.map((n) => n.to)]), [['sent', ['J', 'D']]]);
  assert.deepEqual([...r.hidden], ['1', '2', '3']);
  assert.deepEqual([...r.names.get('r')!], ['J', 'D']);
});

test('an answer is one line, and the bot tells it; answers together share the line', () => {
  const r = handoffLines([say('r'), m('1', 'J', 'reply', { relay: 'done' }), m('2', 'D', 'reply', { relay: 'done' }), say('x'), m('3', 'J', 'sent')]);
  assert.deepEqual(r.lines.get('1')!.map((l) => [l.kind, l.notes.length]), [['from', 2]]);
  assert.ok(r.alone.has('1') && r.hidden.has('2'));
  assert.deepEqual([...r.names.get('x')!], ['J', 'D']);
  assert.equal(r.lines.get('x')![0].kind, 'sent');
});

test('an answer nobody passed on stays whole, and a message you sent yourself has its line below it', () => {
  const r = handoffLines([say('u', 'user'), m('1', 'J', 'sent'), m('2', 'J', 'reply')]);
  assert.ok(r.alone.has('1'));
  assert.ok(!r.hidden.has('2') && !r.alone.has('2'));
});

test('a unified chat groups receipts only within the thread that sent them', () => {
  const threadIds = new Map([['other-reply', 'b'], ['sent1', 'a'], ['sent2', 'b']]);
  const r = handoffLines([say('other-reply'), m('sent1', 'J', 'sent'), m('sent2', 'J', 'sent')], threadIds);
  assert.ok(r.alone.has('sent1') && r.alone.has('sent2'));
  assert.equal(r.lines.has('other-reply'), false);
});

test('a handoff status distinguishes background work, approval, and a real result', () => {
  const createdAt = new Date().toISOString();
  const handoff: Handoff = {
    id: 'h', initiator: 'user', fromProjectId: 'a', toProjectId: 'b', fromThreadId: 'ta', toThreadId: 'tb',
    task: 'Check the draft', chain: ['a', 'b'], status: 'waiting', waitingOn: 'background', reason: null,
    result: null, jobId: null, createdAt, finishedAt: null,
  };
  assert.equal(handoffStatus(handoff)?.label, 'Working in background');
  assert.equal(handoffStatus(handoff, undefined, false, Date.parse(createdAt) + 7 * 60 * 60 * 1000)?.label, 'Awaiting an update');
  assert.equal(handoffStatus({ ...handoff, waitingOn: 'approval' })?.label, 'Needs your approval');
  assert.equal(handoffStatus({ ...handoff, waitingOn: 'approval' }, undefined, true)?.label, 'Working');
  assert.equal(handoffStatus({ ...handoff, status: 'done' }), undefined);
  assert.equal(handoffStatus({ ...handoff, status: 'done', result: 'Draft checked.' })?.label, 'Replied');
});

test('names become bots: with @ always, bare only where the message is about that bot', () => {
  const bots = ['Video', 'Video Editor', 'Deal'];
  const split = (s: string, about: string[] = []) => splitMentions(s, bots, new Set(about)).map((p) => ('bot' in p ? `[${p.bot}]` : p.text)).join('');
  assert.equal(split('Ask @video editor, then @Deal.'), 'Ask [Video Editor], then [Deal].');
  assert.equal(split('A deal is a Deal.'), 'A deal is a Deal.');
  assert.equal(split("A deal from Deal's desk", ['Deal']), "A deal from [Deal]'s desk");
  assert.equal(split('me@Deal.com Dealers', ['Deal']), 'me@Deal.com Dealers');
});

test('what is meant for another bot never shows while a reply is written', () => {
  assert.equal(withoutHandoffs('On it.\n\n<handoff to="J">make'), 'On it.');
  assert.equal(withoutHandoffs('On it.\n\n<hand'), 'On it.');
  assert.equal(withoutHandoffs('3 < 4 and <b>'), '3 < 4 and <b>');
});

test('unified single-stream merges helper handoff messages chronologically and surfaces live handoff runs', () => {
  const intro = { id: 'm1', role: 'assistant', content: 'Hi I am Orpheus', createdAt: '2026-12-18T08:00:00Z' } as never;
  const handoffReq = { id: 'm2', role: 'user', content: '<task>\nLook up Dune\n</task>', createdAt: '2026-12-18T08:05:00Z', handoff: { id: 'h1', event: 'received', from: 'Atlas', to: 'Orpheus', otherThreadId: 't-atlas' } } as never;
  const handoffReply = { id: 'm3', role: 'assistant', content: 'Audience score is 92%.', createdAt: '2026-12-18T08:05:20Z' } as never;
  const primary = { id: 't-primary', messages: [intro], updatedAt: '2026-12-18T08:00:00Z' };
  const handoffThread = { id: 't-handoff', handoffId: 'h1', messages: [handoffReq, handoffReply], updatedAt: '2026-12-18T08:05:20Z' };

  const unified = resolveUnifiedBotStream({
    singleStreamMode: true,
    activeThread: primary,
    primaryThreadId: primary.id,
    botThreads: [primary, handoffThread],
    isThreadRunning: (id) => id === 't-handoff',
  });
  assert.deepEqual(unified.messages.map((x) => x.id), ['m1', 'm2', 'm3']);
  assert.equal(unified.liveThreadId, 't-handoff');
  assert.equal(unified.isHandoffLive, true);

  // Multi-thread mode stays isolated to the active thread
  const multi = resolveUnifiedBotStream({
    singleStreamMode: false,
    activeThread: primary,
    primaryThreadId: primary.id,
    botThreads: [primary, handoffThread],
    isThreadRunning: (id) => id === 't-handoff',
  });
  assert.deepEqual(multi.messages.map((x) => x.id), ['m1']);
  assert.equal(multi.liveThreadId, 't-primary');
  assert.equal(multi.isHandoffLive, false);
});

test('simulation: approving MCP tool on a unified handoff thread routes to the handoff thread and preserves context', () => {
  const intro = { id: 'm1', role: 'assistant', content: 'Hi I am Orpheus', createdAt: '2026-12-18T08:00:00Z' } as never;
  const handoffReq = {
    id: 'm2',
    role: 'user',
    content: '<task>\nLook up Dune Part Three audience score\n</task>',
    createdAt: '2026-12-18T08:05:00Z',
    handoff: { id: 'h1', event: 'received', from: 'Atlas', to: 'Orpheus', otherThreadId: 't-atlas' },
  } as never;
  const approvalMsg = {
    id: 'm3',
    role: 'assistant',
    content: 'Reply yes for this time, always for this action from now on, or no to stop.',
    createdAt: '2026-12-18T08:05:10Z',
    orchestration: {
      antigravity: {
        approval: { action: 'mcp', description: 'MCP Tool list_pages', target: 'chrome-devtools/list_pages', reason: 'Needs approval' },
      },
    },
  } as never;

  const primary = { id: 't-orpheus-primary', messages: [intro], updatedAt: '2026-12-18T08:00:00Z' };
  const handoffThread = { id: 't-orpheus-handoff', handoffId: 'h1', messages: [handoffReq, approvalMsg], updatedAt: '2026-12-18T08:05:10Z' };

  // 1. User clicks Orpheus in sidebar (primary thread active) while handoff thread is waiting for MCP tool approval
  const waitingView = resolveUnifiedBotStream({
    singleStreamMode: true,
    activeThread: primary,
    primaryThreadId: primary.id,
    botThreads: [primary, handoffThread],
    isThreadRunning: () => false,
  });

  // Both clicking "Always allow" on ApprovalCard AND typing "always" in composer must target the handoff thread
  assert.equal(waitingView.messageThreadIds.get('m1'), 't-orpheus-primary');
  assert.equal(waitingView.messageThreadIds.get('m3'), 't-orpheus-handoff');
  assert.equal(waitingView.replyTargetThreadId, 't-orpheus-handoff');

  // 2. Simulate user clicking "Always allow" -> delivered to t-orpheus-handoff -> Orpheus finishes with full context
  const userApprove = { id: 'm4', role: 'user', content: 'Always allow', createdAt: '2026-12-18T08:05:15Z' } as never;
  const finalReply = { id: 'm5', role: 'assistant', content: 'Dune Part Three audience score is 94%.', createdAt: '2026-12-18T08:05:25Z' } as never;
  const completedHandoff = { ...handoffThread, messages: [handoffReq, approvalMsg, userApprove, finalReply], updatedAt: '2026-12-18T08:05:25Z' };

  const doneView = resolveUnifiedBotStream({
    singleStreamMode: true,
    activeThread: primary,
    primaryThreadId: primary.id,
    botThreads: [primary, completedHandoff],
    isThreadRunning: () => false,
  });

  // Once the approval is answered and final reply lands, subsequent user messages go back to primary thread
  assert.deepEqual(doneView.messages.map((x) => x.id), ['m1', 'm2', 'm3', 'm4', 'm5']);
  assert.equal(doneView.replyTargetThreadId, 't-orpheus-primary');
});
