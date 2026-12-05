/**
 * Pure, deterministic helpers and constants for phone voice mode.
 * Kept in shared/ so every rule is tested directly without network calls.
 */
import { RemoteInputError, cleanRemoteText, sameSecret, type RemoteAction } from './remote.ts';

/** Single constant for the Gemini Live native-audio model on the Gemini Developer API. */
export const GEMINI_LIVE_MODEL = 'gemini-2.5-flash-native-audio-preview-12-2025';

/** One-shot audio transcription model for Telegram voice notes (Gemini Developer API free tier). */
export const GEMINI_TRANSCRIBE_MODEL = 'gemini-2.5-flash';

export const GEMINI_API_ORIGIN = 'https://generativelanguage.googleapis.com';
export const GEMINI_LIVE_WS_HOST = 'generativelanguage.googleapis.com';
export const GEMINI_LIVE_WS_URL = `wss://${GEMINI_LIVE_WS_HOST}/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained`;

/** Gemini Live WebSocket connections last about 10 minutes; reconnect proactively before the cap. */
export const VOICE_SESSION_CAP_MS = 10 * 60 * 1000;
export const VOICE_RECONNECT_AT_MS = 8.5 * 60 * 1000;

/** Ephemeral token lifetimes: short window to open a session, 30 min max session envelope. */
export const VOICE_TOKEN_NEW_SESSION_MS = 3 * 60 * 1000;
export const VOICE_TOKEN_EXPIRE_MS = 30 * 60 * 1000;

/** Telegram Mini App initData must be no older than 5 minutes. */
export const INIT_DATA_MAX_AGE_SEC = 5 * 60;

export const AI_STUDIO_KEY_URL = 'https://aistudio.google.com/apikey';

/** Checks that a pasted Google AI Studio API key has a sane shape (no whitespace or control chars). */
export function isGeminiApiKey(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  return /^[A-Za-z0-9_-]{20,120}$/.test(trimmed);
}

/** Shows only the first 4 and last 4 characters of an API key so the full secret never reaches the UI. */
export function maskApiKey(key: string | undefined | null): string | null {
  if (typeof key !== 'string') return null;
  const k = key.trim();
  if (!k) return null;
  if (k.length <= 10) return '••••••••';
  return `${k.slice(0, 4)}••••${k.slice(-4)}`;
}

/** Removes any provided secrets from error messages, logs, or phone replies. */
export function scrubSecrets(text: string, ...secrets: Array<string | undefined | null>): string {
  let out = String(text || '');
  for (const s of secrets) {
    if (s && s.length >= 6) out = out.split(s).join('[redacted]');
  }
  return out;
}

/** Turns a Gemini Developer API HTTP status + error body into a plain-English message. */
export function classifyGeminiError(status: number, bodyText = ''): string {
  const lower = bodyText.toLowerCase();
  if (status === 429 || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return 'Free quota used up for today.';
  }
  if (
    status === 401 ||
    status === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied') ||
    (lower.includes('invalid argument') && lower.includes('api key'))
  ) {
    return 'That key was not accepted.';
  }
  if (status === 404 || lower.includes('not_found') || lower.includes('is not found')) {
    return 'That voice model is not available for this key right now.';
  }
  if (status >= 500) {
    return 'Google AI Studio is temporarily unavailable. Try again in a moment.';
  }
  return `Google AI Studio returned an error (${status}).`;
}

/** Builds a one-shot Gemini generateContent body to transcribe a Telegram voice note verbatim. */
export function buildTranscribeRequest(audioBase64: string, mimeType = 'audio/ogg'): Record<string, unknown> {
  const safeMime = /^audio\/[a-z0-9.+-]+$/i.test(mimeType.trim()) ? mimeType.trim() : 'audio/ogg';
  return {
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: 'Transcribe this voice message verbatim in the language spoken. Return only the transcript text, with no quotes, labels, or commentary. If there is no speech, return an empty string.',
          },
          {
            inlineData: {
              mimeType: safeMime,
              data: audioBase64,
            },
          },
        ],
      },
    ],
    generationConfig: {
      temperature: 0,
    },
  };
}

/** Reads the plain transcript text out of a Gemini generateContent JSON response. */
export function extractTranscript(json: unknown): string {
  if (!json || typeof json !== 'object') return '';
  const candidates = (json as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates) || !candidates.length) return '';
  const parts = (candidates[0] as { content?: { parts?: unknown } })?.content?.parts;
  if (!Array.isArray(parts)) return '';
  const text = parts
    .map((p) => (p && typeof p === 'object' && typeof (p as { text?: unknown }).text === 'string' ? (p as { text: string }).text : ''))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text;
}

export type HmacSha256Fn = (key: Uint8Array | string, data: string) => Uint8Array;

function toHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

export type InitDataCheck =
  | { ok: true; userId: number; authDate: number }
  | { ok: false; reason: string };

