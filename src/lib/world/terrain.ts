import { HALF, LAKE, peakTrail, PLACES, RIVER, RIVER_W, type Pt } from "./layout";
import { fbm, mix, noise2, ridged, smoothstep } from "./noise";

/**
 * Relevo de Brumafria: função pura de (x, z). Camadas, na ordem:
 * vale ondulado → serra em volta → Pico da Cinza e morros dos lugares → lugares aplainados →
 * leito do rio e bacia do lago (que só rebaixam).
 */

const SEED = 7;
export const SNOW_LINE = 58;
export const PEAK = { x: -170, z: -175, h: 112, sigma: 78 };

/** Morros que dão altura a quem vigia. */
const HILLS: readonly { x: number; z: number; h: number; s: number }[] = [
  { x: 175, z: -110, h: 20, s: 50 }, // forte
  { x: 250, z: 60, h: 24, s: 38 }, // torre
  { x: -215, z: 60, h: 7, s: 30 }, // túmulo
  { x: 200, z: -230, h: 30, s: 60 },
  { x: -260, z: 200, h: 26, s: 55 },
];

/** Serra: 0 no vale, 1 na borda do quadrado jogável e além. */
export function rim(x: number, z: number): number {
  const e = Math.pow(Math.pow(Math.abs(x) / HALF, 4) + Math.pow(Math.abs(z) / HALF, 4), 0.25);
  return smoothstep(0.8, 1.18, e);
}

/** Relevo antes de aplainar lugares e cavar água. */
export function rawHeight(x: number, z: number): number {
  let h = 10 + 9 * fbm(x / 210, z / 210, SEED, 3) + 4 * fbm(x / 55, z / 55, SEED + 1, 3) + 1.1 * noise2(x / 13, z / 13, SEED + 2);
  const r = rim(x, z);
  if (r > 0) h += r * (95 + 70 * ridged(x / 90, z / 90, SEED + 3, 4)) + r * r * 40;
  const pd2 = ((x - PEAK.x) ** 2 + (z - PEAK.z) ** 2) / (PEAK.sigma * PEAK.sigma);
  if (pd2 < 9) {
    const g = Math.exp(-pd2);
    h += PEAK.h * g + 22 * g * ridged(x / 35, z / 35, SEED + 4, 3) * (1 - g);
  }
  for (const k of HILLS) {
    const d2 = ((x - k.x) ** 2 + (z - k.z) ** 2) / (k.s * k.s);
    if (d2 < 9) h += k.h * Math.exp(-d2);
  }
  return h;
}

/** Altura de cada lugar aplainado: o relevo cru no centro (o cume é o caso especial). */
const PLACE_Y = new Map(PLACES.filter((p) => p.r > 0).map((p) => [p.id, rawHeight(p.x, p.z)]));

function placesFlat(x: number, z: number): number {
  let h = rawHeight(x, z);
  for (const p of PLACES) {
    if (p.r <= 0) continue;
    const d = Math.sqrt((x - p.x) ** 2 + (z - p.z) ** 2);
    const blend = p.id === "pico" ? 26 : 18;
    if (d < p.r + blend) h = mix(PLACE_Y.get(p.id) ?? h, h, smoothstep(p.r * 0.8, p.r + blend, d));
  }
  return h;
}

/** A trilha do pico com a altura de cada ponto: rampa do pé até o platô do cume. */
const TRAIL = (() => {
  const pts = peakTrail();
  const y0 = placesFlat(pts[0].x, pts[0].z);
  const y1 = PLACE_Y.get("pico") ?? y0;
  return pts.map((p, i) => ({ ...p, y: y0 + (y1 - y0) * (i / (pts.length - 1)) }));
})();
const TRAIL_W = 3.2;

