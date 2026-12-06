// Procura onde pôr as seis peças de cenário alto (`SCENERY` em src/lib/world/scenery.ts): `npx -y tsx tools/cenario.ts`.
// Guloso sobre a grade de medida (`visibleReport`): a cada passo, o (tipo, ponto) que mais tira pontos de "nada à vista"
// (peso 1,6) ou de "mais de 30 m do sinal mais próximo" (peso 1), no máximo duas de cada tipo e 40 m entre elas.
// Depois sugere, por peça, o miúdo existente do tipo certo que menos faz falta onde está (perda baixa, depois mais perto),
// sem tocar nos que um bilhete aponta. A saída é só sugestão: confira com `npx vitest run src/lib/world`.
import { DENSITY_STEP, reachFromRoad, signs } from "../src/lib/density";
import { ALFORJE_NOTES, ALJAVA_NOTES, ESCONDERIJO_NOTES } from "../src/lib/rpg/minorLore";
import { field, FIELD_EDGE, FIELD_N, FIELD_STEP, sample } from "../src/lib/world/field";
import { finds } from "../src/lib/world/finds";
import { HALF } from "../src/lib/world/layout";
import { minors } from "../src/lib/world/minor";
import { SCENERY_KIND, sceneryRange, type SceneryKind } from "../src/lib/world/scenery";
import { seen, type Sign } from "../src/lib/world/signReach";
import { WAYMARKS } from "../src/lib/world/sites";

const kinds = Object.keys(SCENERY_KIND) as SceneryKind[];
const sign = (kind: SceneryKind, x: number, z: number): Sign => ({ x, z, type: "cenario", top: SCENERY_KIND[kind].top, range: sceneryRange(SCENERY_KIND[kind].width) });
const reach = reachFromRoad();
const base = signs().filter((s) => s.type !== "cenario");
const f = field();
const idx = (v: number): number => Math.min(FIELD_N - 1, Math.max(0, Math.round((v + FIELD_EDGE) / FIELD_STEP)));
const nearest = (x: number, z: number, list: readonly Sign[]): number => {
  let d = Infinity;
  for (const s of list) {
    if (Math.hypot(s.x - x, s.z - z) >= d) continue;
    const v = seen(x, z, s);
    if (v !== null && v < d) d = v;
  }
  return d;
};
const pts: { x: number; z: number; d: number }[] = [];
for (let x = -HALF + DENSITY_STEP; x < HALF; x += DENSITY_STEP) for (let z = -HALF + DENSITY_STEP; z < HALF; z += DENSITY_STEP) if (reach(x, z)) pts.push({ x, z, d: nearest(x, z, base) });
const median = (): number => pts.map((p) => p.d).sort((a, b) => a - b)[Math.floor((pts.length - 1) / 2)];

const fl = finds();
const cand: { x: number; z: number }[] = [];
for (let x = -HALF + 24; x <= HALF - 24; x += 6) {
  for (let z = -HALF + 24; z <= HALF - 24; z += 6) {
    const k = idx(z) * FIELD_N + idx(x);
    if (!reach(x, z) || f.forest[k] > 0.2 || f.water[k] < 4 || f.place[k] <= 6 || f.road[k] <= 6) continue;
    if ([[4, 0], [-4, 0], [0, 4], [0, -4]].some(([dx, dz]) => Math.abs(sample(f.height, x + dx, z + dz) - sample(f.height, x, z)) > 1.2)) continue;
    if (fl.some((a) => Math.hypot(a.x - x, a.z - z) < 14) || WAYMARKS.some((a) => Math.hypot(a.x - x, a.z - z) < 14)) continue;
    cand.push({ x, z });
  }
}
console.error(`antes: mediana ${median().toFixed(1)} m, ${pts.filter((p) => !Number.isFinite(p.d)).length} pontos sem nada, ${cand.length} candidatos`);

const count: Record<SceneryKind, number> = { moinho: 0, forca: 0, cruzeiro: 0 };
const picks: { kind: SceneryKind; x: number; z: number }[] = [];
for (let n = 0; n < 6; n++) {
  let best: { kind: SceneryKind; x: number; z: number; g: number } | null = null;
  for (const c of cand) {
    if (picks.some((t) => Math.hypot(t.x - c.x, t.z - c.z) < 40)) continue;
    for (const kind of kinds) {
      if (count[kind] >= 2) continue;
      const s = sign(kind, c.x, c.z);
      let g = 0;
      for (const p of pts) {
        if (Math.hypot(p.x - c.x, p.z - c.z) > s.range || (Number.isFinite(p.d) && p.d <= 30)) continue;
        const v = seen(p.x, p.z, s);
        if (v === null) continue;
        if (!Number.isFinite(p.d)) g += 1.6;
        else if (v <= 30) g += 1;
      }
      if (!best || g > best.g) best = { kind, x: c.x, z: c.z, g };
    }
  }
  if (!best) break;
  count[best.kind]++;
  picks.push(best);
  const s = sign(best.kind, best.x, best.z);
  for (const p of pts) {
    if (Math.hypot(p.x - s.x, p.z - s.z) > s.range) continue;
    const v = seen(p.x, p.z, s);
    if (v !== null && v < p.d) p.d = v;
  }
  console.log(`${n + 1} ${best.kind} ${best.x},${best.z} ganho ${best.g.toFixed(1)} · mediana ${median().toFixed(1)} · sem nada ${((pts.filter((p) => !Number.isFinite(p.d)).length / pts.length) * 100).toFixed(2)}%`);
}

const targeted = new Set<number>();
for (const n of [...ALJAVA_NOTES, ...ALFORJE_NOTES, ...ESCONDERIJO_NOTES]) if (n.target.type === "miudo") targeted.add(n.target.id);
const all = [...base, ...picks.map((p) => sign(p.kind, p.x, p.z))];
const used = new Set<number>();
for (const p of picks) {
  const want = SCENERY_KIND[p.kind].foot;
  const loss = (id: number): number => {
    const m = minors()[id];
    const mine = all.find((s) => s.type === "miudo" && s.x === m.x && s.z === m.z);
    const without = all.filter((s) => s !== mine);
    let l = 0;
    for (const q of pts) {
      if (Math.hypot(q.x - m.x, q.z - m.z) > 12) continue;
      const a = nearest(q.x, q.z, all);
      const b = nearest(q.x, q.z, without);
      if (!Number.isFinite(b) && Number.isFinite(a)) l += 3;
      else if (b > 30 && a <= 30) l += 1;
    }
    return l;
  };
  const el = minors()
    .filter((m) => m.kind === want && !targeted.has(m.id) && !used.has(m.id))
    .map((m) => ({ id: m.id, l: loss(m.id), d: Math.hypot(m.x - p.x, m.z - p.z) }))
    .sort((a, b) => a.l - b.l || a.d - b.d);
  used.add(el[0].id);
  console.log(`${p.kind} ${p.x},${p.z}: miúdo #${el[0].id} (perda ${el[0].l}, a ${el[0].d.toFixed(0)} m); outros ${el.slice(1, 4).map((e) => `#${e.id}/${e.l}/${e.d.toFixed(0)}m`).join(" ")}`);
}
