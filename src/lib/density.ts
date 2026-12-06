/**
 * Quão cheio é o vale, em número. "Mapa médio porém ultra denso" vira medida: de cada ponto onde o besteiro
 * consegue pisar, a que distância está a coisa mais próxima? Dois relatórios:
 * - `densityReport`: o CENÁRIO (lugar, achado, gente, bicho e peça de construção): quanta coisa existe;
 * - `payoffReport`: só o que PAGA (se interage e rende algo): quanto conteúdo importa;
 * - `namedReport`: só o que tem NOME e história (lugar, achado, santuário, marco e miúdo com texto próprio), sem
 *   bicho nem gente: o piso honesto de "tem algo pra ler ou achar aqui".
 * Puro e determinístico: `tools/densidade.ts` imprime, `density.test.ts` trava.
 */
import { createOverworld, shrines } from "./overworld";
import { minorText } from "./rpg/minorRewards";
import { npcs } from "./rpg/story";
import { groundAt } from "./world/field";
import { finds } from "./world/finds";
import { HALF, PLACES, place } from "./world/layout";
import { minors } from "./world/minor";
import { WAYMARKS } from "./world/sites";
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

/** Distância (m) de cada ponto pisável da grade de 10 m ao ponto mais próximo de `all`, e os que passam de `holeOver`. */
function gridDistances(all: readonly { x: number; z: number }[], holeOver: number): { dist: number[]; holes: { x: number; z: number; d: number }[] } {
  const reach = reachFromRoad();
  const dist: number[] = [];
  const holes: { x: number; z: number; d: number }[] = [];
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
  return { dist, holes };
}

const quantile = (sorted: readonly number[], f: number): number => sorted[Math.floor((sorted.length - 1) * f)];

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
  const all = things();
  const { dist, holes } = gridDistances(all, holeOver);
  const valleyHa = (2 * HALF) ** 2 / 10000;
  return {
    walkableHa: (dist.length * DENSITY_STEP * DENSITY_STEP) / 10000,
    propsPerHa: world().props.length / valleyHa,
    things: all.length,
    median: quantile(dist, 0.5),
    p90: quantile(dist, 0.9),
    max: quantile(dist, 1),
    holes,
  };
}

// ---- o que paga ---------------------------------------------------------------------------

export type PayoffType = "lugar" | "achado" | "santuario" | "gente" | "bicho" | "marco" | "miudo";
/** `named`: só os miúdos o trazem, dizendo se têm texto próprio. */
export type Payoff = { x: number; z: number; type: PayoffType; named?: boolean };

/**
 * Só o que se pode interagir e paga: lugar (descoberta), achado, santuário, gente, inimigo e bicho do mundo,
 * marco com inscrição e miúdo. Construção de cenário, mato e pedra solta não entram.
 */
export function payoffs(): Payoff[] {
  const out: Payoff[] = [];
  for (const p of PLACES) out.push({ x: p.x, z: p.z, type: "lugar" });
  for (const f of finds()) out.push({ x: f.x, z: f.z, type: "achado" });
  for (const k of shrines()) out.push({ x: k.x, z: k.z, type: "santuario" });
  for (const n of npcs()) out.push({ x: n.x, z: n.z, type: "gente" });
  for (const a of createOverworld(1).combat.actors) if (a.zone === "mundo") out.push({ x: a.pos.x, z: a.pos.z, type: "bicho" });
  for (const m of WAYMARKS) out.push({ x: m.x, z: m.z, type: "marco" });
  const ms = minors();
  for (const m of ms) out.push({ x: m.x, z: m.z, type: "miudo", named: minorText(m, ms) !== null });
  return out;
}

export type PayoffReport = {
  walkableHa: number;
  /** Quantos pontos pagam, no total. */
  count: number;
  /** Quantos de cada tipo. */
  byType: Record<PayoffType, number>;
  /** Distância (m) de um ponto pisável ao ponto que paga mais próximo. */
  median: number;
  p90: number;
  max: number;
  /** Pontos pisáveis a mais de `holeOver` metros de qualquer ponto que paga. */
  holes: { x: number; z: number; d: number }[];
};

export function payoffReport(holeOver = 75, list: readonly Payoff[] = payoffs()): PayoffReport {
  const { dist, holes } = gridDistances(list, holeOver);
  const byType: Record<PayoffType, number> = { lugar: 0, achado: 0, santuario: 0, gente: 0, bicho: 0, marco: 0, miudo: 0 };
  for (const t of list) byType[t.type]++;
  return {
    walkableHa: (dist.length * DENSITY_STEP * DENSITY_STEP) / 10000,
    count: list.length,
    byType,
    median: quantile(dist, 0.5),
    p90: quantile(dist, 0.9),
    max: quantile(dist, 1),
    holes,
  };
}

/** O que tem nome e história: lugar, achado, santuário, marco e os miúdos com texto próprio. Bicho e gente ficam de fora. */
export function namedPayoffs(): Payoff[] {
  return payoffs().filter((p) => p.type !== "bicho" && p.type !== "gente" && (p.type !== "miudo" || p.named === true));
}

export function namedReport(holeOver = 75): PayoffReport {
  return payoffReport(holeOver, namedPayoffs());
}