/**
 * Verifies Telegram Mini App `initData` on the computer using the bot token (never sent to Cloudflare):
 *   secret = HMAC-SHA256(key = "WebAppData", data = botToken)
 *   hash   = hex(HMAC-SHA256(key = secret, data = sorted key=value lines))
 * Enforces auth_date <= 5 minutes old and user.id === pairedChatId.
 */
export function verifyTelegramInitData(
  initData: unknown,
  botToken: string | undefined | null,
  pairedChatId: number | undefined | null,
  hmacSha256: HmacSha256Fn,
  nowMs = Date.now(),
): InitDataCheck {
  if (!botToken || typeof pairedChatId !== 'number' || !Number.isFinite(pairedChatId)) {
    return { ok: false, reason: 'Telegram is not paired with Nimbus yet.' };
  }
  if (typeof initData !== 'string' || !initData.trim() || initData.length > 8192) {
    return { ok: false, reason: 'Open Voice from your paired Telegram chat.' };
  }

  const params = new URLSearchParams(initData);
  const hash = (params.get('hash') || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(hash)) {
    return { ok: false, reason: 'Invalid Telegram session signature.' };
  }

  const pairs: string[] = [];
  for (const [k, v] of params.entries()) {
    if (k === 'hash') continue;
    pairs.push(`${k}=${v}`);
  }
  pairs.sort();
  const dataCheckString = pairs.join('\n');

  const secret = hmacSha256('WebAppData', botToken);
  const expected = toHex(hmacSha256(secret, dataCheckString));
  if (!sameSecret(expected, hash)) {
    return { ok: false, reason: 'Invalid Telegram session signature.' };
  }

  const authDate = Number(params.get('auth_date'));
  const nowSec = Math.floor(nowMs / 1000);
  if (!Number.isFinite(authDate) || authDate <= 0 || nowSec - authDate > INIT_DATA_MAX_AGE_SEC || authDate - nowSec > 60) {
    return { ok: false, reason: 'This voice session expired. Reopen Voice from Telegram.' };
  }

  let userId: number | null = null;
  try {
    const userRaw = params.get('user');
    const parsed = userRaw ? JSON.parse(userRaw) : null;
    if (parsed && typeof parsed.id === 'number') userId = parsed.id;
  } catch {
    userId = null;
  }
  if (userId !== pairedChatId) {
    return { ok: false, reason: 'This chat is not paired with Nimbus.' };
  }

  return { ok: true, userId, authDate };
}

/** Function declarations locked into every ephemeral Gemini Live token. */
export const VOICE_TOOL_DECLARATIONS = [
  {
    name: 'ask_bot',
    description: 'Hand real work on the user’s computer to the active Nimbus bot (files, apps, web research, reports, email, calendar, terminal).',
    parameters: {
      type: 'OBJECT',
      properties: {
        task: { type: 'STRING', description: 'What the user asked the bot to do.' },
      },
      required: ['task'],
    },
  },
  {
    name: 'job_status',
    description: 'Check what the active bot is doing right now, or whether a step is waiting for spoken confirmation.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'stop_job',
    description: 'Stop the job the active bot is currently running.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'approve',
    description: 'Approve a held step ONLY after you read that step aloud and the user explicitly said yes out loud.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'deny',
    description: 'Deny a held step after you read that step aloud and the user explicitly said no out loud.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'see_screen',
    description: 'Show a picture of the user’s computer screen on their phone. Do not describe the image aloud unless the user asks.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'switch_bot',
    description: 'Switch to another Nimbus bot by name.',
    parameters: {
      type: 'OBJECT',
      properties: {
        name: { type: 'STRING', description: 'The name of the bot to switch to.' },
      },
      required: ['name'],
    },
  },
  {
    name: 'new_chat',
    description: 'Start a fresh chat with the current bot.',
    parameters: { type: 'OBJECT', properties: {} },
  },
] as const;

/** Maps a voice model tool call to a checked RemoteAction; refuses unknown tools or bad arguments. */
export function mapVoiceToolToAction(name: unknown, args: unknown): RemoteAction {
  const obj = args && typeof args === 'object' && !Array.isArray(args) ? (args as Record<string, unknown>) : {};
  switch (name) {
    case 'ask_bot':
      return { kind: 'send', text: cleanRemoteText(obj.task) };
    case 'job_status':
      return { kind: 'status' };
    case 'stop_job':
      return { kind: 'stop' };
    case 'approve':
      return { kind: 'approve' };
    case 'deny':
      return { kind: 'deny' };
    case 'see_screen':
      return { kind: 'screen' };
    case 'switch_bot':
      return { kind: 'use', bot: cleanRemoteText(obj.name).slice(0, 80) };
    case 'new_chat':
      return { kind: 'new' };
    default:
      throw new RemoteInputError(`Unknown voice tool: ${String(name || '')}`);
  }
}

