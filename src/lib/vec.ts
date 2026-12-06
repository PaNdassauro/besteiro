/** Vetor 3D como dado puro: a simulação não depende do three. */
export type V3 = { x: number; y: number; z: number };

export const v3 = (x = 0, y = 0, z = 0): V3 => ({ x, y, z });
export const add = (a: V3, b: V3): V3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const scale = (a: V3, k: number): V3 => ({ x: a.x * k, y: a.y * k, z: a.z * k });
export const dot = (a: V3, b: V3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const len = (a: V3): number => Math.hypot(a.x, a.y, a.z);
export const dist = (a: V3, b: V3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const lerp = (a: V3, b: V3, t: number): V3 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  z: a.z + (b.z - a.z) * t,
});

/** Normaliza; vetor nulo devolve `fallback`. */
export function norm(a: V3, fallback: V3 = { x: 0, y: 0, z: 1 }): V3 {
  const l = len(a);
  return l > 1e-9 ? scale(a, 1 / l) : { ...fallback };
}

export const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

/**
 * Primeiro ponto (t em [0,1]) em que o segmento a→b toca a esfera (c, r).
 * `null` se não toca. Começar dentro da esfera conta como t = 0.
 */
export function segSphere(a: V3, b: V3, c: V3, r: number): number | null {
  const d = sub(b, a);
  const m = sub(a, c);
  const cc = dot(m, m) - r * r;
  if (cc <= 0) return 0;
  const aa = dot(d, d);
  if (aa < 1e-12) return null;
  const bb = dot(m, d);
  if (bb > 0) return null; // afastando
  const disc = bb * bb - aa * cc;
  if (disc < 0) return null;
  const t = (-bb - Math.sqrt(disc)) / aa;
  return t >= 0 && t <= 1 ? t : null;
}

/** mulberry32: devolve [valor em 0..1, próxima semente]. */
export function rand(seed: number): [number, number] {
  const s = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, s];
}
