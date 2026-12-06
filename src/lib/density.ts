/**
 * Quão cheio é o vale, em número. "Mapa médio porém ultra denso" vira medida: de cada ponto onde o besteiro
 * consegue pisar, a que distância está a coisa mais próxima? Dois relatórios:
 * - `densityReport`: o CENÁRIO (lugar, achado, gente, bicho e peça de construção): quanta coisa existe;
 * - `payoffReport`: só o que PAGA (se interage e rende algo): quanto conteúdo importa;
 * - `namedReport`: só o que tem NOME e história (lugar, achado, santuário, marco e miúdo com texto próprio), sem
 *   bicho nem gente: o piso honesto de "tem algo pra ler ou achar aqui".
 * - `visibleReport`: o que se VÊ de onde estou (placa visível: alcance, relevo, mata), não só o que existe.
 * Puro e determinístico: `tools/densidade.ts` imprime, `density.test.ts` trava.
 */
import { createOverworld, shrines } from "./overworld";
import { minorText } from "./rpg/minorRewards";
import { npcs } from "./rpg/story";
import { field, groundAt, sample } from "./world/field";
import { finds } from "./world/finds";
import { HALF, PLACES, place } from "./world/layout";
import { beaconSign } from "./world/beacons";
import { matas, mataSign } from "./world/matas";
import { MINOR_SIGN, minors } from "./world/minor";
import { findSign, FIXED_SIGN, FOREST_DENSE, FOREST_MAX, seen, type Sign } from "./world/signReach";
import { peakRing } from "./world/peakRing";
import { SCENERY, scenerySign } from "./world/scenery";
import { trailSigns } from "./world/trails";
import { WAYMARKS } from "./world/sites";
import { world } from "./world/world";

export type Thing = { x: number; z: number; type: "lugar" | "achado" | "santuario" | "gente" | "bicho" | "obra" };

/** Passo da busca a pé e da grade de medida (m). */
const WALK_STEP = 2;
export const DENSITY_STEP = 10;

let reachCache: ((x: number, z: number) => boolean) | null = null;

/**
 * Busca em largura a pé, a partir da Estrada do Sul, numa grade de 2 m: anda se não bate em nada e a subida
 * não é parede. Devolve se um ponto cai numa célula alcançada. Guardada: o mundo é um só (a busca roda uma vez por processo).
 */