/** Short spoken system prompt matching the Cloudy mascot voice (first person, concise, no tool narration). */
export function buildVoiceSystemPrompt(botName: string, allBotNames: string[] = []): string {
  const safeName = (botName || 'Nimbus').replace(/\s+/g, ' ').trim().slice(0, 60);
  const others = allBotNames
    .map((n) => n.replace(/\s+/g, ' ').trim())
    .filter((n) => n && n.toLowerCase() !== safeName.toLowerCase())
    .slice(0, 12);
  const lines = [
    `You are ${safeName}, a warm, concise voice assistant connected to the user's Nimbus bot on their computer.`,
    'Speak naturally in first person, in one or two short sentences. Never narrate tool names, JSON, or technical steps.',
    'Hand any real work on the computer (files, apps, research, reports, email, calendar) to ask_bot right away, then briefly confirm you are on it.',
    'When progress updates arrive, summarize them in a few natural spoken words. When the final result arrives, speak the key answer clearly.',
    'Never claim to have completed an action unless the bot reported it.',
    'Never call approve or deny unless you first read the held step aloud and the user explicitly says yes or no.',
    'When the user asks to see their screen, call see_screen and simply let them know it is on their phone without describing it unless asked.',
  ];
  if (others.length) {
    lines.push(`Other bots available via switch_bot: ${others.join(', ')}.`);
  }
  return lines.join('\n');
}

/** Builds the REST body for POST /v1alpha/auth_tokens with strict single-use constraints. */
export function buildEphemeralTokenRequest(opts: {
  botName: string;
  allBotNames?: string[];
  nowMs?: number;
  resumeHandle?: string | null;
}): Record<string, unknown> {
  const now = opts.nowMs ?? Date.now();
  const expireTime = new Date(now + VOICE_TOKEN_EXPIRE_MS).toISOString();
  const newSessionExpireTime = new Date(now + VOICE_TOKEN_NEW_SESSION_MS).toISOString();
  const sessionResumption = opts.resumeHandle ? { handle: opts.resumeHandle } : {};
  return {
    uses: 1,
    expireTime,
    newSessionExpireTime,
    bidiGenerateContentSetup: {
      model: `models/${GEMINI_LIVE_MODEL}`,
      generationConfig: {
        responseModalities: ['AUDIO'],
      },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      sessionResumption,
      systemInstruction: {
        parts: [{ text: buildVoiceSystemPrompt(opts.botName, opts.allBotNames) }],
      },
      tools: [
        {
          functionDeclarations: VOICE_TOOL_DECLARATIONS,
        },
      ],
    },
  };
}

/** Splits a string into fixed-size slices so every relay frame stays well under the 16 KB cap. */
export function chunkString(text: string, maxChars = 10_000): string[] {
  if (!text) return [];
  const out: string[] = [];
  for (let i = 0; i < text.length; i += maxChars) {
    out.push(text.slice(i, i + maxChars));
  }
  return out;
}

/** Parses Gemini Live's goAway.timeLeft protobuf duration (e.g. "60s", "45.5s", or { seconds: 60 }) to ms. */
export function parseGoAwayMs(goAway: unknown): number | null {
  if (!goAway || typeof goAway !== 'object') return null;
  const tl = (goAway as { timeLeft?: unknown; time_left?: unknown }).timeLeft ?? (goAway as { time_left?: unknown }).time_left;
  if (typeof tl === 'string') {
    const m = /^(\d+(?:\.\d+)?)s$/i.exec(tl.trim());
    if (!m) return null;
    const ms = Math.round(Number(m[1]) * 1000);
    return Number.isFinite(ms) && ms >= 0 ? ms : null;
  }
  if (tl && typeof tl === 'object' && typeof (tl as { seconds?: unknown }).seconds === 'number') {
    const ms = Math.round((tl as { seconds: number }).seconds * 1000);
    return Number.isFinite(ms) && ms >= 0 ? ms : null;
  }
  return null;
}

export interface VoiceDisconnectNotice {
  stateLabel: string;
  message: string;
  recoverable: boolean;
}

/** Maps a relay or Live WebSocket disconnect code + online status to plain on-screen / spoken copy. */
export function classifyVoiceDisconnect(code: number, online = true): VoiceDisconnectNotice {
  if (!online) {
    return {
      stateLabel: 'No network',
      message: 'No internet connection. Reconnect and reopen Voice; typing works when you are back online.',
      recoverable: true,
    };
  }
  if (code === 4404) {
    return {
      stateLabel: 'Computer offline',
      message: 'Your computer is asleep or Nimbus is closed. Wake your computer and reopen Voice.',
      recoverable: false,
    };
  }
  if (code === 4029) {
    return {
      stateLabel: 'Quota reached',
      message: 'Free quota used up for today. Typing still works in Telegram.',
      recoverable: false,
    };
  }
  if (code === 1008 || code === 4003) {
    return {
      stateLabel: 'Key not accepted',
      message: 'Your Google AI Studio key was revoked or rejected. Update it in Nimbus under Settings, Phone, Voice. Typing still works.',
      recoverable: false,
    };
  }
  if (code === 4009) {
    return {
      stateLabel: 'Ended',
      message: 'Voice was opened on another device.',
      recoverable: false,
    };
  }
  return {
    stateLabel: 'Reconnecting',
    message: 'Connection interrupted. Reconnecting your voice session.',
    recoverable: true,
  };
}
