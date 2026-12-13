import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reloadAgent } from '../backend/background-runner.ts';

/** A stand-in launchd whose bootout finishes late: the old job stays listed for `lag` checks. */
function fakeLaunchd({ lag = 3, refuseBootstraps = 0 } = {}) {
  let loaded = true;
  let tearingDown = 0;
  let refusals = refuseBootstraps;
  const calls: string[] = [];
  const run = async (args: string[]) => {
    calls.push(args[0]);
    if (args[0] === 'bootout') {
      tearingDown = lag;
      return { ok: true, out: '' };
    }
    if (args[0] === 'print') {
      if (tearingDown > 0 && --tearingDown === 0) loaded = false;
      return { ok: loaded, out: '' };
    }
    if (args[0] === 'bootstrap') {
      if (tearingDown > 0) {
        // The late teardown removes whatever was just loaded: the bug this guards against
        tearingDown = 0;
        loaded = false;
        return { ok: true, out: '' };
      }
      if (refusals-- > 0) return { ok: false, out: 'Bootstrap failed: 5: Input/output error' };
      loaded = true;
      return { ok: true, out: '' };
    }
    return { ok: false, out: '' };
  };
  return { run, calls, isLoaded: () => loaded };
}

const noSleep = async () => {};

test('the agent is loaded again only after the old one is gone, and stays loaded', async () => {
  const d = fakeLaunchd({ lag: 3 });
  const res = await reloadAgent('gui/501', 'com.nimbus.background-runner', '/x.plist', { run: d.run, sleep: noSleep });
  assert.equal(res.ok, true);
  assert.equal(d.isLoaded(), true, 'the helper is still loaded afterwards');
  assert.equal(d.calls.slice(0, d.calls.indexOf('bootstrap')).filter((c) => c === 'print').length, 4, 'it checked, unloaded, and waited for the unload to finish before loading');
});

test('a bootstrap launchd refuses while busy is tried again', async () => {
  const d = fakeLaunchd({ lag: 1, refuseBootstraps: 2 });
  const res = await reloadAgent('gui/501', 'com.nimbus.background-runner', '/x.plist', { run: d.run, sleep: noSleep });
  assert.equal(res.ok, true);
  assert.equal(d.isLoaded(), true);
  assert.equal(d.calls.filter((c) => c === 'bootstrap').length, 3);
});

test('an agent that was not loaded at all is simply loaded', async () => {
  const d = fakeLaunchd({ lag: 1 });
  const res = await reloadAgent('gui/501', 'com.nimbus.background-runner', '/x.plist', { run: d.run, sleep: noSleep });
  assert.equal(res.ok, true);
  assert.equal(d.isLoaded(), true);
});

test('a late teardown that removes the new agent after the first check is caught and loaded back', async () => {
  let loaded = true;
  let checksAfterLoad = 0;
  let bootstraps = 0;
  const run = async (args: string[]) => {
    if (args[0] === 'bootout') { loaded = false; return { ok: true, out: '' }; }
    if (args[0] === 'bootstrap') { bootstraps++; loaded = true; checksAfterLoad = 0; return { ok: true, out: '' }; }
    if (args[0] === 'print') {
      // the first load survives one check, then the old job's teardown removes it
      if (loaded && bootstraps === 1 && ++checksAfterLoad === 2) loaded = false;
      return { ok: loaded, out: '' };
    }
    return { ok: false, out: '' };
  };
  const res = await reloadAgent('gui/501', 'com.nimbus.background-runner', '/x.plist', { run, sleep: async () => {} });
  assert.equal(res.ok, true);
  assert.equal(loaded, true, 'loaded at the end');
  assert.equal(bootstraps, 2);
});

test('an agent that is not loaded is loaded without an unload first', async () => {
  const calls: string[] = [];
  let loaded = false;
  const run = async (args: string[]) => {
    calls.push(args[0]);
    if (args[0] === 'bootstrap') loaded = true;
    return { ok: args[0] === 'print' ? loaded : true, out: '' };
  };
  await reloadAgent('gui/501', 'com.nimbus.background-runner', '/x.plist', { run, sleep: async () => {} });
  assert.ok(!calls.includes('bootout'));
});
