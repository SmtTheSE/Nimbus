import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { encodePcm16Wav } from '../shared/prompt-voice.ts';
import {
  DICTATION_MAX_MS,
  Pcm16Downsampler,
  cleanSpoken,
  dictationMessage,
  insertDictation,
  isDictationHotkey,
  parseDictationLine,
  pcm16Wav,
  wavPcm16,
} from '../shared/voice-dictation.ts';
import {
  DictationHub,
  DictationSession,
  WIN_DICTATION_SCRIPT,
  encodePowerShell,
  resolveDictationHelper,
  windowsDictationHelper,
  type DictationEventOut,
  type HelperCommand,
} from '../backend/dictation.ts';
import { transcribeWavLocally } from '../backend/local-speech.ts';

// ---------- pure rules ----------

test('helper lines parse into events; anything else is ignored', () => {
  assert.deepEqual(parseDictationLine('{"type":"ready","onDevice":true}'), { type: 'ready', onDevice: true });
  assert.deepEqual(parseDictationLine(' {"type":"partial","text":"open my"} '), { type: 'partial', text: 'open my' });
  assert.deepEqual(parseDictationLine('{"type":"final","text":"Open my calendar."}'), { type: 'final', text: 'Open my calendar.' });
  assert.deepEqual(parseDictationLine('{"type":"error","code":"speech-denied","message":"no"}'), { type: 'error', code: 'speech-denied', message: 'no' });
  assert.deepEqual(parseDictationLine('{"type":"error"}'), { type: 'error', code: 'engine', message: '' });
  assert.deepEqual(parseDictationLine('{"type":"status","speech":"not-determined","onDevice":false}'), {
    type: 'status',
    speech: 'not-determined',
    onDevice: false,
  });
  for (const junk of ['', 'hello', '{not json', '{"type":"other"}', '[1,2]', 'null']) assert.equal(parseDictationLine(junk), null, junk);
});

test('spoken words land at the cursor with clean spacing and never replace highlighted text', () => {
  assert.deepEqual(insertDictation('', 0, 0, 'summarise my inbox'), { value: 'summarise my inbox', caret: 18 });
  assert.deepEqual(insertDictation('Check', 5, 5, 'my calendar'), { value: 'Check my calendar', caret: 17 });
  assert.deepEqual(insertDictation('Check ', 6, 6, 'my calendar'), { value: 'Check my calendar', caret: 17 });
  // Middle of a sentence: a space on both sides, none before punctuation.
  assert.equal(insertDictation('Email Mai today', 9, 9, 'and Tom').value, 'Email Mai and Tom today');
  assert.equal(insertDictation('Email Mai.', 9, 9, 'and Tom').value, 'Email Mai and Tom.');
  // A selection is kept: the words go after it.
  const sel = insertDictation('Draft a reply', 0, 5, 'quickly');
  assert.equal(sel.value, 'Draft quickly a reply');
  assert.equal(sel.caret, 'Draft quickly'.length);
  // Backwards selections, odd numbers and control characters are handled.
  assert.equal(insertDictation('ab', 2, 0, 'c').value, 'ab c');
  assert.equal(insertDictation('ab', Number.NaN, Number.NaN, 'c').value, 'ab c');
  assert.equal(insertDictation('ab', 99, -4, 'c').value, 'ab c');
  assert.equal(insertDictation('', 0, 0, 'hello\u0007   world').value, 'hello world');
  // Nothing heard: the box is unchanged.
  assert.deepEqual(insertDictation('Keep me', 4, 4, '   '), { value: 'Keep me', caret: 4 });
  assert.equal(cleanSpoken(' a \n b '), 'a b');
});

