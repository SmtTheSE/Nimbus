// Voice Mini App route and Durable Object relay tests over a real local HTTP + WebSocket server on port 0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import net from 'node:net';
import { startDevServer } from '../share-service/dev-server.mjs';
import { MAX_RELAY_FRAME_BYTES, sha256Hex } from '../share-service/src/relay-room.mjs';

function openWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages = [];
    const waiters = [];
    let closedInfo = null;
    const closeWaiters = [];

    ws.addEventListener('message', (ev) => {
      const parsed = JSON.parse(String(ev.data));
      const w = waiters.shift();
      if (w) w.resolve(parsed);
      else messages.push(parsed);
    });
    ws.addEventListener('close', (ev) => {
      closedInfo = { code: ev.code, reason: ev.reason };
      while (closeWaiters.length) closeWaiters.shift()(closedInfo);
      while (waiters.length) waiters.shift().reject(new Error(`closed ${ev.code}`));
    });
    ws.addEventListener('open', () => {
      resolve({
        ws,
        send: (obj) => ws.send(JSON.stringify(obj)),
        sendRaw: (str) => ws.send(str),
        next: (timeoutMs = 3000) => {
          if (messages.length) return Promise.resolve(messages.shift());
          if (closedInfo) return Promise.reject(new Error(`already closed ${closedInfo.code}`));
          return new Promise((res, rej) => {
            const t = setTimeout(() => rej(new Error('timed out waiting for message')), timeoutMs);
            waiters.push({
              resolve: (v) => {
                clearTimeout(t);
                res(v);
              },
              reject: (e) => {
                clearTimeout(t);
                rej(e);
              },
            });
          });
        },
        closed: (timeoutMs = 3000) => {
          if (closedInfo) return Promise.resolve(closedInfo);
          return new Promise((res, rej) => {
            const t = setTimeout(() => rej(new Error('timed out waiting for close')), timeoutMs);
            closeWaiters.push((info) => {
              clearTimeout(t);
              res(info);
            });
          });
        },
        close: () => ws.close(),
      });
    });
    ws.addEventListener('error', (err) => reject(err));
  });
}

async function registerRelay(baseUrl, relayId, secret, ip = '1.2.3.4') {
  const secretHash = await sha256Hex(secret);
  return fetch(`${baseUrl}/relay/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip },
    body: JSON.stringify({ relayId, secretHash }),
  });
}

test('GET /voice serves the Mini App with exact hash-pinned CSP and valid JS', async () => {
  const srv = await startDevServer({ port: 0, dbFile: ':memory:' });
  try {
    const res = await fetch(`${srv.url}/voice?r=${'a'.repeat(32)}`);
    assert.equal(res.status, 200);
    const html = await res.text();
    const csp = res.headers.get('content-security-policy') || '';
    const styleMatch = /<style>([\s\S]*?)<\/style>/.exec(html);
    const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(html);
    assert.ok(styleMatch && scriptMatch, 'inline style and script are present');

    const styleHash = crypto.createHash('sha256').update(styleMatch[1]).digest('base64');
    const scriptHash = crypto.createHash('sha256').update(scriptMatch[1]).digest('base64');
    assert.ok(csp.includes(`style-src 'sha256-${styleHash}'`), 'style hash matches CSP');
    assert.ok(csp.includes(`script-src 'sha256-${scriptHash}' https://telegram.org`), 'script hash matches CSP');
    assert.ok(csp.includes(`connect-src 'self' ${srv.wsUrl} wss://generativelanguage.googleapis.com`), 'connect-src is restricted to worker origin and Gemini Live');
    assert.ok(scriptMatch[1].includes('AudioWorkletProcessor'), 'includes 16 kHz AudioWorklet capture');
    assert.ok(scriptMatch[1].includes('stopPlaybackImmediately') && scriptMatch[1].includes('sc.interrupted'), 'supports instant barge-in stop');
    assert.ok(scriptMatch[1].includes('wakeLock') && scriptMatch[1].includes('HapticFeedback'), 'includes wake lock and Telegram haptics');
    assert.ok(scriptMatch[1].includes('sessionResumptionUpdate') && scriptMatch[1].includes('d.goAway'), 'handles session resumption and goAway');
    assert.doesNotThrow(() => new Function(scriptMatch[1]), 'inline script parses cleanly');
  } finally {
    await srv.close();
  }
});

test('relay registration validates input, blocks secret overwrites, and rate limits per network', async () => {
  const srv = await startDevServer({ port: 0, dbFile: ':memory:', env: { MAX_RELAY_REG_PER_IP_PER_DAY: '2' } });
  try {
    const id1 = crypto.randomBytes(16).toString('hex');
    const id2 = crypto.randomBytes(16).toString('hex');
    const id3 = crypto.randomBytes(16).toString('hex');
    const s1 = crypto.randomBytes(32).toString('hex');
    const s2 = crypto.randomBytes(32).toString('hex');

    assert.equal((await registerRelay(srv.url, 'bad', s1)).status, 400);
    assert.equal((await registerRelay(srv.url, id1, s1, '9.9.9.1')).status, 201);
    // Re-registering same id with different secret hash is refused
    assert.equal((await registerRelay(srv.url, id1, s2, '9.9.9.2')).status, 409);
    // Rate limit per IP
    assert.equal((await registerRelay(srv.url, id2, s1, '9.9.9.1')).status, 201);
    assert.equal((await registerRelay(srv.url, id3, s1, '9.9.9.1')).status, 429);
  } finally {
    await srv.close();
  }
});

