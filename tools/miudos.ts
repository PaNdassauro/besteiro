// Gera os miúdos (`src/lib/world/minor.ts`): `npx -y tsx tools/miudos.ts [alvo em metros]`.
// Preenchimento guloso: pega o ponto pisável da grade de 10 m mais longe de qualquer ponto que paga; se passa do
// alvo, põe um miúdo ali perto, em chão seco, alcançável a pé, fora de água e de colisor e longe de outras peças;
// repete. Só imprime: cole o resultado em `DATA` de minor.ts. Pra refazer, esvazie `DATA` antes (os miúdos
// que já existem viram colisor e peça do mundo, e a conta sairia diferente).
// `--mais N` ACRESCENTA N miúdos (ids novos no fim, os antigos não mexem) mirando a medida "o que se vê"
// (`visibleReport`): a cada vez, o lugar que mais tira ponto de chão de mais de 40 m do sinal visível mais perto.
// `--sem-trilha N` ACRESCENTA N miúdos de pedra riscada e alforje (a trilha é sinal rasteiro: o buraco que importa é o
// que sobra SEM ela) nos pontos sem nada à vista, com ou sem a trilha, contando mais o chão aberto que a mata. Imprime
// só as coordenadas, dentro de `DATA`; depois o `trilhas.ts` replana as vias, e o tipo de cada um (pedra, alforje) e os
// textos (`lore.ts`, `minorLore.ts`, alforje apontando a achado ou marco a até 200 m) se ajustam à mão.
import { HALF, roadDist } from "../src/lib/world/layout";
import { DENSITY_STEP, payoffReport, payoffs, reachFromRoad, signs, visibleReport } from "../src/lib/density";
import { seen } from "../src/lib/world/signReach";
import { field, groundAt, sample, waterLevel } from "../src/lib/world/field";
import { MINOR_CYCLE, MINOR_SIGN, minors, type MinorKind } from "../src/lib/world/minor";
import { world } from "../src/lib/world/world";
import { trailDist } from "../src/lib/world/trails";

const MAIS = process.argv.indexOf("--mais");
const SEM = process.argv.indexOf("--sem-trilha");
if (MAIS < 0 && SEM < 0 && process.argv.indexOf("--mata") < 0 && minors().length > 0) {
  console.error("minor.ts já tem miúdos: esvazie DATA e rode de novo.");
  process.exit(1);
}

const TARGET = Number(MAIS < 0 ? (process.argv[2] ?? 45) : 45);
/** Quão longe do ponto-buraco se aceita pôr o miúdo (m). */
const SEARCH = 14;
const reach = reachFromRoad();
const w = world();
const base = payoffs();

type P = { x: number; z: number };
const grid: (P & { d: number })[] = [];
for (let x = -HALF + DENSITY_STEP; x < HALF; x += DENSITY_STEP) {
  for (let z = -HALF + DENSITY_STEP; z < HALF; z += DENSITY_STEP) {
    if (!reach(x, z)) continue;
    let d = Infinity;
    for (const t of base) d = Math.min(d, Math.hypot(t.x - x, t.z - z));
    grid.push({ x, z, d });
  }
}

const chosen: { kind: MinorKind; x: number; z: number }[] = [];
const round1 = (v: number): number => Math.round(v * 10) / 10;

/** Chão seco, plano, alcançável, livre de colisor e longe de peças e de outros miúdos? */
function fits(x: number, z: number): boolean {
  if (Math.abs(x) > HALF - 8 || Math.abs(z) > HALF - 8) return false;
  if (!reach(x, z) || w.colliders.blocked(x, z, 1.4)) return false;
  if (roadDist(x, z) < 3) return false;
  const g = groundAt(x, z);
  for (const [dx, dz] of [[0, 0], [1.6, 0], [-1.6, 0], [0, 1.6], [0, -1.6]] as const) {
    if (waterLevel(x + dx, z + dz) !== null) return false;
    if (Math.abs(groundAt(x + dx, z + dz) - g) > 1.1) return false;
  }
  for (const s of w.sites) if (Math.hypot(s.x - x, s.z - z) < Math.hypot(s.w, s.d) / 2 + 2.5) return false;
  for (const c of chosen) if (Math.hypot(c.x - x, c.z - z) < 8) return false;
  return true;
}

