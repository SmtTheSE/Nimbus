import { test } from 'node:test';
import assert from 'node:assert/strict';

test('the renderer sends steer options as one object, the shape the IPC bridge and orchestrator expect', async () => {
  const calls = [];
  globalThis.window = {
    nimbus: {
      steerTurn: async (...args) => {
        calls.push(args);
        return { ok: true, messageId: 'm1', steer: { text: 'do ysl instead', at: 'now', clientId: 'c1', kind: 'redirect', offset: 0 } };
      },
    },
  };
  try {
    const { steerTurn } = await import('../src/lib/turnControls.ts');
    const res = await steerTurn('t1', ' do ysl instead ', { clientId: 'c1', offset: 12 });
    assert.equal(res.ok, true);
    assert.deepEqual(calls[0], ['t1', 'do ysl instead', { clientId: 'c1', offset: 12 }]);
    await steerTurn('t1', 'also add the year', { clientId: 'c2', offset: 1.5 });
    assert.deepEqual(calls[1], ['t1', 'also add the year', { clientId: 'c2', offset: undefined }]);
  } finally {
    delete globalThis.window;
  }
});
