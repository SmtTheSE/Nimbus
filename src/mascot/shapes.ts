/**
 * Mascot body shapes, all in the cloud's shared 120×120 viewBox.
 *
 * Each shape gives a closed body path plus where the face sits (`face`: centre and scale applied to
 * the classic face, which is drawn around 60,66) and a spot for the glossy highlight.
 * "classic" is today's cloud art, unchanged. The others are soft blobs generated from a polar
 * radius function and smoothed with Catmull-Rom curves, so every shape has rounded, friendly edges.
 */

export type MascotShapeId =
  | 'classic'
  | 'puff'
  | 'cloud'
  | 'diamond'
  | 'star'
  | 'flower'
  | 'square'
  | 'drop'
  | 'triangle'
  | 'pill'
  | 'gear';

export interface MascotShape {
  id: MascotShapeId;
  label: string;
  path: string;
  /** Face centre and scale (1 = classic face size). */
  face: { x: number; y: number; scale: number };
  /** Highlight blob position and radius. */
  shine: { x: number; y: number; r: number };
}

export const CLASSIC_PATH =
  'M34 90H86C98.2 90 107 81.2 107 69.8C107 59.6 99.6 51.4 89.6 49.8C87.8 35.4 75.8 25 61 25C49.6 25 39.8 31.4 35.1 40.9C32.7 39.9 30 39.4 27.2 39.8C18.5 41 12.5 49 13.3 58C13.6 61.5 14.9 64.7 16.9 67.3C14.7 70.1 13.8 73.7 14.5 77.6C16.1 85.1 23.8 90 34 90Z';

/** Classic face is drawn around this point; other shapes move it with a transform. */
export const FACE_ORIGIN = { x: 60, y: 66 };

const f = (n: number) => Math.round(n * 10) / 10;

/** Smooth closed path through points sampled from r(θ) around (cx, cy). */
function polarBlob(cx: number, cy: number, r: (t: number) => number, n = 48): string {
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const rr = r(t);
    pts.push([cx + rr * Math.cos(t), cy + rr * Math.sin(t)]);
  }
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += `C${f(c1x)} ${f(c1y)} ${f(c2x)} ${f(c2y)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d + 'Z';
}

/** Superellipse radius: n=2 ellipse, larger n squarer, n<2 diamond-like. */
const superR = (a: number, b: number, n: number, rot = 0) => (t: number) => {
  const c = Math.abs(Math.cos(t - rot)) / a;
  const s = Math.abs(Math.sin(t - rot)) / b;
  return Math.pow(Math.pow(c, n) + Math.pow(s, n), -1 / n);
};

const CY = 63;

export const MASCOT_SHAPES: MascotShape[] = [
  { id: 'classic', label: 'Classic cloud', path: CLASSIC_PATH, face: { x: 60, y: 66, scale: 1 }, shine: { x: 0, y: 0, r: 0 } },
  {
    id: 'puff',
    label: 'Puff ball',
    path: polarBlob(60, 70, (t) => 27 + 1.2 * Math.cos(2 * t)),
    face: { x: 60, y: 72, scale: 0.72 },
    shine: { x: 49, y: 56, r: 5 },
  },
  {
    id: 'cloud',
    label: 'Cloud puff',
    path: polarBlob(60, CY, (t) => 31 + 4 * Math.cos(6 * t), 72),
    face: { x: 60, y: 66, scale: 0.8 },
    shine: { x: 47, y: 45, r: 5.5 },
  },
  {
    id: 'diamond',
    label: 'Rounded diamond',
    path: polarBlob(60, CY, (t) => 40 * superR(1, 1, 1.35)(t)),
    face: { x: 60, y: 66, scale: 0.78 },
    shine: { x: 50, y: 42, r: 5 },
  },
  {
    id: 'star',
    label: 'Four-point star',
    path: polarBlob(60, CY, (t) => 25 + 16 * Math.pow(Math.abs(Math.cos(2 * t)), 2.2), 96),
    face: { x: 60, y: 65, scale: 0.68 },
    shine: { x: 52, y: 47, r: 4 },
  },
  {
    id: 'flower',
    label: 'Flower',
    path: polarBlob(60, CY, (t) => 29 + 7 * Math.cos(5 * (t + Math.PI / 2)), 80),
    face: { x: 60, y: 66, scale: 0.72 },
    shine: { x: 48, y: 44, r: 5 },
  },
  {
    id: 'square',
    label: 'Rounded square',
    path: polarBlob(60, CY, (t) => 31 * superR(1, 1, 4.5)(t), 64),
    face: { x: 60, y: 66, scale: 0.84 },
    shine: { x: 42, y: 42, r: 5.5 },
  },
  {
    id: 'drop',
    label: 'Drop',
    path: polarBlob(60, 68, (t) => 29 + 13 * Math.pow(Math.max(0, -Math.sin(t)), 4), 64),
    face: { x: 60, y: 71, scale: 0.78 },
    shine: { x: 48, y: 50, r: 5 },
  },
  {
    id: 'triangle',
    label: 'Soft triangle',
    path: polarBlob(
      60,
      68,
      (t) => {
        const seg = (2 * Math.PI) / 3;
        const a = ((((t + Math.PI / 2) % seg) + seg) % seg) - seg / 2;
        return Math.min(38, 20 / Math.cos(a));
      },
      72,
    ),
    face: { x: 60, y: 72, scale: 0.66 },
    shine: { x: 53, y: 52, r: 4 },
  },
  {
    id: 'pill',
    label: 'Pill',
    path: polarBlob(60, CY + 2, (t) => superR(40, 25, 3)(t), 64),
    face: { x: 60, y: 66, scale: 0.8 },
    shine: { x: 34, y: 52, r: 5 },
  },
  {
    id: 'gear',
    label: 'Gear',
    path: polarBlob(60, CY, (t) => 30 + 4.5 * Math.tanh(3 * Math.cos(8 * t)), 128),
    face: { x: 60, y: 66, scale: 0.74 },
    shine: { x: 47, y: 45, r: 5 },
  },
];

export const SHAPES_BY_ID: Record<MascotShapeId, MascotShape> = Object.fromEntries(
  MASCOT_SHAPES.map((s) => [s.id, s]),
) as Record<MascotShapeId, MascotShape>;

export function isShapeId(v: unknown): v is MascotShapeId {
  return typeof v === 'string' && v in SHAPES_BY_ID;
}
