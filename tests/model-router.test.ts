import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  availableModel,
  classify,
  routeTurn,
  escalateFrom,
  exhaustedModels,
  strengthOf,
  DEFAULT_ROUTE_MODELS,
  type Route,
} from '../backend/antigravity-bot/model-router.ts';

/**
 * Labeled routing eval. Each case is what a capable human assistant would pick.
 * Under-routing (hard work sent to a weaker tier) is what users feel as "poor quality",
 * so it has the strictest bar. Over-routing only costs quota and latency.
 */
const EVAL: Array<[string, Route]> = [
  // fast: chit-chat and one-liners
  ['hi', 'fast'],
  ['thanks!', 'fast'],
  ['ok', 'fast'],
  ['chào', 'fast'],
  ['what time is it in Tokyo?', 'fast'],
  ['quick question: is 17 prime?', 'fast'],
  ['/fast what is the capital of Peru', 'fast'],
  ['just tell me the shortcut for screenshot on mac', 'fast'],
  ['who wrote Dune?', 'fast'],
  // task: concrete actions on the computer / accounts
  ['open Spotify', 'task'],
  ['find the PDF invoice I downloaded last week', 'task'],
  ['remind me to call mom at 6pm', 'task'],
  ['schedule a meeting with Linh tomorrow at 10', 'task'],
  ['summarize my unread emails', 'task'],
  ['move all screenshots on my desktop into a folder called Shots', 'task'],
  ['translate this to Vietnamese: see you next week', 'task'],
  ['tóm tắt email chưa đọc', 'task'],
  ['check if my website is up', 'task'],
  ['list the apps that are running', 'task'],
  // deep: reasoning, analysis, code, decisions
  ['why does my React component re-render twice?', 'deep'],
  ['compare Supabase vs Firebase for a small SaaS', 'deep'],
  ['should I take the job offer in Singapore or stay in Saigon? here are the details...', 'deep'],
  ['debug this stack trace: TypeError: cannot read properties of undefined', 'deep'],
  ['plan my product launch for next month', 'deep'],
  ['what is the best way to structure a monorepo with three apps?', 'deep'],
  ['explain how HTTPS certificate pinning works', 'deep'],
  ['think hard about whether we should raise prices', 'deep'],
  ['analyze my spending in this CSV and tell me where to cut', 'deep'],
  ['write a python function that dedupes contacts by fuzzy name match', 'deep'],
  ['tại sao app của tôi bị chậm?', 'deep'],
  ['estimate how long it takes to pay off a 20k loan at 9%', 'deep'],
  ['create a report on our Q4 outreach results', 'deep'],
  ['generate report again for me', 'deep'],
  ['write a report with charts comparing our traffic channels', 'deep'],
  ['make a presentation summarizing our launch metrics', 'deep'],
  ['visualize these sales numbers in a dashboard', 'deep'],
  // long: multi-step, recurring, end-to-end jobs
  ['every morning check my inbox and send me a digest of what matters', 'long'],
  ['build me a website for my coffee shop with a menu and contact form', 'long'],
  ['go through all my project folders and clean up node_modules', 'long'],
  ['monitor the price of the Sony A7 IV and tell me when it drops below $1800', 'long'],
  ['1. pull the latest repo\n2. run the tests\n3. fix what fails\n4. open a PR', 'long'],
  ['refactor the whole app to use TypeScript', 'long'],
  // write: prose deliverables
  ['draft a reply to the landlord saying we will move out in March', 'write'],
  ['write a LinkedIn post announcing our seed round', 'write'],
  ['polish this cover letter for a product designer role', 'write'],
  ['rewrite this paragraph so it sounds friendlier', 'write'],
  ['viết email xin nghỉ phép 2 ngày', 'write'],
];

const ORDER: Record<Route, number> = { fast: 0, task: 1, write: 2, deep: 2, long: 3, worker: 2 };