test('bad relay secret is refused, phone with no computer closes, and oversized frames are dropped', async () => {
  const srv = await startDevServer({ port: 0, dbFile: ':memory:' });
  try {
    const relayId = crypto.randomBytes(16).toString('hex');
    const secret = crypto.randomBytes(32).toString('hex');
    const wrong = crypto.randomBytes(32).toString('hex');
    assert.equal((await registerRelay(srv.url, relayId, secret)).status, 201);

    // 1. Phone connecting with no computer online is closed immediately (4404)
    const earlyPhone = await openWs(`${srv.wsUrl}/relay/${relayId}/phone`);
    assert.equal((await earlyPhone.closed()).code, 4404);

    // 2. Bad secret via Authorization header on HTTP upgrade gets 403
    const rawStatus = await new Promise((resolve, reject) => {
      const sock = net.connect(srv.port, '127.0.0.1', () => {
        sock.write(
          `GET /relay/${relayId}/computer HTTP/1.1\r\nHost: 127.0.0.1:${srv.port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\nAuthorization: Bearer ${wrong}\r\n\r\n`,
        );
      });
      sock.once('data', (d) => {
        const line = d.toString('utf8').split('\r\n')[0];
        sock.destroy();
        resolve(line);
      });
      sock.on('error', reject);
    });
    assert.match(String(rawStatus), /403/);

    // 3. Bad secret via first-frame auth closes with 4003
    const badComp = await openWs(`${srv.wsUrl}/relay/${relayId}/computer`);
    badComp.send({ type: 'auth', secret: wrong });
    assert.equal((await badComp.closed()).code, 4003);

    // 4. Good secret authenticates, admits a phone, and drops frames over 16 KB
    const comp = await openWs(`${srv.wsUrl}/relay/${relayId}/computer`);
    comp.send({ type: 'auth', secret });
    assert.deepEqual(await comp.next(), { type: 'auth_ok' });

    const phone = await openWs(`${srv.wsUrl}/relay/${relayId}/phone`);
    phone.send({ type: 'join', initData: 'user=1&hash=abc' });
    const join = await comp.next();
    assert.equal(join.type, 'phone_join');
    comp.send({ type: 'admit', phoneId: join.phoneId });
    assert.equal((await phone.next()).type, 'admitted');

    // Oversized frame (>16 KB) from phone is dropped with frame_too_large and never reaches computer
    const huge = JSON.stringify({ type: 'tool_call', pad: 'x'.repeat(MAX_RELAY_FRAME_BYTES + 256) });
    phone.sendRaw(huge);
    const errFrame = await phone.next();
    assert.equal(errFrame.type, 'error');
    assert.equal(errFrame.code, 'frame_too_large');

    // Follow-up normal frame arrives intact (proving oversized one was dropped)
    phone.send({ type: 'tool_call', name: 'job_status' });
    const forwarded = await comp.next();
    assert.equal(forwarded.type, 'tool_call');
    assert.equal(forwarded.name, 'job_status');

    // Computer disconnect closes the phone with 4404
    comp.close();
    assert.equal((await phone.closed()).code, 4404);
  } finally {
    await srv.close();
  }
});

test('two phones on one relay: only the phone Nimbus admits stays, and idle sockets close', async () => {
  const srv = await startDevServer({ port: 0, dbFile: ':memory:', idleTimeoutMs: 250 });
  try {
    const relayId = crypto.randomBytes(16).toString('hex');
    const secret = crypto.randomBytes(32).toString('hex');
    assert.equal((await registerRelay(srv.url, relayId, secret)).status, 201);

    const comp = await openWs(`${srv.wsUrl}/relay/${relayId}/computer`);
    comp.send({ type: 'auth', secret });
    assert.deepEqual(await comp.next(), { type: 'auth_ok' });

    const phoneA = await openWs(`${srv.wsUrl}/relay/${relayId}/phone`);
    const phoneB = await openWs(`${srv.wsUrl}/relay/${relayId}/phone`);
    phoneA.send({ type: 'join', initData: 'phone=A' });
    const joinA = await comp.next();
    phoneB.send({ type: 'join', initData: 'phone=B' });
    const joinB = await comp.next();

    // Nimbus admits phone B only -> phone A is closed (4009)
    comp.send({ type: 'admit', phoneId: joinB.phoneId });
    assert.equal((await phoneB.next()).type, 'admitted');
    assert.equal((await phoneA.closed()).code, 4009);

    // Computer sends message: only phone B receives it
    comp.send({ type: 'session_token', token: 'auth_tokens/test' });
    const tok = await phoneB.next();
    assert.equal(tok.token, 'auth_tokens/test');

    // Idle timeout closes phone B (4008) when quiet
    assert.equal((await phoneB.closed(2000)).code, 4008);
    comp.close();
  } finally {
    await srv.close();
  }
});
