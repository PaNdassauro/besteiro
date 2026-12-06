import { HALF, LAKE, PLACES, RIVER_W, roadDist } from "./layout";
import { forestAt, heightAt, lakeRadius, rim, riverAt } from "./terrain";

/**
 * O relevo e as máscaras amostrados numa grade de 2 m, calculados uma vez. Tudo que precisa do
 * chão muitas vezes (malha, física, espalhador) lê daqui, então o pé pisa onde a malha está.
 */
export const FIELD_STEP = 2;
export const FIELD_EDGE = HALF + 96; // cobre o espalhador e um pouco da serra
export const FIELD_N = Math.round((2 * FIELD_EDGE) / FIELD_STEP) + 1;

export type Field = {
  height: Float32Array;
  forest: Float32Array;
  road: Float32Array;
  water: Float32Array; // distância à margem (negativa dentro d'água)
  waterY: Float32Array; // nível d'água ali perto (rio ou lago)
  place: Float32Array; // distância à borda do lugar aplainado mais perto
  rim: Float32Array;
};

let cache: Field | null = null;

export function field(): Field {
  if (cache) return cache;
  const n = FIELD_N;
  const f: Field = {
    height: new Float32Array(n * n),
    forest: new Float32Array(n * n),
    road: new Float32Array(n * n),
    water: new Float32Array(n * n),
    waterY: new Float32Array(n * n),
    place: new Float32Array(n * n),
    rim: new Float32Array(n * n),
  };
  const places = PLACES.filter((p) => p.r > 0);
  for (let j = 0; j < n; j++) {
    const z = -FIELD_EDGE + j * FIELD_STEP;
    for (let i = 0; i < n; i++) {
      const x = -FIELD_EDGE + i * FIELD_STEP;
      const k = j * n + i;
      f.height[k] = heightAt(x, z);
      f.forest[k] = forestAt(x, z);
      f.road[k] = roadDist(x, z);
      const rv = riverAt(x, z);
      const ld = Math.sqrt((x - LAKE.x) ** 2 + (z - LAKE.z) ** 2);
      const lake = ld < LAKE.r * 1.8 ? ld - lakeRadius(x, z) : Infinity;
      const river = rv.d - RIVER_W;
      f.water[k] = Math.min(river, lake, 999); // sem Infinity: a amostra bilinear daria NaN
      f.waterY[k] = lake < river ? LAKE.y : rv.y;
      let pl = Infinity;
      for (const p of places) pl = Math.min(pl, Math.sqrt((x - p.x) ** 2 + (z - p.z) ** 2) - p.r);
      f.place[k] = pl;
      f.rim[k] = rim(x, z);
    }
  }
  cache = f;
  return f;
}

/** Amostra bilinear de uma camada da grade em (x, z); fora dela, a borda. */
export function sample(layer: Float32Array, x: number, z: number): number {
  const n = FIELD_N;
  const gx = Math.min(n - 1.001, Math.max(0, (x + FIELD_EDGE) / FIELD_STEP));
  const gz = Math.min(n - 1.001, Math.max(0, (z + FIELD_EDGE) / FIELD_STEP));
  const i = Math.floor(gx);
  const j = Math.floor(gz);
  const u = gx - i;
  const v = gz - j;
  const k = j * n + i;
  const a = layer[k];
  const b = layer[k + 1];
  const c = layer[k + n];
  const d = layer[k + n + 1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/**
 * Altura do chão como a malha desenha: a grade é cortada em triângulos pela diagonal
 * (i, j+1)-(i+1, j), igual à PlaneGeometry do three, então o pé fica rente ao chão visto.
 */
export function groundAt(x: number, z: number): number {
  const f = field().height;
  const n = FIELD_N;
  const gx = Math.min(n - 1.001, Math.max(0, (x + FIELD_EDGE) / FIELD_STEP));
  const gz = Math.min(n - 1.001, Math.max(0, (z + FIELD_EDGE) / FIELD_STEP));
  const i = Math.floor(gx);
  const j = Math.floor(gz);
  const u = gx - i;
  const v = gz - j;
  const k = j * n + i;
  const a = f[k];
  const b = f[k + 1];
  const c = f[k + n];
  const d = f[k + n + 1];
  return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
}

/** Inclinação (tangente) pela grade. */
export function slopeField(x: number, z: number): number {
  const e = FIELD_STEP;
  const dx = groundAt(x + e, z) - groundAt(x - e, z);
  const dz = groundAt(x, z + e) - groundAt(x, z - e);
  return Math.hypot(dx, dz) / (2 * e);
}

/** Nível d'água em (x, z) pela grade, ou null em terra seca. */
export function waterLevel(x: number, z: number): number | null {
  const f = field();
  return sample(f.water, x, z) < 0 ? sample(f.waterY, x, z) : null;
}