/** O ponto livre mais perto de (x, z), em anéis de 1 m. */
function nearFree(x: number, z: number): P | null {
  for (let r = 0; r <= SEARCH; r += 1) {
    const n = Math.max(1, Math.round(r * 6));
    for (let k = 0; k < n; k++) {
      const a = (2 * Math.PI * k) / n + r * 0.7;
      const cx = round1(x + Math.cos(a) * r);
      const cz = round1(z + Math.sin(a) * r);
      if (fits(cx, cz)) return { x: cx, z: cz };
    }
  }
  return null;
}

/** Meta da medida nova: p90 de 40 m. */
const VIS = 40;

/** Acrescenta `n` miúdos aos que já existem, escolhendo o lugar que mais ajuda a medida "o que se vê". */
function addVisible(n: number): void {
  const start = minors().length;
  const fixed = signs();
  const pts: { x: number; z: number; d: number }[] = [];
  for (let x = -HALF + DENSITY_STEP; x < HALF; x += DENSITY_STEP) {
    for (let z = -HALF + DENSITY_STEP; z < HALF; z += DENSITY_STEP) {
      if (!reach(x, z)) continue;
      let d = Infinity;
      for (const t of fixed) {
        if (Math.hypot(t.x - x, t.z - z) >= d) continue;
        const v = seen(x, z, t);
        if (v !== null && v < d) d = v;
      }
      pts.push({ x, z, d });
    }
  }
  const cand: P[] = [];
  for (let x = -HALF + 8; x <= HALF - 8; x += 4) for (let z = -HALF + 8; z <= HALF - 8; z += 4) if (fits(x, z)) cand.push({ x, z });
  for (let k = 0; k < n; k++) {
    const kind = MINOR_CYCLE[(start + k) % MINOR_CYCLE.length];
    const sg = MINOR_SIGN[kind];
    let best: { c: P; score: number } | null = null;
    for (const c of cand) {
      if (!fits(c.x, c.z)) continue;
      const s0 = { x: c.x, z: c.z, top: sg.top, range: sg.range, type: "miudo" };
      let score = 0;
      for (const p of pts) {
        if (Math.hypot(p.x - c.x, p.z - c.z) > sg.range) continue;
        const v = seen(p.x, p.z, s0);
        if (v === null || v >= p.d) continue;
        if (p.d > VIS && v <= VIS) score += 1;
        else if (p.d === Infinity) score += 0.3;
        else if (p.d > VIS) score += 0.1;
      }
      if (!best || score > best.score) best = { c, score };
    }
    if (!best || best.score <= 0) break;
    const s0 = { x: best.c.x, z: best.c.z, top: sg.top, range: sg.range, type: "miudo" };
    for (const p of pts) {
      if (Math.hypot(p.x - best.c.x, p.z - best.c.z) > sg.range) continue;
      const v = seen(p.x, p.z, s0);
      if (v !== null && v < p.d) p.d = v;
    }
    chosen.push({ kind, ...best.c });
    console.error(`+${chosen.length} ${kind} ${best.c.x},${best.c.z} ganho ${best.score.toFixed(1)}`);
  }
  const ds = pts.map((p) => p.d).sort((a, b) => a - b);
  console.error(`depois (${start + chosen.length} miúdos): mediana ${ds[Math.floor((ds.length - 1) * 0.5)]} · p90 ${ds[Math.floor((ds.length - 1) * 0.9)]} · sem nada ${((ds.filter((d) => d === Infinity).length / ds.length) * 100).toFixed(1)}%`);
  for (const c of chosen) console.log(`  ["${c.kind}", ${c.x}, ${c.z}],`);
}

/** Peso do ponto cego SEM trilha (1 por ponto de mata): `--peso-b X` sobe quando o alvo é o chão sem a trilha. */
const WB = Number(process.argv[process.argv.indexOf("--peso-b") + 1] ?? 0.9) || 0.9;