test('the streaming downsampler gives the same 16 kHz audio as the one-shot WAV encoder, in any chunk sizes', () => {
  const make = (n: number) => Float32Array.from({ length: n }, (_, i) => Math.sin(i / 7) * 0.6 + Math.sin(i / 31) * 0.3);
  const fromWav = (src: Float32Array, rate: number) => {
    const wav = encodePcm16Wav(src, rate, 16000);
    return new Int16Array(wav.buffer.slice(44));
  };
  const stream = (src: Float32Array, rate: number, sizes: number[]) => {
    const ds = new Pcm16Downsampler(rate);
    const parts: number[] = [];
    let at = 0;
    let k = 0;
    while (at < src.length) {
      const n = sizes[k++ % sizes.length];
      parts.push(...ds.push(src.subarray(at, at + n)));
      at += n;
    }
    return Int16Array.from(parts);
  };

  const a = make(48000);
  assert.deepEqual(stream(a, 48000, [128, 7, 1000, 3]), fromWav(a, 48000));

  const b = make(44100);
  const want = fromWav(b, 44100);
  const got = stream(b, 44100, [128, 333, 1]);
  assert.ok(Math.abs(got.length - want.length) <= 1, `${got.length} vs ${want.length}`);
  let same = 0;
  for (let i = 0; i < Math.min(got.length, want.length); i += 1) if (Math.abs(got[i] - want[i]) <= 1) same += 1;
  assert.ok(same / want.length > 0.99);

  // Already 16 kHz: passes straight through, clipped to 16 bits.
  assert.deepEqual(Array.from(new Pcm16Downsampler(16000).push(Float32Array.from([0, 1, -1, 2]))), [0, 32767, -32768, 32767]);
});

test('WAV files wrap and unwrap 16 kHz PCM; other formats are refused', () => {
  const pcm = Uint8Array.from([1, 0, 2, 0, 3, 0]);
  const wav = pcm16Wav(pcm);
  assert.equal(wav.length, 50);
  assert.equal(String.fromCharCode(...wav.subarray(0, 4)), 'RIFF');
  assert.deepEqual(Array.from(wavPcm16(wav) ?? []), [1, 0, 2, 0, 3, 0]);
  // An odd byte is dropped, not turned into half a sample.
  assert.equal(pcm16Wav(Uint8Array.from([1, 2, 3])).length, 46);

  const teach = encodePcm16Wav(new Float32Array(16000), 48000, 16000);
  assert.equal(wavPcm16(teach)?.length, (16000 / 3) * 2 - ((16000 / 3) * 2) % 2);
  const wrongRate = encodePcm16Wav(new Float32Array(100), 48000, 48000);
  assert.equal(wavPcm16(wrongRate), null);
  assert.equal(wavPcm16(Uint8Array.from([1, 2, 3])), null);
  assert.equal(wavPcm16(new TextEncoder().encode('RIFF....WAVEjunk')), null);
});

test('Ctrl+M is the voice key; Cmd+M (minimize) and other combinations are not', () => {
  const k = (key: string, mods: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey', boolean>> = {}) => ({
    key,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...mods,
  });
  assert.equal(isDictationHotkey(k('m', { ctrlKey: true })), true);
  assert.equal(isDictationHotkey(k('M', { ctrlKey: true })), true);
  assert.equal(isDictationHotkey(k('m', { metaKey: true })), false);
  assert.equal(isDictationHotkey(k('m', { ctrlKey: true, shiftKey: true })), false);
  assert.equal(isDictationHotkey(k('m', { ctrlKey: true, altKey: true })), false);
  assert.equal(isDictationHotkey(k('n', { ctrlKey: true })), false);
  assert.equal(isDictationHotkey(k('m')), false);
});

test('every failure has a plain message that says where to fix it on that system', () => {
  const codes = ['mic-denied', 'mic-failed', 'speech-denied', 'speech-restricted', 'speech-timeout', 'unavailable', 'blocked-by-macos', 'no-engine', 'busy', 'nothing-heard', 'engine', 'whatever'];
  for (const platform of ['darwin', 'win32', 'linux']) {
    for (const code of codes) {
      const m = dictationMessage(code, platform);
      assert.ok(m.length > 10 && m.endsWith('.'), `${platform} ${code}: ${m}`);
      assert.doesNotMatch(m, /grok/i);
    }
  }
  assert.match(dictationMessage('mic-denied', 'darwin'), /System Settings, Privacy & Security, Microphone/);
  assert.match(dictationMessage('mic-denied', 'win32'), /Windows Settings, Privacy & security, Microphone/);
  assert.match(dictationMessage('speech-denied', 'darwin'), /Speech Recognition/);
  assert.match(dictationMessage('unavailable', 'win32'), /Time & language, Speech/);
  assert.equal(DICTATION_MAX_MS, 210_000);
});

