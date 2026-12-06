import { describe, expect, it } from "vitest";
import { reachFromRoad } from "../density";
import { FIELD_STEP, field, sample } from "./field";
import { minors } from "./minor";
import { FOREST_DENSE } from "./signReach";
import { WAYMARKS } from "./sites";
import { TRAIL_CLEAR, TRAIL_FADE, TRAIL_HALF, TRAIL_SEE, trailAt, trailDist, trailMeters, trails, trailSigns, TRAIL_VIAS, type TrailPt } from "./trails";
import { world } from "./world";

const dense = (x: number, z: number): boolean => sample(field().forest, x, z) > FOREST_DENSE;
const dist = (a: TrailPt, b: TrailPt): number => Math.hypot(a.x - b.x, a.z - b.z);
/** Pontos de uma trilha a cada ~`step` m (por segmento), pra andar nela. */
function walk(pts: readonly TrailPt[], step: number): TrailPt[] {
  const out: TrailPt[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const len = dist(pts[i - 1], pts[i]);
    if (len < 1e-6) continue;
    for (let s = step; s < len + 1e-6; s += step) out.push({ x: pts[i - 1].x + ((pts[i].x - pts[i - 1].x) * Math.min(s, len)) / len, z: pts[i - 1].z + ((pts[i].z - pts[i - 1].z) * Math.min(s, len)) / len });
  }
  return out;
}

/** Teto de metros de trilha (soma das polilinhas, com a rede do farol e as vias): ~2.290 m hoje; mais que 2.300 m tem de ser decisão, não deriva. */
const MAX_METERS = 2300;