export function reachFromRoad(): (x: number, z: number) => boolean {
  if (reachCache) return reachCache;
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
  reachCache = (x, z) => seen[idx(x, z)] === 1;
  return reachCache;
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

// ---- o que se vê --------------------------------------------------------------------------

/**
 * Alcance (m) das pedras do cume como sinal: os menires altos a 44 m se leem no print 78; o marco baixo (1,1 m) só de perto, como um
 * miúdo. O portal: 36 m, a maior distância em que ele lê em print (20, 30 e 36 m leem, a 44 m não; rodada 16, antes 60 m).
 */
export const RING_SIGN_RANGE = { portal: 36, tall: 44, low: 12 } as const;

/** As pedras do anel do cume: fixas, altas e a porta do duelo. Contam como "cume" (o duelo paga). */
export function ringSigns(): Sign[] {
  return peakRing().stones.map((s) => ({
    x: s.x,
    z: s.z,
    top: Math.max(0.5, s.rise),
    range: s.portal ? RING_SIGN_RANGE.portal : s.low ? RING_SIGN_RANGE.low : RING_SIGN_RANGE.tall,
    type: "cume",
  }));
}

/**
 * O sinal de cada coisa que paga. Só os FIXOS contam por padrão (lugar, achado, santuário, marco, miúdo): gente e
 * bicho andam, então não seguram a medida. `moving` os inclui (a medida antiga, só pra comparar). `guides` (padrão)
 * soma as trilhas da mata (`trails.ts`, vistas a até 8 m), os faróis de mata (`beacons.ts`, por cima da copa), as seis
 * peças altas de campo aberto (`scenery.ts`) e as pedras do anel do cume (`ringSigns`).
 */
export function signs(moving = false, guides = true): Sign[] {
  const out: Sign[] = [];
  for (const p of PLACES) out.push({ x: p.x, z: p.z, type: "lugar", ...FIXED_SIGN.lugar });
  for (const f of finds()) out.push(findSign(f));
  for (const k of shrines()) out.push({ x: k.x, z: k.z, type: "santuario", ...FIXED_SIGN.santuario });
  if (moving) {
    for (const n of npcs()) out.push({ x: n.x, z: n.z, type: "gente", ...FIXED_SIGN.gente });
    for (const a of createOverworld(1).combat.actors) if (a.zone === "mundo") out.push({ x: a.pos.x, z: a.pos.z, type: "bicho", ...FIXED_SIGN.bicho });
  }
  for (const m of WAYMARKS) out.push({ x: m.x, z: m.z, type: "marco", ...FIXED_SIGN.marco });
  for (const m of minors()) out.push({ x: m.x, z: m.z, type: "miudo", ...MINOR_SIGN[m.kind] });
  if (guides) {
    out.push(...ringSigns(), ...trailSigns(), ...SCENERY.map(scenerySign), ...matas().map(mataSign));
    for (const m of WAYMARKS) if (m.beacon) out.push(beaconSign(m.x, m.z, m.beacon));
  }
  return out;
}

/**
 * O corte do crítico da rodada 14: só o que PAGA ou tem NOME. Sem as trilhas (sinal rasteiro, que o jogador não vê de longe) e sem as
 * coisas de mata (`matas.ts`, que só se veem e não rendem nada). Ficam lugar, achado, santuário, marco, miúdo, farol e cenário alto.
 */
export function payingSigns(): Sign[] {
  return signs().filter((g) => g.type !== "trilha" && g.type !== "mata");
}

/** As faixas de x (m, de oeste a leste) em que o crítico contou os pontos cegos. */
export const BLIND_BANDS: readonly (readonly [number, number])[] = [[-300, -220], [-220, -140], [-140, -60], [-60, 20], [20, 100], [100, 180], [180, 300]];

/** Pontos pisáveis sem nada à vista (distância `Infinity`) por faixa de `BLIND_BANDS`, e o total. */
export function blindByBand(v: Pick<VisibleReport, "holes">): { bands: number[]; total: number } {
  const blind = v.holes.filter((h) => !Number.isFinite(h.d));
  return { bands: BLIND_BANDS.map(([a, b]) => blind.filter((h) => h.x >= a && h.x < b).length), total: blind.length };
}

export type VisibleReport = {
  walkableHa: number;
  count: number;
  /** Distância (m) até o sinal visível mais próximo; `Infinity` onde não se vê nenhum. Mediana e p90 de TODOS os pontos. */
  median: number;
  p90: number;
  /** Maior distância entre os pontos onde algo se vê. */
  max: number;
  /** Fração dos pontos pisáveis sem nada à vista. */
  nothing: number;
  /** A mesma fração, só dos pontos EM ABERTO (máscara de mata ≤ `FOREST_DENSE`), contra todos os pontos pisáveis. */
  nothingOpen: number;
  /** E dos pontos DENTRO de mata densa (`nothing` = `nothingOpen` + `nothingForest`). */
  nothingForest: number;
  /** De um ponto sem nada à vista, quanto se anda em linha reta (m) até um ponto pisável de onde se vê algo. */
  walkToSee: { median: number; p90: number; max: number };
  /** Pontos sem nada à vista ou com o mais próximo além de `holeOver` m, do pior pro melhor. */
  holes: { x: number; z: number; d: number }[];
};

/**
 * "O que se VÊ de onde estou": de cada ponto da mesma grade, distância ao sinal FIXO visível mais próximo (alcance do
 * sinal, relevo e no máximo `FOREST_MAX` de mata densa no caminho: um modelo, não árvore por árvore).
 */
export function visibleReport(holeOver = 75, list: readonly Sign[] = signs(), forestMax = FOREST_MAX): VisibleReport {
  const reach = reachFromRoad();
  const dist: number[] = [];
  const holes: { x: number; z: number; d: number }[] = [];
  const pts: { x: number; z: number; d: number; dense: boolean }[] = [];
  for (let x = -HALF + DENSITY_STEP; x < HALF; x += DENSITY_STEP) {
    for (let z = -HALF + DENSITY_STEP; z < HALF; z += DENSITY_STEP) {
      if (!reach(x, z)) continue;
      let d = Infinity;
      for (const s of list) {
        if (Math.hypot(s.x - x, s.z - z) >= d) continue;
        const v = seen(x, z, s, forestMax);
        if (v !== null && v < d) d = v;
      }
      dist.push(d);
      pts.push({ x, z, d, dense: sample(field().forest, x, z) > FOREST_DENSE });
      if (d > holeOver) holes.push({ x, z, d });
    }
  }
  dist.sort((a, b) => a - b);
  holes.sort((a, b) => b.d - a.d);
  const seenOnly = dist.filter((d) => Number.isFinite(d));
  const sees = pts.filter((p) => Number.isFinite(p.d));
  const walk = pts
    .filter((p) => !Number.isFinite(p.d))
    .map((p) => Math.min(...sees.map((o) => Math.hypot(o.x - p.x, o.z - p.z))))
    .sort((a, b) => a - b);
  const blind = pts.filter((p) => !Number.isFinite(p.d));
  return {
    walkableHa: (dist.length * DENSITY_STEP * DENSITY_STEP) / 10000,
    count: list.length,
    median: quantile(dist, 0.5),
    p90: quantile(dist, 0.9),
    max: seenOnly.length ? seenOnly[seenOnly.length - 1] : Infinity,
    nothing: (dist.length - seenOnly.length) / dist.length,
    nothingOpen: blind.filter((p) => !p.dense).length / dist.length,
    nothingForest: blind.filter((p) => p.dense).length / dist.length,
    walkToSee: walk.length ? { median: quantile(walk, 0.5), p90: quantile(walk, 0.9), max: walk[walk.length - 1] } : { median: 0, p90: 0, max: 0 },
    holes,
  };
}