// ---------- the engine, with a fake helper (a Node script, so this runs on Windows too) ----------

const fakeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-dictation-test-'));
const fakeHelper = path.join(fakeDir, 'fake-helper.mjs');
fs.writeFileSync(
  fakeHelper,
  `
const mode = process.env.FAKE_MODE || 'normal';
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
if (mode === 'crash') process.exit(137);
if (mode === 'deny') { out({ type: 'error', code: 'speech-denied', message: 'denied' }); process.exit(2); }
out({ type: 'ready', onDevice: true });
let bytes = 0;
let said = 0;
process.stdin.on('data', (b) => {
  bytes += b.length;
  if (mode === 'silent') return;
  // One more word for every 3200 bytes (a tenth of a second of 16 kHz audio).
  const words = Math.floor(bytes / 3200);
  if (words > said) { said = words; out({ type: 'partial', text: 'word '.repeat(words).trim() }); }
});
process.stdin.on('end', () => {
  if (mode === 'slow') { setInterval(() => {}, 1000); return; }
  out({ type: 'final', text: mode === 'silent' ? '' : 'Heard ' + bytes + ' bytes.' });
  process.exit(0);
});
`,
);
const helper = (mode = 'normal'): HelperCommand => ({ cmd: process.execPath, args: [fakeHelper], env: { FAKE_MODE: mode } });
const tenth = () => new Uint8Array(3200);

test('a session streams the live draft and finishes with the final words, tail silence included', async () => {
  const s = new DictationSession(helper());
  const partials: string[] = [];
  s.on('partial', (t: string) => partials.push(t));
  const ready = new Promise((r) => s.once('ready', r));
  s.start();
  await ready;
  for (let i = 0; i < 3; i += 1) s.write(tenth());
  await new Promise((r) => setTimeout(r, 150));
  assert.ok(partials.length >= 1 && partials.at(-1)?.startsWith('word'), JSON.stringify(partials));
  const res = await s.finish(5000);
  // 3 x 3200 bytes of speech + 600 ms of silence (19200 bytes) so the last words are not cut off.
  assert.deepEqual(res, { ok: true, text: `Heard ${3 * 3200 + 19200} bytes.` });
});

test('a refused permission, a killed helper, a missing helper and a slow helper each end cleanly', async () => {
  const deny = new DictationSession(helper('deny'));
  const failed = new Promise<unknown>((r) => deny.once('failed', r));
  deny.start();
  assert.deepEqual(await failed, { ok: false, code: 'speech-denied', message: 'denied' });
  assert.equal(((await deny.finish(2000)) as { code: string }).code, 'speech-denied');

  // macOS ends a helper that asks for Speech Recognition for an app that never said why.
  const mac = new DictationSession(helper('crash'), { platform: 'darwin' });
  mac.start();
  assert.equal(((await mac.finish(5000)) as { code: string }).code, 'blocked-by-macos');
  const win = new DictationSession(helper('crash'), { platform: 'win32' });
  win.start();
  assert.equal(((await win.finish(5000)) as { code: string }).code, 'engine');

  const missing = new DictationSession({ cmd: path.join(fakeDir, 'no-such-helper'), args: [] });
  missing.start();
  assert.equal(((await missing.finish(5000)) as { code: string }).code, 'no-engine');

  const slow = new DictationSession(helper('slow'));
  const gotPartial = new Promise((r) => slow.once('partial', r));
  slow.start();
  slow.write(tenth());
  await gotPartial;
  // No final words in time: keep the last draft the engine showed.
  const late = await slow.finish(300);
  assert.ok(late.ok && late.text.startsWith('word'));
  assert.equal(late.ok && late.text, slow.draft);

  const canceled = new DictationSession(helper());
  canceled.start();
  canceled.cancel();
  assert.equal(((await canceled.finish(1000)) as { code: string }).code, 'canceled');
});

