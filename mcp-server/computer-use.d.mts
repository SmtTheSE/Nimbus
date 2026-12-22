export const TAKEOVER_FILE: string;
export const DRIVING_FILE: string;
export const DRIVING_FRESH_MS: number;
export const SENSITIVE_APPS: readonly string[];
export function isSensitiveApp(appName: string | null | undefined): boolean;
export function readTakeover(dataDir: string): { active: boolean; at: string | null };
export function setTakeover(dataDir: string, active: boolean, now?: number): void;
export function markDriving(dataDir: string, info?: { action?: string; app?: string }, now?: number): void;
export function readDriving(dataDir: string, now?: number): { at: number; action: string; app: string } | null;
export function controlRefusal(dataDir: string, frontApp: string): string | null;
export interface PointerAction {
  action: 'move' | 'click' | 'double_click' | 'right_click' | 'drag' | 'scroll';
  x: number;
  y: number;
  toX?: number;
  toY?: number;
  dx?: number;
  dy?: number;
  space?: 'screenshot' | 'points';
}
export function macPointerScript(a: PointerAction): string;
export function winPointerScript(a: PointerAction): string;

export const SENSITIVE_WINDOW: string;
export const USER_MOVED: string;
export const GRAB_DISTANCE: number;
export interface ScreenPoint {
  x: number;
  y: number;
}
export function glidePath(from: ScreenPoint, to: ScreenPoint, stepMs: number): ScreenPoint[];
export function strayDistance(p: ScreenPoint, a: ScreenPoint, b: ScreenPoint): number;
export function frontAppNameSync(platform?: NodeJS.Platform, run?: (file: string, args: string[], opts: object) => string | Buffer): string;
export function clearDriving(dataDir: string): void;
export const SHOT_MAX: number;
export function shotRatio(width: number, height: number): number;
export const MAC_AFTER_STATE: string;
export const WIN_AFTER_STATE: string;
export function parseAfterState(stdout: string): { app: string; window: string } | null;