test('routing eval: accuracy and under-routing stay within bounds', () => {
  let correct = 0;
  const under: string[] = [];
  const wrong: string[] = [];
  for (const [prompt, want] of EVAL) {
    const got = classify(prompt).route;
    if (got === want) correct++;
    else {
      wrong.push(`${JSON.stringify(prompt.slice(0, 50))}: want ${want}, got ${got}`);
      if (ORDER[got] < ORDER[want]) under.push(prompt);
    }
  }
  const accuracy = correct / EVAL.length;
  const underRate = under.length / EVAL.length;
  console.log(`router eval: ${EVAL.length} cases, accuracy ${(accuracy * 100).toFixed(1)}%, under-routed ${under.length}`);
  if (wrong.length) console.log('  misses:\n  ' + wrong.join('\n  '));
  assert.ok(accuracy >= 0.9, `accuracy ${accuracy} < 0.9`);
  assert.ok(underRate <= 0.03, `under-route rate ${underRate} > 0.03`);
});

test('classification is deterministic', () => {
  for (const [prompt] of EVAL) assert.deepEqual(classify(prompt), classify(prompt));
});

const NOW = Date.parse('2026-12-02T12:00:00Z');
const live = (model: string, extra = {}) => ({ model, updatedAt: '2026-12-02T11:50:00Z', ...extra });

test('a new thread starts on the routed model', () => {
  const d = routeTurn({ prompt: 'compare Postgres and MySQL for analytics', now: NOW });
  assert.equal(d.route, 'deep');
  assert.equal(d.model, DEFAULT_ROUTE_MODELS.deep);
  assert.equal(d.newConversation, true);
  assert.match(d.reason, /^Deep/);
});

test('a live thread never downgrades and keeps its conversation', () => {
  const d = routeTurn({ prompt: 'thanks!', now: NOW, thread: live('gemini-4-neon-high') });
  assert.equal(d.model, 'gemini-4-neon-high');
  assert.equal(d.newConversation, false);
});

test('a live thread upgrades when the turn needs a stronger model', () => {
  const d = routeTurn({ prompt: 'why is my build failing with this stack trace?', now: NOW, thread: live('gemini-helium-low') });
  assert.equal(d.model, DEFAULT_ROUTE_MODELS.deep);
  assert.equal(d.newConversation, true);
  assert.match(d.reason, /upgraded/);

  const rep = routeTurn({ prompt: 'generate report again for me', now: NOW, thread: live('gemini-helium-medium') });
  assert.equal(rep.route, 'deep');
  assert.equal(rep.model, DEFAULT_ROUTE_MODELS.deep);
  assert.equal(rep.newConversation, true);
  assert.match(rep.reason, /upgraded/);
});

test('a stale thread is routed fresh, even downward', () => {
  const d = routeTurn({ prompt: 'hi', now: NOW, thread: { model: 'gemini-4-neon-high', updatedAt: '2026-12-01T01:00:00Z' } });
  assert.equal(d.model, DEFAULT_ROUTE_MODELS.fast);
  assert.equal(d.newConversation, true);
});

test('a correction escalates one rung, capped at two escalations', () => {
  const first = routeTurn({ prompt: "that's wrong, the file is in Documents", now: NOW, thread: live('gemini-helium-low') });
  assert.equal(first.escalated, true);
  assert.equal(first.model, 'gemini-helium-medium');
  assert.equal(first.newConversation, true);

  const capped = routeTurn({ prompt: 'still wrong', now: NOW, thread: live('gemini-helium-high', { escalations: 2 }) });
  assert.equal(capped.escalated, false);
  assert.equal(capped.model, 'gemini-helium-high');
});

test('escalation ladder tops out', () => {
  assert.equal(escalateFrom('flash_lite'), 'gemini-helium-low');
  assert.equal(escalateFrom('gemini-4-neon-high'), 'gemini-4-neon-xhigh');
  assert.equal(escalateFrom('gemini-4-neon-xhigh'), 'gemini-4-neon-xhigh');
});

test('modes cap and floor the route', () => {
  assert.equal(routeTurn({ prompt: 'plan my launch', mode: 'fast', now: NOW }).route, 'task');
  assert.equal(routeTurn({ prompt: 'open Spotify', mode: 'max', now: NOW }).route, 'deep');
});

test('a pinned model disables routing', () => {
  const d = routeTurn({ prompt: 'hi', pinnedModel: 'claude-opus-5-5-high', now: NOW });
  assert.equal(d.model, 'claude-opus-5-5-high');
  assert.equal(d.reason, 'Pinned model');
});

