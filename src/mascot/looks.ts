import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { chatColorVars } from '../lib/chatColor';
import { MASCOT_SHAPES, SHAPES_BY_ID, isShapeId, type MascotShapeId } from './shapes';

/**
 * Per-bot mascot look, saved per machine in localStorage['nimbus.mascot'] as { [botId]: MascotLook }.
 * The floating cloud window picks up changes live through the `storage` event (as the theme does);
 * same-window listeners get a custom event.
 */
export interface MascotLook {
  shape: MascotShapeId;
  /** Body colour (#rrggbb). Absent: the bot's own colour. */
  color?: string;
  /** Mascot name shown in the floating cloud; falls back to the bot name. */
  name?: string;
  /** Uploaded avatar, already cropped to a circle (PNG data URL). Replaces the drawn body. */
  imageDataUrl?: string;
}

export const MASCOT_STORAGE_KEY = 'nimbus.mascot';
const CHANGE_EVENT = 'nimbus-mascot-change';
export const MASCOT_NAME_MAX = 24;

export const MASCOT_COLORS: { hex: string; label: string }[] = [
  { hex: '#3186FF', label: 'Blue' },
  { hex: '#00B95C', label: 'Green' },
  { hex: '#FBBC04', label: 'Amber' },
  { hex: '#FC413D', label: 'Red' },
  { hex: '#FFE432', label: 'Yellow' },
  { hex: '#1E1D1D', label: 'Black' },
  { hex: '#8B5A3C', label: 'Brown' },
  { hex: '#FF7A1A', label: 'Orange' },
  { hex: '#14A3A3', label: 'Teal' },
  { hex: '#8B5CF6', label: 'Purple' },
  { hex: '#F2479B', label: 'Pink' },
  { hex: '#8E8E8C', label: 'Grey' },
];

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Shapes people picked before the cloud characters, as the character closest to each. */
const LEGACY_SHAPES: Record<string, MascotShapeId> = {
  classic: 'cumulus', round: 'puff', egg: 'drizzle', cloud: 'flurry', diamond: 'dusk', star: 'squall',
  flower: 'sunny', square: 'dew', drop: 'drizzle', triangle: 'gust', pill: 'fog', gear: 'thunder',
};

function sanitize(v: unknown, botId: string): MascotLook | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  // 'classic' was also what a bot got when only its name was changed: nobody picked it
  const rawShape = o.shape === 'classic' && !o.color ? characterOf(botId) : typeof o.shape === 'string' && o.shape in LEGACY_SHAPES ? LEGACY_SHAPES[o.shape] : o.shape;
  if (!isShapeId(rawShape)) return undefined;
  const look: MascotLook = { shape: rawShape };
  if (typeof o.color === 'string' && HEX.test(o.color)) look.color = o.color;
  if (typeof o.name === 'string' && o.name.trim()) look.name = o.name.trim().slice(0, MASCOT_NAME_MAX);
  if (typeof o.imageDataUrl === 'string' && o.imageDataUrl.startsWith('data:image/')) look.imageDataUrl = o.imageDataUrl;
  return look;
}

