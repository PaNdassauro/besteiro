/**
 * Quão cheio é o vale, em número. "Mapa médio porém ultra denso" vira medida: de cada ponto onde o besteiro
 * consegue pisar, a que distância está a coisa mais próxima (lugar, achado, gente, bicho, construção)?
 * Puro e determinístico: `tools/densidade.ts` imprime, `density.test.ts` trava.
 */
import { createOverworld, shrines } from "./overworld";
import { npcs } from "./rpg/story";
import { groundAt } from "./world/field";
import { finds } from "./world/finds";
import { HALF, PLACES, place } from "./world/layout";
import { world } from "./world/world";

export type Thing = { x: number; z: number; type: "lugar" | "achado" | "santuario" | "gente" | "bicho" | "obra" };

/** Passo da busca a pé e da grade de medida (m). */
const WALK_STEP = 2;
export const DENSITY_STEP = 10;

/**
 * Busca em largura a pé, a partir da Estrada do Sul, numa grade de 2 m: anda se não bate em nada e a subida
 * não é parede. Devolve se um ponto cai numa célula alcançada.
 */
export function reachFromRoad(): (x: number, z: number) => boolean {
  const w = world();
  const n = Math.floor((2 * HALF) / WALK_STEP);
  const idx = (x: number, z: number): number => Math.round((z + HALF) / WALK_STEP) * n + Math.round((x + HALF) / WALK_STEP);
  const seen = new Uint8Array(n * n);
  const start = place("estrada");
  const queue: [number, number][] = [[start.x, start.z - 20]];
  seen[idx(start.x, start.z - 20)] = 1;
  for (let head = 0; head < queue.length; head++) {
    const [x, z] = queue[head];
    for (const [dx, dz] of [[WALK_STEP, 0], [-WALK_STEP, 0], [0, WALK_STEP], [0, -WALK_STEP]] as const) {
      const nx = x + dx;
      const nz = z + dz;
      if (Math.abs(nx) > HALF - 6 || Math.abs(nz) > HALF - 6) continue;
      const k = idx(nx, nz);
      if (seen[k]) continue;
      if (Math.abs(groundAt(nx, nz) - groundAt(x, z)) > 2.2 || w.colliders.blocked(nx, nz, 0.4)) continue;
      seen[k] = 1;
      queue.push([nx, nz]);
    }
  }
  return (x, z) => seen[idx(x, z)] === 1;
}

/** Tudo que há pra ver ou fazer no vale (fora a cripta e o mato). */
export function things(): Thing[] {
  const out: Thing[] = [];
  for (const p of PLACES) out.push({ x: p.x, z: p.z, type: "lugar" });
  for (const f of finds()) out.push({ x: f.x, z: f.z, type: "achado" });
  for (const k of shrines()) out.push({ x: k.x, z: k.z, type: "santuario" });
  for (const n of npcs()) out.push({ x: n.x, z: n.z, type: "gente" });
  for (const a of createOverworld(1).combat.actors) if (a.zone === "mundo") out.push({ x: a.pos.x, z: a.pos.z, type: "bicho" });
  for (const s of world().sites) out.push({ x: s.x, z: s.z, type: "obra" });
  return out;
}

export type DensityReport = {
  /** Hectares onde dá pra pisar (grade de 10 m sobre o que a busca a pé alcança). */
  walkableHa: number;
  /** Plantas e pedras por hectare do vale inteiro. */
  propsPerHa: number;
  things: number;
  /** Distância (m) de um ponto pisável à coisa mais próxima. */
  median: number;
  p90: number;
  max: number;
  /** Pontos pisáveis a mais de `holeOver` metros de tudo. */
  holes: { x: number; z: number; d: number }[];
};

export function densityReport(holeOver = 80): DensityReport {
  const reach = reachFromRoad();
  const all = things();
  const dist: number[] = [];
  const holes: DensityReport["holes"] = [];
  for (let x = -HALF + DENSITY_STEP; x < HALF; x += DENSITY_STEP) {
    for (let z = -HALF + DENSITY_STEP; z < HALF; z += DENSITY_STEP) {
      if (!reach(x, z)) continue;
      let d = Infinity;
      for (const t of all) d = Math.min(d, Math.hypot(t.x - x, t.z - z));
      dist.push(d);
      if (d > holeOver) holes.push({ x, z, d });
    }
  }
  dist.sort((a, b) => a - b);
  const q = (f: number): number => dist[Math.floor((dist.length - 1) * f)];
  const valleyHa = (2 * HALF) ** 2 / 10000;
  return {
    walkableHa: (dist.length * DENSITY_STEP * DENSITY_STEP) / 10000,
    propsPerHa: world().props.length / valleyHa,
    things: all.length,
    median: q(0.5),
    p90: q(0.9),
    max: q(1),
    holes,
  };
}