test('quota fallback picks the nearest available model below', () => {
  const d = routeTurn({ prompt: 'compare two job offers', now: NOW, exhausted: ['gemini-4-neon-high'] });
  assert.notEqual(d.model, 'gemini-4-neon-high');
  assert.ok(strengthOf(d.model) < strengthOf('gemini-4-neon-high'));
  assert.match(d.reason, /quota fallback/);
});

test('only Gemini models are in the automatic rotation', () => {
  for (const m of Object.values(DEFAULT_ROUTE_MODELS)) assert.match(m, /^gemini-/);
});

test('custom role models are respected', () => {
  const d = routeTurn({ prompt: 'write a toast for my sister\'s wedding', now: NOW, models: { write: 'gemini-4-neon-high' } });
  assert.equal(d.model, 'gemini-4-neon-high');
});

test('exhaustedModels reads GetUserStatus quota fractions', () => {
  const raw = {
    userStatus: {
      cascadeModelConfigData: {
        clientModelConfigs: [
          { modelId: 'gemini-4-neon-high', quotaInfo: { remainingFraction: 0.01 } },
          { modelId: 'gemini-helium-low', quotaInfo: { remainingFraction: 0.8 } },
          { modelId: 'x' },
        ],
      },
    },
  };
  assert.deepEqual(exhaustedModels(raw), ['gemini-4-neon-high']);
  assert.deepEqual(exhaustedModels(null), []);
});

const OLD_ENGINE = ['gemini-4-hydrogen-low', 'gemini-4-hydrogen-medium', 'gemini-4-hydrogen-high', 'gemini-4-neon-high', 'gemini-4-neon-medium'];

test('an Antigravity without Helium gets the Hydrogen model in its place, never a missing one', () => {
  assert.equal(routeTurn({ prompt: 'open Spotify', now: NOW, available: OLD_ENGINE }).model, 'gemini-4-hydrogen-medium');
  assert.equal(routeTurn({ prompt: 'hi', now: NOW, available: OLD_ENGINE }).model, 'gemini-4-hydrogen-low');
  const job = routeTurn({ prompt: 'build me a website for my coffee shop with a menu and contact form', now: NOW, available: OLD_ENGINE });
  assert.ok(OLD_ENGINE.includes(job.model), job.model);
  // A correction and a used-up model land on something it has, too
  const fixed = routeTurn({ prompt: "that's wrong, try again", now: NOW, available: OLD_ENGINE, thread: live('gemini-4-hydrogen-medium') });
  assert.equal(fixed.model, 'gemini-4-hydrogen-high');
  const spent = routeTurn({ prompt: 'compare two job offers', now: NOW, available: OLD_ENGINE, exhausted: ['gemini-4-neon-high'] });
  assert.ok(OLD_ENGINE.includes(spent.model) && spent.model !== 'gemini-4-neon-high', spent.model);
});

test('nothing known about the engine keeps the defaults', () => {
  assert.equal(availableModel('gemini-helium-high'), 'gemini-helium-high');
  assert.equal(availableModel('gemini-helium-high', []), 'gemini-helium-high');
});

test('a chat on Hydrogen moves to the Helium model that replaced it', () => {
  const d = routeTurn({ prompt: 'open Spotify', now: NOW, thread: live('gemini-4-hydrogen-medium') });
  assert.equal(d.model, 'gemini-helium-medium');
});

test('a question of fact gets more thought than a greeting', () => {
  assert.equal(routeTurn({ prompt: 'hi', now: NOW }).model, 'gemini-helium-low');
  assert.equal(routeTurn({ prompt: 'Who wrote Dune?', now: NOW }).model, 'gemini-helium-medium');
  assert.equal(routeTurn({ prompt: 'Who wrote Dune?', now: NOW, models: { fast: 'gemini-4-neon-low' } }).model, 'gemini-4-neon-low', 'a model the user chose stays');
});

test('a known kind of work is not guessed from the words', () => {
  const d = routeTurn({ prompt: "that's wrong, try again", now: NOW, route: 'worker' });
  assert.equal(d.route, 'worker');
  assert.equal(d.model, 'gemini-helium-high');
  assert.equal(routeTurn({ prompt: 'x', now: NOW, route: 'worker', mode: 'fast' }).route, 'task');
  assert.equal(routeTurn({ prompt: 'x', now: NOW, route: 'worker', mode: 'max' }).route, 'deep');
  for (const [prompt] of EVAL) assert.notEqual(classify(prompt).route, 'worker');
});