/** Acrescenta `n` miúdos onde mais faltam sinais, com trilha (A) e sem trilha (B); o aberto pesa 2,5 e a mata 1. */
function addBlind(n: number): void {
  const withTrail = signs();
  const without = withTrail.filter((g) => g.type !== "trilha");
  const nearest = (x: number, z: number, list: typeof withTrail): number => {
    let d = Infinity;
    for (const t of list) {
      if (Math.hypot(t.x - x, t.z - z) >= d) continue;
      const v = seen(x, z, t);
      if (v !== null && v < d) d = v;
    }
    return d;
  };
  const pts: { x: number; z: number; a: number; b: number; dense: boolean }[] = [];
  const dense = field().forest;
  for (let x = -HALF + DENSITY_STEP; x < HALF; x += DENSITY_STEP) {
    for (let z = -HALF + DENSITY_STEP; z < HALF; z += DENSITY_STEP) {
      if (reach(x, z)) pts.push({ x, z, a: nearest(x, z, withTrail), b: nearest(x, z, without), dense: sample(dense, x, z) > 0.5 });
    }
  }
  const blind = (): typeof pts => pts.filter((p) => !Number.isFinite(p.a) || !Number.isFinite(p.b));
  const cand: P[] = [];
  const first = blind();
  for (let x = -HALF + 8; x <= HALF - 8; x += 4) {
    for (let z = -HALF + 8; z <= HALF - 8; z += 4) if (first.some((p) => Math.hypot(p.x - x, p.z - z) <= 11) && sample(field().place, x, z) > 2 && fits(x, z)) cand.push({ x, z });
  }
  const sg = MINOR_SIGN.pedra;
  for (let k = 0; k < n; k++) {
    let best: { c: P; g: number } | null = null;
    const cur = blind();
    for (const c of cand) {
      if (!fits(c.x, c.z)) continue;
      const s0 = { x: c.x, z: c.z, top: sg.top, range: sg.range, type: "miudo" };
      let g = 0;
      for (const p of cur) {
        if (Math.hypot(p.x - c.x, p.z - c.z) > sg.range || seen(p.x, p.z, s0) === null) continue;
        if (!Number.isFinite(p.a)) g += p.dense ? 1 : 2.5;
        if (!Number.isFinite(p.b)) g += p.dense ? WB : WB * 1.1;
      }
      if (!best || g > best.g) best = { c, g };
    }
    if (!best || best.g <= 0) break;
    const s0 = { x: best.c.x, z: best.c.z, top: sg.top, range: sg.range, type: "miudo" };
    for (const p of pts) {
      const v = Math.hypot(p.x - s0.x, p.z - s0.z) > sg.range ? null : seen(p.x, p.z, s0);
      if (v === null) continue;
      p.a = Math.min(p.a, v);
      p.b = Math.min(p.b, v);
    }
    chosen.push({ kind: "pedra", ...best.c });
    if ((k + 1) % 10 === 0) {
      const pc = (f: (p: (typeof pts)[number]) => boolean): string => ((pts.filter(f).length / pts.length) * 100).toFixed(2);
      console.error(`+${k + 1}: com trilha ${pc((p) => !Number.isFinite(p.a))}% · sem trilha ${pc((p) => !Number.isFinite(p.b))}%`);
    }
  }
  for (const c of chosen) console.log(`  [${c.x}, ${c.z}],`);
}

/**
 * `--mata 18t,42` simula coisas de mata (sinal fixo de alcance 12 m, topo `TOPO` m) postas no chão que a medida "sem trilhas"
 * ainda cega, em fases: `18t` = 18 usáveis, só a 3,4 a 6 m do eixo de uma trilha que já existe (sem trilha nova); `42` = 42 só
 * pra ver, em qualquer lugar a 4,6 m ou mais das trilhas. Cada uma a 18 m ou mais das outras (nada de papel de parede).
 * Imprime `[fase, x, z]` por linha e a curva (n → % sem nada, % na mata) na saída de erro.
 */