describe("trilhas pisadas na mata", () => {
  const list = trails();
  const bordas = list.filter((t) => t.role === "borda");
  const alvos = [
    ...minors().filter((m) => dense(m.x, m.z)).map((m) => ({ kind: "miudo" as const, id: m.id, x: m.x, z: m.z })),
    ...WAYMARKS.flatMap((m, i) => (dense(m.x, m.z) ? [{ kind: "marco" as const, id: i, x: m.x, z: m.z }] : [])),
  ];

  it("todo miúdo e todo marco dentro de mata densa tem trilha, e a trilha termina a até 3 m dele", () => {
    expect(alvos.length).toBeGreaterThan(20);
    for (const a of alvos) {
      const t = bordas.find((q) => q.target.kind === a.kind && q.target.id === a.id);
      expect(t, `${a.kind} ${a.id} ${a.x},${a.z}`).toBeDefined();
      if (t) expect(dist(t.pts[0], a), `${a.kind} ${a.id}`).toBeLessThanOrEqual(3);
    }
    expect(bordas).toHaveLength(alvos.length);
  });

  it("toda trilha começa fora de mata densa, na estrada, ou emenda numa trilha que já começou", () => {
    list.forEach((t, i) => {
      const end = t.pts[t.pts.length - 1];
      const at = `${t.target.kind} ${t.target.id} → ${end.x.toFixed(0)},${end.z.toFixed(0)}`;
      if (t.joins >= 0) {
        expect(t.joins, at).toBeLessThan(i);
        expect(Math.min(...list[t.joins].pts.map((p) => dist(p, end))), `${at}: emenda`).toBeLessThanOrEqual(3);
      } else {
        const outside = !dense(end.x, end.z) || sample(field().road, end.x, end.z) <= 3;
        expect(outside, at).toBe(true);
      }
    });
  });

  it("é pisável do começo ao fim: sem água, sem parede, e o chão alcançável a pé (o próprio alvo é colisor)", () => {
    const reach = reachFromRoad();
    for (const t of list) {
      const at = `${t.target.kind} ${t.target.id}`;
      const pts = walk(t.pts, 2);
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        expect(sample(field().water, p.x, p.z), `${at} água ${p.x.toFixed(0)},${p.z.toFixed(0)}`).toBeGreaterThan(0.5);
        if (i > 0) {
          const dh = Math.abs(sample(field().height, p.x, p.z) - sample(field().height, pts[i - 1].x, pts[i - 1].z));
          expect(dh / dist(p, pts[i - 1]), `${at} encosta`).toBeLessThanOrEqual(1.3);
        }
        if (dist(p, t.pts[0]) > 4) expect(reach(p.x, p.z), `${at} alcançável ${p.x.toFixed(0)},${p.z.toFixed(0)}`).toBe(true);
      }
    }
  });

  it(`o total de metros fica abaixo do teto de ${MAX_METERS} m, e a trilha existe (a de borda sozinha passa de 300 m)`, () => {
    const m = trailMeters();
    expect(trailMeters(bordas)).toBeGreaterThan(300);
    expect(m).toBeGreaterThan(trailMeters(bordas));
    expect(m).toBeLessThanOrEqual(MAX_METERS);
  });

  it("todo farol tem pelo menos uma trilha chegando nele, que sai da mata", () => {
    const faroisIdx = WAYMARKS.flatMap((m, i) => (m.beacon ? [i] : []));
    expect(faroisIdx.length).toBeGreaterThanOrEqual(5);
    for (const mi of faroisIdx) {
      const m = WAYMARKS[mi];
      const t = list.find((q) => q.target.kind === "marco" && q.target.id === mi);
      expect(t, `trilha do farol ${mi}`).toBeDefined();
      if (!t) continue;
      expect(dist(t.pts[0], m), `farol ${mi}`).toBeLessThanOrEqual(3);
      // (o farol 21 emenda numa trilha de outro alvo a ~4 m: curta, mas chega)
      expect(trailMeters([t]), `farol ${mi}: trilha de verdade`).toBeGreaterThan(3);
      // e dá pra seguir as emendas até a orla ou a estrada
      let at = t;
      for (let hops = 0; hops < 30 && at.joins >= 0; hops++) at = list[at.joins];
      const end = at.pts[at.pts.length - 1];
      expect(!dense(end.x, end.z) || sample(field().road, end.x, end.z) <= 3, `farol ${mi} sai da mata`).toBe(true);
    }
  });

  it("as vias passam por onde a medida ainda cegava: cada uma é fila de pontos, desemboca na orla ou na rede e soma só trilha nova", () => {
    const vias = list.filter((t) => t.role === "via");
    expect(vias.length).toBe(TRAIL_VIAS.length);
    expect(vias.length).toBeGreaterThan(20);
    for (const t of vias) {
      const end = t.pts[t.pts.length - 1];
      const chain = TRAIL_VIAS[t.target.id];
      expect(dist(t.pts[0], chain[0]), `via ${t.target.id}`).toBeLessThanOrEqual(1);
      expect(t.joins >= 0 || !dense(end.x, end.z) || sample(field().road, end.x, end.z) <= 3, `via ${t.target.id} desemboca`).toBe(true);
    }
  });

  it("trailAt: 1 no eixo, esmaece até 0 em `TRAIL_FADE` m, e 0 longe; trailDist concorda", () => {
    const p = list[0].pts[Math.floor(list[0].pts.length / 2)];
    expect(trailDist(p.x, p.z)).toBeLessThan(0.01);
    expect(trailAt(p.x, p.z)).toBeCloseTo(1, 5);
    expect(trailAt(p.x + 40, p.z + 40)).toBe(0);
    let last = 1;
    // anda de lado, longe da própria trilha: a faixa só desce
    const a = list[0].pts[1];
    const b = list[0].pts[2];
    const nx = -(b.z - a.z) / dist(a, b);
    const nz = (b.x - a.x) / dist(a, b);
    for (let d = 0; d <= TRAIL_FADE + 0.5; d += 0.25) {
      const v = Math.max(trailAt(a.x + nx * d, a.z + nz * d), 0);
      expect(v).toBeLessThanOrEqual(1);
      if (d >= 0.5) expect(v).toBeLessThanOrEqual(last + 0.3); // cruza a vizinhança de outra trilha nunca: só desce, com folga da curva
      last = v;
    }
    expect(TRAIL_HALF).toBeLessThan(TRAIL_FADE);
    expect(TRAIL_CLEAR).toBeGreaterThan(TRAIL_HALF);
  });

  it("nenhuma árvore, moita ou pedra nasce em cima da trilha", () => {
    for (const p of world().props) expect(trailDist(p.x, p.z), `${p.kind} ${p.x.toFixed(1)},${p.z.toFixed(1)}`).toBeGreaterThanOrEqual(TRAIL_CLEAR);
  });

  it("o sinal da trilha: pontos no eixo a cada ~3 m, ao nível do chão, visíveis a até 8 m", () => {
    const s = trailSigns();
    expect(s.length).toBeGreaterThan(trailMeters() / 3 - list.length * 2);
    for (const q of s) {
      expect(q.top).toBe(0);
      expect(q.range).toBe(TRAIL_SEE);
      expect(trailDist(q.x, q.z)).toBeLessThan(0.1);
    }
    expect(TRAIL_SEE).toBeLessThanOrEqual(8);
    expect(FIELD_STEP).toBe(2);
  });
});
