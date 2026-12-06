// Gera os miúdos (`src/lib/world/minor.ts`): `npx -y tsx tools/miudos.ts [alvo em metros]`.
// Preenchimento guloso: pega o ponto pisável da grade de 10 m mais longe de qualquer ponto que paga; se passa do
// alvo, põe um miúdo ali perto, em chão seco, alcançável a pé, fora de água e de colisor e longe de outras peças;
// repete. Só imprime: cole o resultado em `DATA` de minor.ts. Pra refazer, esvazie `DATA` antes (os miúdos
// que já existem viram colisor e peça do mundo, e a conta sairia diferente).
import { HALF, roadDist } from "../src/lib/world/layout";
import { DENSITY_STEP, payoffReport, payoffs, reachFromRoad } from "../src/lib/density";
import { groundAt, waterLevel } from "../src/lib/world/field";
import { MINOR_CYCLE, minors, type MinorKind } from "../src/lib/world/minor";
import { world } from "../src/lib/world/world";

if (minors().length > 0) {
  console.error("minor.ts já tem miúdos: esvazie DATA e rode de novo.");
  process.exit(1);
}

const TARGET = Number(process.argv[2] ?? 45);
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
