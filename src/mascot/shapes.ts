/**
 * The cloud characters. Each body is a few round puffs melted into one soft outline, so the edges can
 * billow. Everything here is plain maths on a 120×120 canvas: the avatar draws it once, mascot/motion.ts
 * moves it.
 */
export type MascotShapeId =
  | 'cumulus' | 'puff' | 'drizzle' | 'thunder' | 'breeze' | 'sunny'
  | 'fog' | 'gust' | 'squall' | 'dew' | 'flurry' | 'dusk';

/** x, y, radius, around the middle of the canvas. */
type Puffball = [number, number, number];

export interface MascotShape {
  id: MascotShapeId;
  label: string;
  /** Its own colour, until the person picks another. */
  color: string;
  puffs: Puffball[];
  /** How far neighbouring puffs melt into each other. */
  melt: number;
  /** Where the face sits, from the middle. */
  face: [number, number];
}

export type Face = 'idle' | 'listening' | 'thinking' | 'searching' | 'working' | 'waiting' | 'speaking' | 'happy' | 'sorry' | 'resting';

const TAU = Math.PI * 2;
const ring = (n: number, d: number, r: number, turn: number, core: number): Puffball[] => [
  [0, 0, core],
  ...Array.from({ length: n }, (_, i): Puffball => [Math.cos((i / n) * TAU + turn) * d, Math.sin((i / n) * TAU + turn) * d, r]),
];

export const MASCOT_SHAPES: MascotShape[] = [
  { id: 'cumulus', label: 'Cumulus', color: '#2F86FF', puffs: [[-25, 10, 22], [0, -12, 28], [25, 8, 23], [0, 14, 26]], melt: 9, face: [6, -7] },
  { id: 'puff', label: 'Puff', color: '#FF4FA0', puffs: [[0, 4, 35], [-21, -14, 17], [3, -24, 18], [24, -11, 16]], melt: 10, face: [3, -1] },
  { id: 'drizzle', label: 'Drizzle', color: '#12A8C4', puffs: [[0, 12, 34], [2, -12, 20], [5, -31, 8]], melt: 18, face: [3, 9] },
  { id: 'thunder', label: 'Thunder', color: '#7A4DFF', puffs: [[-19, -13, 25], [19, -16, 23], [26, 13, 20], [-4, 21, 24], [-27, 12, 18]], melt: 7, face: [2, -6] },
  { id: 'breeze', label: 'Breeze', color: '#10B596', puffs: [[-10, 0, 33], [18, 7, 21], [37, 12, 11], [-2, -18, 20]], melt: 11, face: [-4, -3] },
  { id: 'sunny', label: 'Sunny', color: '#FFB100', puffs: ring(9, 29, 13.5, 0.2, 29), melt: 6, face: [0, -3] },
  { id: 'fog', label: 'Fog', color: '#7C8CA5', puffs: [[-27, 3, 22], [-8, -5, 25], [13, -3, 25], [30, 5, 20]], melt: 13, face: [7, -1] },
  { id: 'gust', label: 'Gust', color: '#4457E8', puffs: [[-2, 9, 34], [7, -22, 16], [21, -34, 8], [-25, 20, 17], [24, 21, 16]], melt: 13, face: [1, 3] },
  { id: 'squall', label: 'Squall', color: '#F5483B', puffs: [[0, 7, 33], [-25, -12, 17], [25, -12, 17], [0, -20, 17]], melt: 9, face: [0, 0] },
  { id: 'dew', label: 'Dew', color: '#27B457', puffs: [[0, 9, 30], [-13, -12, 16], [10, -15, 14]], melt: 9, face: [0, 3] },
  { id: 'flurry', label: 'Flurry', color: '#35B8F5', puffs: ring(6, 25, 16.5, Math.PI / 6, 22), melt: 9, face: [3, -4] },
  { id: 'dusk', label: 'Dusk', color: '#FF7A2F', puffs: [[-3, 0, 33], [26, 11, 17], [-27, 15, 15], [14, -21, 17]], melt: 10, face: [4, -3] },
];

