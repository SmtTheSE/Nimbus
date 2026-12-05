import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appendTranscript, encodePcm16Wav, formatVoiceDuration, normalizeMicLevels } from '../shared/prompt-voice.ts';
import { GEMINI_LIVE_MODEL } from '../shared/voice-remote.ts';
import { RemoteConfigFile } from '../backend/remote/config.ts';
import { VoiceRemote } from '../backend/remote/voice.ts';

test('prompt voice helpers append transcripts cleanly, format timers, and normalize waveform bars', () => {
  assert.equal(appendTranscript('', 'summarise my inbox'), 'summarise my inbox');
  assert.equal(appendTranscript('Check', 'my calendar'), 'Check my calendar');
  assert.equal(appendTranscript('Check ', 'my calendar'), 'Check my calendar');
  assert.equal(appendTranscript('Existing', '   '), 'Existing');
  assert.equal(appendTranscript('Hi', 'hello\u0007  world'), 'Hi hello world');

  assert.equal(formatVoiceDuration(0), '0:00');
  assert.equal(formatVoiceDuration(4900), '0:04');
  assert.equal(formatVoiceDuration(72_000), '1:12');

  const silent = normalizeMicLevels(new Uint8Array(64).fill(128), 8);
  assert.equal(silent.length, 8);
  assert.ok(silent.every((v) => v >= 0.14 && v <= 0.2));

  const loud = normalizeMicLevels(new Uint8Array(64).fill(255), 8);
  assert.ok(loud.every((v) => v === 1));

  // WAV encoder: 48 kHz -> 16 kHz mono 16-bit PCM with valid RIFF/WAVE header
  const pcm48k = new Float32Array(48000); // 1 second
  for (let i = 0; i < pcm48k.length; i++) pcm48k[i] = i % 2 === 0 ? 1.5 : -1.5; // test clamping too
  const wav = encodePcm16Wav(pcm48k, 48000, 16000);
  const view = new DataView(wav.buffer);
  assert.equal(String.fromCharCode(...wav.slice(0, 4)), 'RIFF');
  assert.equal(String.fromCharCode(...wav.slice(8, 12)), 'WAVE');
  assert.equal(view.getUint16(20, true), 1); // PCM
  assert.equal(view.getUint16(22, true), 1); // mono
  assert.equal(view.getUint32(24, true), 16000); // 16 kHz
  assert.equal(view.getUint32(40, true), 16000 * 2); // 1 second of 16-bit samples
  assert.equal(wav.length, 44 + 16000 * 2);
});

test('VoiceRemote transcribes audio/webm clips from the desktop prompt box', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-prompt-voice-'));
  const config = new RemoteConfigFile(dir);
  let seenMime = '';
  const fakeFetch = (async (url: string, init?: { body?: string }) => {
    if (String(url).includes(':generateContent')) {
      const parsed = JSON.parse(String(init?.body || '{}'));
      seenMime = parsed.contents[0].parts[1].inlineData.mimeType;
      return new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: 'organize my downloads folder' }] } }] }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ name: `models/${GEMINI_LIVE_MODEL}` }), { status: 200 });
  }) as unknown as typeof fetch;

  const voice = new VoiceRemote(config, fakeFetch);
  await voice.connect('AIzaSyFakeVoiceKeyForPromptBoxTests_1234');
  const text = await voice.transcribeAudio(Buffer.from('webm-audio-bytes'), 'audio/webm');
  assert.equal(seenMime, 'audio/webm');
  assert.equal(text, 'organize my downloads folder');
});
