import crypto from 'node:crypto';
import { RemoteInputError } from '../../shared/remote.ts';
import {
  GEMINI_API_ORIGIN,
  GEMINI_LIVE_MODEL,
  GEMINI_TRANSCRIBE_MODEL,
  buildTranscribeRequest,
  classifyGeminiError,
  extractTranscript,
  isGeminiApiKey,
  maskApiKey,
  scrubSecrets,
} from '../../shared/voice-remote.ts';
import type { RemoteConfigFile } from './config.ts';

export interface VoiceStatus {
  on: boolean;
  maskedKey: string | null;
  model: string;
  relayReady: boolean;
  relayId: string | null;
  error: string | null;
}

type Fetch = typeof fetch;

/**
 * Voice mode on the computer: holds the user's Google AI Studio key in the 0600 remote config,
 * verifies it against the current Gemini Live model on Connect, and transcribes Telegram voice notes.
 * (Step 3 adds the outgoing relay WebSocket, initData verification, ephemeral tokens, and tool bridge.)
 */
export class VoiceRemote {
  private config: RemoteConfigFile;
  private fetchImpl: Fetch;
  private error: string | null = null;
  private relayConnected = false;

  constructor(config: RemoteConfigFile, fetchImpl: Fetch = fetch) {
    this.config = config;
    this.fetchImpl = fetchImpl;
  }

  status(): VoiceStatus {
    const v = this.config.read().voice;
    return {
      on: Boolean(v?.apiKey),
      maskedKey: maskApiKey(v?.apiKey),
      model: GEMINI_LIVE_MODEL,
      relayReady: Boolean(v?.apiKey && this.relayConnected),
      relayId: v?.apiKey ? v.relayId : null,
      error: this.error,
    };
  }

  /** True when a Google AI Studio key is configured. */
  hasKey(): boolean {
    return Boolean(this.config.read().voice?.apiKey);
  }

  /** Checks the key with one cheap model lookup, then saves it (0600) with a fresh relay id and secret. */
  async connect(rawKey: unknown): Promise<VoiceStatus> {
    if (!isGeminiApiKey(rawKey)) {
      throw new RemoteInputError('That key was not accepted. Paste the API key from Google AI Studio.');
    }
    const apiKey = rawKey.trim();
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15_000);
    try {
      const res = await this.fetchImpl(`${GEMINI_API_ORIGIN}/v1beta/models/${encodeURIComponent(GEMINI_LIVE_MODEL)}`, {
        method: 'GET',
        headers: { 'x-goog-api-key': apiKey },
        signal: ctl.signal,
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        const msg = scrubSecrets(classifyGeminiError(res.status, body), apiKey);
        this.error = msg;
        throw new RemoteInputError(msg);
      }
    } catch (err) {
      if (err instanceof RemoteInputError) throw err;
      const msg = scrubSecrets('Could not reach Google AI Studio. Check your internet connection and try again.', apiKey);
      this.error = msg;
      throw new RemoteInputError(msg);
    } finally {
      clearTimeout(timer);
    }

    this.error = null;
    this.config.update((c) => {
      const prev = c.voice;
      return {
        ...c,
        voice: {
          apiKey,
          relayId: prev?.relayId || crypto.randomBytes(16).toString('hex'),
          relaySecret: prev?.relaySecret || crypto.randomBytes(32).toString('hex'),
          relayRegistered: prev?.relayRegistered || false,
        },
      };
    });
    return this.status();
  }

  /** Forgets the Google AI Studio key and relay credentials. */
  disconnect(): VoiceStatus {
    this.error = null;
    this.relayConnected = false;
    this.config.update((c) => ({ ...c, voice: undefined }));
    return this.status();
  }

  /** Transcribes a Telegram voice note (OGG/Opus) via a one-shot Gemini audio call. */
  async transcribeAudio(bytes: Buffer, mimeType = 'audio/ogg'): Promise<string> {
    const apiKey = this.config.read().voice?.apiKey;
    if (!apiKey) {
      throw new RemoteInputError('Voice notes need a free Google AI Studio key. In Nimbus, open Settings, Phone, Voice to add one.');
    }
    if (!bytes.length) {
      throw new RemoteInputError('That voice note was empty.');
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 60_000);
    try {
      const res = await this.fetchImpl(
        `${GEMINI_API_ORIGIN}/v1beta/models/${encodeURIComponent(GEMINI_TRANSCRIBE_MODEL)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify(buildTranscribeRequest(bytes.toString('base64'), mimeType)),
          signal: ctl.signal,
        },
      );
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        const msg = scrubSecrets(classifyGeminiError(res.status, body), apiKey);
        this.error = msg;
        throw new RemoteInputError(`${msg} Typing still works.`);
      }
      const json = await res.json().catch(() => null);
      const text = scrubSecrets(extractTranscript(json), apiKey).trim();
      if (!text) {
        throw new RemoteInputError('Could not hear any speech in that voice note. Try again or type your message.');
      }
      this.error = null;
      return text;
    } catch (err) {
      if (err instanceof RemoteInputError) throw err;
      const msg = scrubSecrets('Could not transcribe that voice note right now. Typing still works.', apiKey);
      throw new RemoteInputError(msg);
    } finally {
      clearTimeout(timer);
    }
  }
}