test('the hub sends the live draft to the window that asked, one microphone at a time', async () => {
  const sent: Array<[number, DictationEventOut]> = [];
  const hub = new DictationHub({
    resolveHelper: async () => helper(),
    hasKey: () => false,
    transcribeWithKey: async () => {
      throw new Error('no key');
    },
    send: (owner, ev) => sent.push([owner, ev]),
    platform: 'darwin',
  });
  const a = await hub.start(1);
  assert.ok(a.ok && a.live);
  const busy = await hub.start(2);
  assert.equal(busy.ok, false);
  assert.equal(!busy.ok && busy.code, 'busy');
  assert.match(!busy.ok ? busy.message : '', /another Nimbus window/);

  if (!a.ok) return;
  hub.audio(a.id, tenth());
  hub.audio('someone-else', tenth());
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(sent.length >= 1);
  assert.ok(sent.every(([owner, ev]) => owner === 1 && ev.id === a.id && ev.type === 'partial'));
  const done = await hub.finish(a.id);
  assert.deepEqual(done, { ok: true, text: `Heard ${3200 + 19200} bytes.` });
  // Finished: the next window may talk now, and a finished id is gone.
  assert.equal((await hub.finish(a.id)).ok, false);
  const b = await hub.start(2);
  assert.ok(b.ok);
  if (b.ok) hub.cancel(b.id);

  // The same window starting again replaces its own earlier dictation.
  const c1 = await hub.start(3);
  const c2 = await hub.start(3);
  assert.ok(c1.ok && c2.ok && c1.id !== c2.id);
  if (c2.ok) hub.cancelOwner(3);
  const d = await hub.start(4);
  assert.ok(d.ok);
  hub.cancelOwner(4);
});

test('without a speech engine, a Gemini key still transcribes; without either, voice says what to do', async () => {
  const wavs: Buffer[] = [];
  let key = true;
  const hub = new DictationHub({
    resolveHelper: async () => null,
    hasKey: () => key,
    transcribeWithKey: async (wav) => {
      wavs.push(wav);
      return 'From Gemini.';
    },
    send: () => {},
    platform: 'linux',
  });
  const s = await hub.start(1);
  assert.ok(s.ok && !s.live);
  if (!s.ok) return;
  for (let i = 0; i < 4; i += 1) hub.audio(s.id, tenth());
  assert.deepEqual(await hub.finish(s.id), { ok: true, text: 'From Gemini.' });
  assert.equal(wavs[0].subarray(0, 4).toString(), 'RIFF');
  assert.equal(wavs[0].length, 44 + 4 * 3200);

  key = false;
  const none = await hub.start(1);
  assert.equal(none.ok, false);
  assert.equal(!none.ok && none.code, 'no-engine');
  assert.match(!none.ok ? none.message : '', /Gemini key/);
});

test('with a key, the Gemini transcript replaces the local one; if Gemini fails, the local one stays', async () => {
  let gemini: () => Promise<string> = async () => 'Open my calendar, please.';
  const hub = new DictationHub({
    resolveHelper: async () => helper(),
    hasKey: () => true,
    transcribeWithKey: () => gemini(),
    send: () => {},
    platform: 'darwin',
  });
  const one = await hub.start(1);
  if (!one.ok) throw new Error('start failed');
  for (let i = 0; i < 4; i += 1) hub.audio(one.id, tenth());
  assert.deepEqual(await hub.finish(one.id), { ok: true, text: 'Open my calendar, please.' });

  gemini = async () => {
    throw new Error('quota');
  };
  const two = await hub.start(1);
  if (!two.ok) throw new Error('start failed');
  for (let i = 0; i < 4; i += 1) hub.audio(two.id, tenth());
  assert.deepEqual(await hub.finish(two.id), { ok: true, text: `Heard ${4 * 3200 + 19200} bytes.` });
});