function flattened(x: number, z: number): number {
  let h = placesFlat(x, z);
  const dc = Math.sqrt((x - PEAK.x) ** 2 + (z - PEAK.z) ** 2);
  if (dc > 30 && dc < 80) {
    // o leito da trilha: corta a encosta (ou aterra) até a rampa, com margem suave
    let best = Infinity;
    let y = 0;
    for (let i = 0; i < TRAIL.length - 1; i++) {
      const a = TRAIL[i];
      const b = TRAIL[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
      const d2 = (x - a.x - dx * t) ** 2 + (z - a.z - dz * t) ** 2;
      if (d2 < best) {
        best = d2;
        y = a.y + (b.y - a.y) * t;
      }
    }
    const d = Math.sqrt(best);
    if (d < TRAIL_W + 7) h = mix(y, h, smoothstep(TRAIL_W, TRAIL_W + 7, d));
  }
  return h;
}

/** O rio adensado a cada ~8 m com meandro, e o nível d'água em cada ponto (sempre descendo). */
type RiverPt = Pt & { y: number };
let riverCache: RiverPt[] | null = null;

export function river(): RiverPt[] {
  if (riverCache) return riverCache;
  const pts: Pt[] = [];
  for (let i = 0; i < RIVER.length - 1; i++) {
    const a = RIVER[i];
    const b = RIVER[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.ceil(len / 8));
    const nx = -(b.z - a.z) / len;
    const nz = (b.x - a.x) / len;
    for (let k = 0; k < n; k++) {
      const t = k / n;
      // meandro: empurra pro lado, zero nas pontas de cada trecho
      const m = 9 * noise2((i * n + k) * 0.17, 3.3, SEED + 9) * Math.sin(Math.PI * t);
      pts.push({ x: a.x + (b.x - a.x) * t + nx * m, z: a.z + (b.z - a.z) * t + nz * m });
    }
  }
  pts.push(RIVER[RIVER.length - 1]);
  let level = Infinity;
  riverCache = pts.map((p, i) => {
    // a água fica um pouco abaixo do chão ao redor e nunca sobe rio abaixo
    let lo = flattened(p.x, p.z);
    for (const [dx, dz] of [[6, 0], [-6, 0], [0, 6], [0, -6]] as const) lo = Math.min(lo, flattened(p.x + dx, p.z + dz));
    level = Math.min(level - (i ? 0.05 : 0), lo - 0.8);
    return { ...p, y: Math.max(LAKE.y, level) };
  });
  return riverCache;
}

/** Até onde a distância ao rio importa; além disso, `riverAt` só diz "longe". */
export const RIVER_REACH = 64;
const BUCKET = 16;
let buckets: Map<number, number[]> | null = null;

/** Trechos do rio que passam a menos de RIVER_REACH de cada balde de 16 m. */
function riverBuckets(): Map<number, number[]> {
  if (buckets) return buckets;
  const r = river();
  const map = new Map<number, number[]>();
  for (let i = 0; i < r.length - 1; i++) {
    const a = r[i];
    const b = r[i + 1];
    const x0 = Math.floor((Math.min(a.x, b.x) - RIVER_REACH) / BUCKET);
    const x1 = Math.floor((Math.max(a.x, b.x) + RIVER_REACH) / BUCKET);
    const z0 = Math.floor((Math.min(a.z, b.z) - RIVER_REACH) / BUCKET);
    const z1 = Math.floor((Math.max(a.z, b.z) + RIVER_REACH) / BUCKET);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const k = (cx + 512) * 1024 + cz + 512;
        let list = map.get(k);
        if (!list) map.set(k, (list = []));
        list.push(i);
      }
    }
  }
  buckets = map;
  return map;
}

/** Distância ao rio e nível d'água no ponto mais perto (longe demais: d = Infinity). */
export function riverAt(x: number, z: number): { d: number; y: number } {
  const r = river();
  const list = riverBuckets().get((Math.floor(x / BUCKET) + 512) * 1024 + Math.floor(z / BUCKET) + 512);
  let best = Infinity;
  let y = r[r.length - 1].y;
  if (!list) return { d: best, y };
  for (const i of list) {
    const a = r[i];
    const b = r[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l2 = dx * dx + dz * dz || 1;
    const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / l2));
    const ex = x - (a.x + dx * t);
    const ez = z - (a.z + dz * t);
    const d2 = ex * ex + ez * ez;
    if (d2 < best) {
      best = d2;
      y = a.y + (b.y - a.y) * t;
    }
  }
  return { d: Math.sqrt(best), y };
}

/** Raio da margem do lago naquele rumo (margem irregular). */
export function lakeRadius(x: number, z: number): number {
  const a = Math.atan2(z - LAKE.z, x - LAKE.x);
  return LAKE.r * (1 + 0.16 * noise2(Math.cos(a) * 1.7, Math.sin(a) * 1.7, SEED + 11));
}

export function heightAt(x: number, z: number): number {
  let h = flattened(x, z);
  const rv = riverAt(x, z);
  if (rv.d < RIVER_W + 30) h = Math.min(h, rv.y - 1.1 + Math.max(0, rv.d - RIVER_W) * 0.45 + (rv.d < RIVER_W ? 0 : 0.3));
  const ld = Math.sqrt((x - LAKE.x) ** 2 + (z - LAKE.z) ** 2);
  if (ld < LAKE.r * 1.6) h = Math.min(h, LAKE.y - 1.3 + Math.max(0, ld - lakeRadius(x, z)) * 0.3);
  return h;
}

/** Nível d'água em (x, z), ou null em terra seca. */
export function waterAt(x: number, z: number): number | null {
  const ld = Math.sqrt((x - LAKE.x) ** 2 + (z - LAKE.z) ** 2);
  if (ld < lakeRadius(x, z)) return LAKE.y;
  const rv = riverAt(x, z);
  return rv.d < RIVER_W ? rv.y : null;
}

/** Inclinação (tangente) do relevo. */
export function slopeAt(x: number, z: number): number {
  const e = 1;
  const dx = heightAt(x + e, z) - heightAt(x - e, z);
  const dz = heightAt(x, z + e) - heightAt(x, z - e);
  return Math.hypot(dx, dz) / (2 * e);
}

/** Máscara de floresta em [0, 1]: manchas grandes, mais densas nas encostas baixas. */
export function forestAt(x: number, z: number): number {
  const n = fbm(x / 120, z / 120, SEED + 20, 3) * 0.8 + fbm(x / 30, z / 30, SEED + 21, 2) * 0.35;
  return smoothstep(-0.12, 0.25, n);
}