export const SHAPES_BY_ID = Object.fromEntries(MASCOT_SHAPES.map((s) => [s.id, s])) as Record<MascotShapeId, MascotShape>;

export function isShapeId(v: unknown): v is MascotShapeId {
  return typeof v === 'string' && Object.hasOwn(SHAPES_BY_ID, v);
}

/** Two distances joined softly: what makes separate puffs read as one cloud. */
function melted(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** The body outline. `t` moves the puffs a little (`amp` units): 0 gives the resting shape. */
export function outline(shape: MascotShape, t = 0, amp = 0, points = 72): string {
  const c = shape.puffs.map(([x, y, r], i) => [
    x + Math.sin(t * 0.9 + i * 2.1) * amp * 0.5,
    y + Math.cos(t * 0.7 + i * 1.7) * amp * 0.5,
    r + Math.sin(t * 1.1 + i * 1.3) * amp,
  ]);
  const edge = (x: number, y: number) => {
    let v = 1e3;
    for (const q of c) v = melted(v, Math.hypot(x - q[0], y - q[1]) - q[2], shape.melt);
    return v;
  };
  // Walk in from outside along each ray until it meets the cloud
  const p: [number, number][] = [];
  for (let i = 0; i < points; i++) {
    const ux = Math.cos((i / points) * TAU);
    const uy = Math.sin((i / points) * TAU);
    let r = 64;
    for (let s = 0; s < 24; s++) {
      const d = edge(ux * r, uy * r);
      if (d < 0.02) break;
      r -= Math.max(d * 0.9, 0.02);
    }
    p.push([60 + ux * r, 60 + uy * r]);
  }
  const n = (v: number) => v.toFixed(2);
  let d = `M${n(p[0][0])} ${n(p[0][1])}`;
  for (let i = 0; i < points; i++) {
    const a = p[(i + points - 1) % points];
    const b = p[i];
    const e = p[(i + 1) % points];
    const f = p[(i + 2) % points];
    d += `C${n(b[0] + (e[0] - a[0]) / 6)} ${n(b[1] + (e[1] - a[1]) / 6)} ${n(e[0] - (f[0] - b[0]) / 6)} ${n(e[1] - (f[1] - b[1]) / 6)} ${n(e[0])} ${n(e[1])}`;
  }
  return `${d}Z`;
}

/**
 * Both eyes for one face, as stroked paths. `look` moves them, `lid` closes them (1 open, 0 shut). The face
 * sits on a round body, so the eye that turns away gets narrower. `small` draws bolder eyes for tiny sizes.
 */
export function eyes(shape: MascotShape, face: Face, look: [number, number] = [0, 0], lid = 1, small = false): { d: string; width: string }[] {
  const big = small ? 1.22 : 1;
  const x = 60 + shape.face[0] + look[0];
  const y = 60 + shape.face[1] + look[1];
  const half = ((face === 'waiting' || face === 'listening' ? 12 : 9.5) * big * lid) / 1.6;
  const n = (v: number) => v.toFixed(2);
  return [-1, 1].map((side) => {
    const turn = 1 - Math.max(0, side * look[0]) * 0.022;
    const cx = x + side * 10.5 * big * turn;
    if (face === 'happy') return { d: `M${n(cx - 5.5)} ${n(y + 3)}q5.5 -10 11 0`, width: n(5 * big) };
    if (face === 'resting') return { d: `M${n(cx - 5)} ${n(y + 4)}q5 3.5 10 0`, width: n(5 * big) };
    // The outer ends drop
    if (face === 'sorry') return { d: `M${n(cx - side * 4.5)} ${n(y - 2)}L${n(cx + side * 4.5)} ${n(y + 2.5)}`, width: n(5 * big) };
    return { d: `M${n(cx)} ${n(y - half)}V${n(y + half + 0.01)}`, width: n(8.4 * big * turn * (lid < 0.4 ? 0.8 : 1)) };
  });
}
