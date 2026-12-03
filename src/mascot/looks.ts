import { useCallback, useEffect, useState } from 'react';
import { isShapeId, type MascotShapeId } from './shapes';

/**
 * Per-bot mascot look, saved per machine in localStorage['nimbus.mascot'] as { [botId]: MascotLook }.
 * The floating cloud window picks up changes live through the `storage` event (as the theme does);
 * same-window listeners get a custom event.
 */
export interface MascotLook {
  shape: MascotShapeId;
  /** Body colour (#rrggbb). Absent on 'classic' = today's white cloud. */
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

const LEGACY_SHAPES: Record<string, MascotShapeId> = {
  round: 'puff',
  egg: 'drop',
};

function sanitize(v: unknown): MascotLook | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  const rawShape = typeof o.shape === 'string' && o.shape in LEGACY_SHAPES ? LEGACY_SHAPES[o.shape] : o.shape;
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
        const look = sanitize(v);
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

export function getMascotLook(botId: string | undefined): MascotLook | undefined {
  return botId ? readAll()[botId] : undefined;
}

/** Merges into the bot's look (creating a classic one if missing). Returns false if it couldn't be saved. */
export function setMascotLook(botId: string, patch: Partial<MascotLook>): boolean {
  const all = readAll();
  const merged = sanitize({ ...(all[botId] || { shape: 'classic' }), ...patch });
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

/** Convenience: [look, set, reset] bound to one bot. */
export function useMascotLookEditor(botId: string | undefined) {
  const look = useMascotLook(botId);
  const set = useCallback((patch: Partial<MascotLook>) => (botId ? setMascotLook(botId, patch) : false), [botId]);
  const reset = useCallback(() => botId && resetMascotLook(botId), [botId]);
  return { look, set, reset };
}

/* ---------- colour helpers (used by the avatar to shade bodies and keep outlines visible) ---------- */

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex([r, g, b]: number[]): string {
  return '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
}

/** Mix towards white (amt > 0) or black (amt < 0). */
export function shade(hex: string, amt: number): string {
  const c = rgb(hex);
  const target = amt >= 0 ? 255 : 0;
  const a = Math.abs(amt);
  return toHex(c.map((v) => v + (target - v) * a));
}

/** Relative luminance 0..1 (WCAG). */
export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
