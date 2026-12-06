import { describe, expect, it } from "vitest";
import { reachFromRoad } from "../density";
import { FIELD_STEP, field, sample } from "./field";
import { roadDist, ROADS } from "./layout";
import { MINOR_BESIDE_TRAIL, minors } from "./minor";
import { FOREST_DENSE } from "./signReach";
import { WAYMARKS } from "./sites";
import { pathField, ROAD_HALF, TRAIL_CLEAR, TRAIL_FADE, TRAIL_HALF, TRAIL_FIELD, TRAIL_SEE, trailDist, trailField, trailFieldDist, trailMeters, trails, trailSigns, TRAIL_VIAS, type TrailPt } from "./trails";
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

/** Teto de metros de trilha (soma das polilinhas, com a rede do farol e as vias): ~2.486 m hoje; mais que 2.500 m tem de ser decisão, não deriva.
 * Eram 2.293 m (teto de 2.300) até os 16 miúdos de mata da rodada 12: a regra dá uma trilha de borda a cada miúdo em mata densa
 * (+193 m), sem mexer nas vias nem no alcance de ninguém. */
const MAX_METERS = 2500;

describe("trilhas pisadas na mata", () => {
  const list = trails();
  const bordas = list.filter((t) => t.role === "borda");
  const alvos = [
    ...minors().filter((m) => dense(m.x, m.z) && !MINOR_BESIDE_TRAIL.has(m.kind)).map((m) => ({ kind: "miudo" as const, id: m.id, x: m.x, z: m.z })),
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

  // Os 18 usáveis de mata da rodada 14 (jirau, árvore oca, ossada) não pedem trilha de borda: o teto de metros não sobe. Em troca, a
  // regra deles é mais forte que "tem uma trilha até a borda": moram AO PÉ de uma trilha que já existe (a 3,2 m, o raio que a busca
  // deixa livre em volta de um miúdo, a 6,5 m do eixo), então se chega a eles andando pela rede.
  it("jirau, árvore oca e ossada moram a 3,2 a 6,5 m do eixo de uma trilha que já existe", () => {
    const beside = minors().filter((m) => MINOR_BESIDE_TRAIL.has(m.kind));
    expect(beside).toHaveLength(70); // 18 da rodada 14 + 34 da 15 + 18 da 16 (6 jiraus, 6 árvores ocas, 6 ossadas): conteúdo novo, nenhum metro de trilha novo
    for (const m of beside) {
      const d = trailDist(m.x, m.z);
      expect(d, `${m.kind}#${m.id} ${m.x},${m.z}`).toBeGreaterThanOrEqual(3.2);
      expect(d, `${m.kind}#${m.id} ${m.x},${m.z}`).toBeLessThanOrEqual(6.5);
      expect(bordas.some((q) => q.target.kind === "miudo" && q.target.id === m.id)).toBe(false);
    }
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

  it("campo do filtro (pathField): a estrada entra como trilha larga, com a beira a ROAD_HALF do eixo; longe dela é o trailField", () => {
    const p = pathField();
    const f = trailField();
    expect(p.n).toBe(f.n);
    const tol = (p.step * Math.SQRT2) / 2 + p.reach / 255;
    let axis = 0;
    let edge = 0;
    for (const road of ROADS) {
      for (let i = 1; i < road.length; i++) {
        const a = road[i - 1];
        const b = road[i];
        const len = dist(a, b);
        const nx = -(b.z - a.z) / Math.max(len, 1e-6);
        const nz = (b.x - a.x) / Math.max(len, 1e-6);
        for (let u = 0.1; u < 1; u += 0.2) {
          const x = a.x + (b.x - a.x) * u;
          const z = a.z + (b.z - a.z) * u;
          // no eixo e em todo o leito: distância 0 (pro filtro é o miolo da trilha)
          expect(trailFieldDist(p, x, z), `eixo ${x.toFixed(0)},${z.toFixed(0)}`).toBeLessThanOrEqual(tol);
          axis++;
          // na beira de verdade, o campo vale a meia largura da trilha: é ali que o filtro risca
          const ex = x + nx * ROAD_HALF;
          const ez = z + nz * ROAD_HALF;
          // (só onde esta é a única via por perto: em curva e cruzamento outra beira chega antes)
          if (Math.abs(roadDist(ex, ez) - ROAD_HALF) > 0.02 || trailDist(ex, ez) < TRAIL_FIELD.reach + 1) continue;
          expect(Math.abs(trailFieldDist(p, ex, ez) - TRAIL_HALF), `beira ${ex.toFixed(0)},${ez.toFixed(0)}`).toBeLessThanOrEqual(tol);
          edge++;
        }
      }
    }
    expect(axis).toBeGreaterThan(50);
    expect(edge).toBeGreaterThan(25);
    // a estrada só ACRESCENTA: nenhum texel fica mais longe do que no campo só de trilhas, e longe dela é igual
    let same = 0;
    for (let k = 0; k < p.data.length; k += 131) {
      expect(p.data[k]).toBeGreaterThanOrEqual(f.data[k]);
      const x = p.min + (k % p.n) * p.step;
      const z = p.min + Math.floor(k / p.n) * p.step;
      if (roadDist(x, z) > ROAD_HALF + TRAIL_FIELD.reach) {
        expect(p.data[k]).toBe(f.data[k]);
        same++;
      }
    }
    expect(same).toBeGreaterThan(10000);
  });

  it("o campo marca o que é estrada: 255 no eixo de toda estrada, 0 no campo só de trilhas e na trilha longe de estrada", () => {
    const p = pathField();
    const f = trailField();
    expect(p.road.length).toBe(p.data.length);
    expect(f.road.every((v) => v === 0)).toBe(true);
    const at = (x: number, z: number): number => p.road[Math.round((z - p.min) / p.step) * p.n + Math.round((x - p.min) / p.step)];
    let onRoad = 0;
    for (const road of ROADS) {
      for (let i = 1; i < road.length; i++) {
        const a = road[i - 1];
        const b = road[i];
        const mx = (a.x + b.x) / 2;
        const mz = (a.z + b.z) / 2;
        // (a trilha do pico é estrada no traçado mas pode cruzar trilha pisada: no meio do trecho vale a estrada)
        if (trailDist(mx, mz) > ROAD_HALF) {
          expect(at(mx, mz), `meio do trecho ${mx.toFixed(0)},${mz.toFixed(0)}`).toBe(255);
          onRoad++;
        }
      }
    }
    expect(onRoad).toBeGreaterThan(10);
    // ponto de trilha pisada a mais de 10 m de qualquer estrada: é trilha
    let onTrail = 0;
    for (const t of trails()) {
      for (const pt of t.pts) {
        if (roadDist(pt.x, pt.z) < 10) continue;
        expect(at(pt.x, pt.z), `trilha ${pt.x.toFixed(0)},${pt.z.toFixed(0)}`).toBe(0);
        onTrail++;
      }
    }
    expect(onTrail).toBeGreaterThan(100);
  });

  it("campo de distância (o que o filtro lê pra desenhar a trilha): concorda com trailDist perto do eixo e vale 0 longe", () => {
    const f = trailField();
    expect(f.data.length).toBe(f.n * f.n);
    expect(f.min + (f.n - 1) * f.step).toBeCloseTo(-f.min, 6);
    // erro de ler o texel mais perto (meia diagonal) mais o de guardar em 8 bits
    const tol = (f.step * Math.SQRT2) / 2 + f.reach / 255;
    let seen = 0;
    for (const t of list) {
      for (let i = 1; i < t.pts.length; i += 3) {
        const a = t.pts[i - 1];
        const b = t.pts[i];
        const nx = -(b.z - a.z) / Math.max(dist(a, b), 1e-6);
        const nz = (b.x - a.x) / Math.max(dist(a, b), 1e-6);
        for (const d of [0, 0.4, 0.9, 1.5]) {
          const x = a.x + nx * d;
          const z = a.z + nz * d;
          const real = trailDist(x, z);
          if (real >= TRAIL_FADE) continue;
          expect(Math.abs(trailFieldDist(f, x, z) - real), `${x.toFixed(1)},${z.toFixed(1)}`).toBeLessThanOrEqual(tol);
          seen++;
        }
      }
    }
    expect(seen).toBeGreaterThan(1000);
    // longe de toda trilha o campo é 0 (o filtro nem desenha), e o miolo cabe folgado no alcance do campo
    const far = list[0].pts[0];
    expect(trailDist(far.x + 40, far.z + 40) === Infinity ? trailFieldDist(f, far.x + 40, far.z + 40) : f.reach).toBeCloseTo(f.reach, 6);
    let empty = 0;
    for (let k = 0; k < f.data.length; k += 97) if (f.data[k] === 0) empty++;
    expect(empty / (f.data.length / 97)).toBeGreaterThan(0.8);
    expect(TRAIL_HALF * 2).toBeLessThan(TRAIL_FIELD.reach);
    // o texel não pode ser mais largo que o miolo: senão a beira interpolada anda mais que a própria trilha
    expect(TRAIL_FIELD.step).toBeLessThanOrEqual(TRAIL_HALF);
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