function readAll(): Record<string, MascotLook> {
  try {
    const raw = window.localStorage.getItem(MASCOT_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const out: Record<string, MascotLook> = {};
    if (parsed && typeof parsed === 'object') {
      for (const [id, v] of Object.entries(parsed)) {
        const look = sanitize(v, id);
        if (look) out[id] = look;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeAll(all: Record<string, MascotLook>): boolean {
  try {
    window.localStorage.setItem(MASCOT_STORAGE_KEY, JSON.stringify(all));
    window.dispatchEvent(new Event(CHANGE_EVENT));
    return true;
  } catch {
    return false; // storage full or unavailable
  }
}

const CHARACTER_KEY = 'nimbus.mascot.characters';
let characterCache: { raw: string | null; map: Record<string, MascotShapeId> } = { raw: null, map: {} };

function characters(): Record<string, MascotShapeId> {
  try {
    const raw = window.localStorage.getItem(CHARACTER_KEY);
    if (raw !== characterCache.raw) {
      const map: Record<string, MascotShapeId> = {};
      for (const [id, v] of Object.entries(raw ? JSON.parse(raw) : {})) if (isShapeId(v)) map[id] = v;
      characterCache = { raw, map };
    }
    return characterCache.map;
  } catch {
    return {};
  }
}

/** Characters that suit a job, by built-in bot or template. Any other bot gets one from its id. */
const HOME: Record<string, MascotShapeId> = {
  nimbus: 'cumulus', 'chief-of-staff': 'cumulus', 'inbox-manager': 'puff', 'research-analyst': 'drizzle', 'docs-writer': 'gust',
  'meeting-prep': 'sunny', 'bug-reproducer': 'thunder', 'brand-builder': 'squall', 'files-keeper': 'fog', 'desktop-pilot': 'gust',
  'deal-manager': 'dew', 'creative-strategist': 'dusk', 'finance-reports': 'breeze', 'customer-support': 'flurry',
  'constraint-finder': 'thunder', 'social-manager': 'sunny', 'feedback-scout': 'dew',
  'tech-lead': 'gust', 'frontend-engineer': 'dusk', 'backend-engineer': 'breeze', 'code-reviewer': 'squall', 'test-engineer': 'dew',
  'release-engineer': 'fog', 'security-reviewer': 'drizzle',
  // The bots a new Nimbus starts with
  proj_os_control: 'cumulus', proj_code_lab: 'thunder', proj_mcp_hub: 'sunny',
};

/** The character a bot has until the person picks one. Nothing to go by: Cumulus, Nimbus's own. */
export function characterOf(botId: string | undefined): MascotShapeId {
  if (!botId) return 'cumulus';
  const given = characters()[botId] ?? HOME[botId];
  if (given) return given;
  let h = 2166136261;
  for (let i = 0; i < botId.length; i++) h = Math.imul(h ^ botId.charCodeAt(i), 16777619);
  return MASCOT_SHAPES[(h >>> 0) % MASCOT_SHAPES.length].id;
}

/**
 * Gives every bot a character and keeps it: the one that suits it, or the one fewest bots have when that is
 * taken. Once given it never changes by itself, whatever bots come and go.
 */
export function assignCharacters(bots: { id: string; templateId?: string }[]): void {
  const map = { ...characters() };
  const here = bots.filter((b) => map[b.id]).map((b) => map[b.id]);
  const count = (id: MascotShapeId) => here.filter((x) => x === id).length;
  const fresh = bots.filter((b) => !map[b.id]);
  if (!fresh.length) return;
  for (const bot of fresh) {
    const suits = characterOf(bot.templateId ?? bot.id);
    const pick = count(suits) ? MASCOT_SHAPES.map((s) => s.id).reduce((best, id) => (count(id) < count(best) ? id : best)) : suits;
    map[bot.id] = pick;
    here.push(pick);
  }
  try {
    window.localStorage.setItem(CHARACTER_KEY, JSON.stringify(map));
  } catch {
    // storage unavailable: characterOf still gives each bot a steady one
  }
}

export function getMascotLook(botId: string | undefined): MascotLook | undefined {
  return botId ? readAll()[botId] : undefined;
}

/** Merges into the bot's look (starting from the character it has now). Returns false if it couldn't be saved. */
export function setMascotLook(botId: string, patch: Partial<MascotLook>): boolean {
  const all = readAll();
  const merged = sanitize({ ...(all[botId] || { shape: characterOf(botId) }), ...patch }, botId);
  if (!merged) return false;
  all[botId] = merged;
  return writeAll(all);
}

export function resetMascotLook(botId: string): void {
  const all = readAll();
  delete all[botId];
  writeAll(all);
}

/** Live look for a bot: re-reads on changes from this window or another (floating cloud ↔ Studio). */
export function useMascotLook(botId: string | undefined): MascotLook | undefined {
  const [look, setLook] = useState<MascotLook | undefined>(() => getMascotLook(botId));
  useEffect(() => {
    setLook(getMascotLook(botId));
    const refresh = () => setLook(getMascotLook(botId));
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === MASCOT_STORAGE_KEY) refresh();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(CHANGE_EVENT, refresh);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(CHANGE_EVENT, refresh);
    };
  }, [botId]);
  return look;
}

/** A bot's chat in its own colour, the one its mascot shows. Style for whatever holds the chat; follows the look live. */
export function useChatColors(botId: string | undefined): CSSProperties {
  const look = useMascotLook(botId);
  const color = look?.color ?? SHAPES_BY_ID[look?.shape ?? characterOf(botId)].color;
  return useMemo(() => chatColorVars(color) as CSSProperties, [color]);
}

/** Live map of all per-bot mascot looks (re-reads on same-window and cross-window changes). */
export function useAllMascotLooks(): Record<string, MascotLook> {
  const [all, setAll] = useState<Record<string, MascotLook>>(() => readAll());
  useEffect(() => {
    setAll(readAll());
    const refresh = () => setAll(readAll());
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === MASCOT_STORAGE_KEY) refresh();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(CHANGE_EVENT, refresh);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(CHANGE_EVENT, refresh);
    };
  }, []);
  return all;
}

/* ---------- colour helpers (used by the avatar to shade bodies and keep outlines visible) ---------- */

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex([r, g, b]: number[]): string {
  return '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
}

/** Mix towards white (amt > 0) or towards `dark`, black by default (amt < 0). */
export function shade(hex: string, amt: number, dark = '#000000'): string {
  const target = rgb(amt >= 0 ? '#ffffff' : dark);
  return toHex(rgb(hex).map((v, i) => v + (target[i] - v) * Math.abs(amt)));
}

/** Relative luminance 0..1 (WCAG). */
export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