test('silence is "nothing heard"; an engine that stops early tells the window when there is no key', async () => {
  const sent: DictationEventOut[] = [];
  let mode = 'silent';
  const hub = new DictationHub({
    resolveHelper: async () => helper(mode),
    hasKey: () => false,
    transcribeWithKey: async () => '',
    send: (_o, ev) => sent.push(ev),
    platform: 'darwin',
  });
  const quiet = await hub.start(1);
  if (!quiet.ok) throw new Error('start failed');
  hub.audio(quiet.id, tenth());
  const res = await hub.finish(quiet.id);
  assert.equal(!res.ok && res.code, 'nothing-heard');

  mode = 'deny';
  const denied = await hub.start(1);
  assert.ok(denied.ok);
  await new Promise((r) => setTimeout(r, 400));
  const err = sent.find((e) => e.type === 'error');
  assert.ok(err && err.type === 'error' && err.code === 'speech-denied');
  assert.match(err.type === 'error' ? err.message : '', /Privacy & Security, Speech Recognition/);
});

test('the engine is the shipped macOS helper, Windows PowerShell speech, or nothing', async () => {
  const exe = path.join(fakeDir, 'nimbus-dictation');
  fs.writeFileSync(exe, '#!/bin/sh\n');
  fs.chmodSync(exe, 0o755);
  const shipped = await resolveDictationHelper({ platform: 'darwin', dataDir: fakeDir, candidates: [path.join(fakeDir, 'missing'), exe], locale: 'en-GB' });
  if (process.platform !== 'win32') assert.deepEqual(shipped, { cmd: exe, args: ['--locale', 'en-GB'] });
  let compiled = 0;
  const none = await resolveDictationHelper({
    platform: 'darwin',
    dataDir: fakeDir,
    candidates: [path.join(fakeDir, 'missing')],
    compile: async () => {
      compiled += 1;
      return null;
    },
  });
  assert.equal(none, null);
  assert.equal(compiled, 1);
  assert.equal(await resolveDictationHelper({ platform: 'linux', dataDir: fakeDir }), null);

  const win = windowsDictationHelper('de-DE', 'C:\\Windows');
  assert.equal(win.cmd, path.join('C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'));
  assert.deepEqual(win.args.slice(0, 5), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand']);
  assert.equal(Buffer.from(win.args[5], 'base64').toString('utf16le'), WIN_DICTATION_SCRIPT);
  assert.deepEqual(win.env, { NIMBUS_DICTATION_LOCALE: 'de-DE' });
  assert.equal(windowsDictationHelper(undefined, undefined).cmd, 'powershell.exe');
  assert.equal(encodePowerShell('A'), 'QQA=');
});

test('the Windows script streams 16 kHz audio from stdin and speaks the same JSON lines', () => {
  for (const must of [
    'SetInputToAudioStream([Console]::OpenStandardInput()',
    'SpeechAudioFormatInfo(16000',
    'RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)',
    'SpeechHypothesized',
    'RecognizeCompleted',
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
  ]) {
    assert.ok(WIN_DICTATION_SCRIPT.includes(must), must);
  }
  for (const type of ['ready', 'partial', 'final', 'error']) assert.ok(WIN_DICTATION_SCRIPT.includes(`type = '${type}'`), type);
});

test('a finished clip (Teach narration) goes through the same engine, never the Swift interpreter', async () => {
  const wav = Buffer.from(encodePcm16Wav(new Float32Array(48000), 48000, 16000));
  assert.deepEqual(await transcribeWavLocally(wav, { dataDir: fakeDir, helper: helper() }), {
    ok: true,
    text: `Heard ${32000 + 19200} bytes.`,
  });
  const wrong = await transcribeWavLocally(Buffer.from(encodePcm16Wav(new Float32Array(4800), 48000, 48000)), { dataDir: fakeDir, helper: helper() });
  assert.equal(wrong.ok, false);
  const noEngine = await transcribeWavLocally(wav, { dataDir: fakeDir, helper: null, platform: 'linux' });
  assert.deepEqual(noEngine, { ok: false, error: dictationMessage('no-engine', 'linux') });

  // The old path ran `/usr/bin/swift -e` per clip: it needed Xcode and macOS ended it for privacy.
  for (const file of ['backend/local-speech.ts', 'backend/dictation.ts']) {
    const src = fs.readFileSync(path.join(import.meta.dirname, '..', file), 'utf8');
    assert.doesNotMatch(src, /\/usr\/bin\/swift['"]/, file);
    assert.doesNotMatch(src, /['"]-e['"]/, file);
  }
});