const TOPO = Number(process.env.TOPO ?? 3);
const RANGE = 12;
function addMata(plan: { n: number; trail: boolean }[]): void {
  const fixed = signs().filter((g) => g.type !== "trilha");
  const dense = field().forest;
  const pts: { x: number; z: number; d: number; dense: boolean }[] = [];
  for (let x = -HALF + DENSITY_STEP; x < HALF; x += DENSITY_STEP) {
    for (let z = -HALF + DENSITY_STEP; z < HALF; z += DENSITY_STEP) {
      if (!reach(x, z)) continue;
      let d = Infinity;
      for (const t of fixed) {
        if (Math.hypot(t.x - x, t.z - z) >= d) continue;
        const v = seen(x, z, t);
        if (v !== null && v < d) d = v;
      }
      pts.push({ x, z, d, dense: sample(dense, x, z) > 0.5 });
    }
  }
  const cand: (P & { td: number })[] = [];
  for (let x = -HALF + 8; x <= HALF - 8; x += 2) {
    for (let z = -HALF + 8; z <= HALF - 8; z += 2) {
      if (sample(field().place, x, z) <= 2 || !fits(x, z)) continue;
      cand.push({ x, z, td: trailDist(x, z) });
    }
  }
  const out: { phase: number; x: number; z: number }[] = [];
  const pc = (f: (p: (typeof pts)[number]) => boolean): string => ((pts.filter(f).length / pts.length) * 100).toFixed(2);
  plan.forEach((ph, phase) => {
    for (let k = 0; k < ph.n; k++) {
      let best: { c: P; g: number } | null = null;
      for (const c of cand) {
        const td = (c as P & { td: number }).td;
        if (ph.trail ? !(td >= 3.4 && td <= 6) : td < 4.6) continue;
        if (out.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < 18)) continue;
        const s0 = { x: c.x, z: c.z, top: TOPO, range: RANGE, type: "cenario" as const };
        let g = 0;
        for (const p of pts) {
          if (Number.isFinite(p.d) || Math.hypot(p.x - c.x, p.z - c.z) > RANGE) continue;
          if (seen(p.x, p.z, s0) !== null) g += p.dense ? 1.15 : 1;
        }
        if (!best || g > best.g) best = { c, g };
      }
      if (!best || best.g <= 0) break;
      out.push({ phase, ...best.c });
      const s0 = { x: best.c.x, z: best.c.z, top: TOPO, range: RANGE, type: "cenario" as const };
      for (const p of pts) {
        if (Math.hypot(p.x - s0.x, p.z - s0.z) > RANGE) continue;
        const v = seen(p.x, p.z, s0);
        if (v !== null && v < p.d) p.d = v;
      }
      if (out.length % 5 === 0 || k === ph.n - 1) console.error(`fase ${phase} +${out.length}: sem nada ${pc((p) => !Number.isFinite(p.d))}% · mata ${pc((p) => !Number.isFinite(p.d) && p.dense)}% (ganho ${best.g.toFixed(0)})`);
    }
  });
  for (const o of out) console.log(`${o.phase} ${o.x} ${o.z}`);
}

if (process.argv.indexOf("--mata") >= 0) {
  const spec = process.argv[process.argv.indexOf("--mata") + 1] ?? "18t,40";
  addMata(spec.split(",").map((t) => ({ n: parseInt(t, 10), trail: t.endsWith("t") })));
  process.exit(0);
}

if (SEM >= 0) {
  addBlind(Number(process.argv[SEM + 1] ?? 30));
  process.exit(0);
}

if (MAIS >= 0) {
  addVisible(Number(process.argv[MAIS + 1] ?? 15));
  process.exit(0);
}

const skipped: P[] = [];
for (;;) {
  let far = grid[0];
  for (const g of grid) if (g.d > far.d) far = g;
  if (far.d <= TARGET) break;
  const spot = nearFree(far.x, far.z);
  if (!spot) {
    skipped.push({ x: far.x, z: far.z });
    far.d = 0;
    continue;
  }
  chosen.push({ kind: MINOR_CYCLE[chosen.length % MINOR_CYCLE.length], ...spot });
  for (const g of grid) g.d = Math.min(g.d, Math.hypot(spot.x - g.x, spot.z - g.z));
}

const all = [...base, ...chosen.map((c) => ({ x: c.x, z: c.z, type: "miudo" as const }))];
const r = payoffReport(75, all);
const by: Record<string, number> = {};
for (const c of chosen) by[c.kind] = (by[c.kind] ?? 0) + 1;
console.error(`alvo ${TARGET} m: ${chosen.length} miúdos (${Object.entries(by).map(([k, n]) => `${k} ${n}`).join(", ")}); sem lugar: ${skipped.length}`);
console.error("pulados: " + skipped.map((s) => `${s.x},${s.z}`).join(" "));
console.error(`mediana ${r.median.toFixed(1)} · p90 ${r.p90.toFixed(1)} · máxima ${r.max.toFixed(1)}`);
for (const c of chosen) console.log(`  ["${c.kind}", ${c.x}, ${c.z}],`);
