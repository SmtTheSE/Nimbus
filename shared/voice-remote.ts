/**
 * Pure, deterministic helpers and constants for phone voice mode.
 * Kept in shared/ so every rule is tested directly without network calls.
 */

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
    lower.includes('invalid argument') && lower.includes('api key')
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
