import { describe, expect, it } from "vitest";
import { T } from "../tuning";
import { ColliderGrid } from "./collide";
import { groundAt, waterLevel } from "./field";
import { peakTrail, place } from "./layout";
import { LEAN_MAX, PORTAL_BACK, PORTAL_CLEAR, PORTAL_D, PORTAL_H, PORTAL_HALF, PORTAL_W, RING_GAP, RING_LOOSE, RING_MAX_SLOPE, RING_MOUTH, RING_STONES, peakRing, ringShapes, type RingStone } from "./peakRing";
import { world } from "./world";

const r = peakRing();
const slope = (x: number, z: number): number => Math.hypot(groundAt(x + 1.5, z) - groundAt(x - 1.5, z), groundAt(x, z + 1.5) - groundAt(x, z - 1.5)) / 3;
const dist = (s: RingStone): number => Math.hypot(s.x - r.cx, s.z - r.cz);
/** Os quatro cantos da planta da pedra, em planta (o x local cai na tangente). */
const corners = (s: RingStone): { x: number; z: number }[] =>
  ([[1, 1], [1, -1], [-1, 1], [-1, -1]] as const).map(([u, w]) => ({
    x: s.x + u * s.w * 0.5 * Math.cos(s.yaw) + w * s.d * 0.5 * Math.sin(s.yaw),
    z: s.z - u * s.w * 0.5 * Math.sin(s.yaw) + w * s.d * 0.5 * Math.cos(s.yaw),
  }));
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/** Pontos da polilinha da trilha do pico, de `from` a `to` metros de trilha ANTES do fim, a cada `step` m (do mais longe ao fim). */
function trailSamples(from: number, to: number, step = 0.25): { x: number; z: number }[] {
  const t = peakTrail();
  const out: { x: number; z: number }[] = [];
  for (let d = from; d >= to - 1e-9; d -= step) {
    let left = d;
    for (let i = t.length - 1; i > 0; i--) {
      const a = t[i - 1];
      const b = t[i];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len >= left) {
        const f = left / len;
        out.push({ x: b.x + (a.x - b.x) * f, z: b.z + (a.z - b.z) * f });
        break;
      }
      left -= len;
    }
  }
  return out;
}
/** Colisor só com as pedras do anel (o que `ringShapes` entrega). */
const stonesOnly = (): ColliderGrid => {
  const g = new ColliderGrid();
  for (const sh of ringShapes()) g.add(sh);
  return g;
};
const portalStones = (): [RingStone, RingStone] => {
  const [a, b] = r.stones.filter((s) => s.portal);
  return [a, b];
};
/** Meia diagonal da planta de uma pedra: raio do círculo que a cobre. */
const halfDiag = (s: RingStone): number => Math.hypot(s.w, s.d) / 2;

describe("a borda do cume (círculo de menires em volta da arena do dragão)", () => {
  it("o centro é o do Pico da Cinza, e o raio da regra é o da arena (`T.arenaR`)", () => {
    const p = place("pico");
    expect(r.cx).toBe(p.x);
    expect(r.cz).toBe(p.z);
    expect(r.arenaR).toBe(T.arenaR);
    expect(r.floor).toBeCloseTo(groundAt(p.x, p.z), 6);
  });

  it("são 14: 12 soltas e 2 do portal, sempre as mesmas", () => {
    expect(r.stones).toHaveLength(RING_STONES);
    expect(r.stones.filter((s) => s.portal)).toHaveLength(2);
    expect(r.stones.filter((s) => !s.portal)).toHaveLength(RING_LOOSE);
    expect(RING_STONES).toBeGreaterThanOrEqual(12);
    expect(RING_STONES).toBeLessThanOrEqual(16);
    expect(peakRing()).toBe(r);
  });

  // mudou: o portal saiu do anel (a trilha em espiral o mostrava de lado), então só as soltas ficam na faixa de raio do anel; a regra da arena vale pra todas
  it("nenhuma pedra invade o raio da regra: a face de dentro fica a pelo menos RING_GAP dele (e as soltas, no máximo 2,2 m além do raio de projeto)", () => {
    for (const [i, s] of r.stones.entries()) {
      const inner = Math.min(...corners(s).map((c) => Math.hypot(c.x - r.cx, c.z - r.cz)));
      expect(inner, `pedra ${i}: face de dentro`).toBeGreaterThanOrEqual(T.arenaR + RING_GAP - 0.5);
      if (!s.portal) {
        expect(dist(s), `pedra ${i}: raio`).toBeGreaterThanOrEqual(r.ringR - 1e-6);
        expect(dist(s), `pedra ${i}: raio`).toBeLessThanOrEqual(r.ringR + 2.2);
      }
      // inclinada só pra fora (o topo nunca invade a arena) e no máximo ~6° de lado
      expect(s.lean).toBeGreaterThanOrEqual(0);
      expect(s.lean).toBeLessThanOrEqual(LEAN_MAX);
      expect(Math.abs(s.roll)).toBeLessThanOrEqual(LEAN_MAX);
    }
  });

  // mudou: o portal saiu do anel (a trilha em espiral o mostrava de lado); o anel só tem soltas, com UM vão de entrada igual aos outros
  it("os vãos do anel são largos: entre soltas vizinhas (inclusive a entrada, em portalAngle) passam de 8 m de céu", () => {
    const sorted = r.stones.filter((s) => !s.portal).sort((a, b) => wrap(a.angle - r.portalAngle) - wrap(b.angle - r.portalAngle));
    expect(sorted).toHaveLength(RING_LOOSE);
    let entrance = 0;
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i];
      const b = sorted[(i + 1) % sorted.length];
      const gap = Math.hypot(a.x - b.x, a.z - b.z) - (a.w + b.w) / 2;
      expect(gap, `vão ${i}`).toBeGreaterThanOrEqual(8);
      // o vão que contém portalAngle (uma solta de cada lado dele) é a entrada
      if (wrap(a.angle - r.portalAngle) < 0 && wrap(b.angle - r.portalAngle) > 0) entrance++;
    }
    expect(entrance, "um único vão de entrada em portalAngle").toBe(1);
  });

  // mudou: o portal agora fica na trilha, não no anel (o portal no anel se via de lado de quem sobe a trilha em espiral)
  it("o portal atravessa a trilha: centro P a PORTAL_BACK m do fim, rumo da trilha como normal do vão, 4 a 5 m entre as faces", () => {
    const t = peakTrail();
    const end = t.at(-1);
    expect(end).toBeDefined();
    if (!end) return;
    // o rumo do fim da trilha visto do centro continua sendo `portalAngle` (a entrada do anel)
    expect(Math.abs(wrap(Math.atan2(end.z - r.cz, end.x - r.cx) - r.portalAngle))).toBeLessThan(1e-9);
    // P está na polilinha, a PORTAL_BACK m de trilha do fim, e o rumo guardado é o do trecho em que ele cai
    const [first] = trailSamples(PORTAL_BACK, PORTAL_BACK);
    expect(Math.hypot(first.x - r.portal.x, first.z - r.portal.z)).toBeLessThan(1e-6);
    const last = t.length - 1;
    expect(Math.abs(wrap(Math.atan2(t[last].z - t[last - 1].z, t[last].x - t[last - 1].x) - r.portal.dir))).toBeLessThan(1e-9);
    const [a, b] = portalStones();
    const tau = { x: Math.cos(r.portal.dir), z: Math.sin(r.portal.dir) };
    const sep = Math.hypot(b.x - a.x, b.z - a.z);
    expect(sep).toBeCloseTo(2 * PORTAL_HALF, 6);
    // o eixo entre as duas pedras é perpendicular ao rumo da trilha, e a trilha passa pelo meio (P a < 0,3 m do eixo)
    expect(Math.abs(((b.x - a.x) * tau.x + (b.z - a.z) * tau.z) / sep)).toBeLessThan(1e-9);
    const u = Math.max(0, Math.min(1, ((r.portal.x - a.x) * (b.x - a.x) + (r.portal.z - a.z) * (b.z - a.z)) / (sep * sep)));
    expect(Math.hypot(a.x + u * (b.x - a.x) - r.portal.x, a.z + u * (b.z - a.z) - r.portal.z)).toBeLessThan(0.3);
    // o vão entre as faces: 4 a 5 m
    const gap = sep - PORTAL_W;
    expect(gap, "vão do portal").toBeGreaterThanOrEqual(4);
    expect(gap, "vão do portal").toBeLessThanOrEqual(5);
    // o ângulo de cada uma é o real em torno do centro
    for (const s of [a, b]) expect(Math.abs(wrap(s.angle - Math.atan2(s.z - r.cz, s.x - r.cx)))).toBeLessThan(1e-12);
    // a largura da caixa corre ao longo do vão (n) e a profundidade ao longo da trilha: os cantos girados caem em n
    for (const s of [a, b]) {
      const [c1, c2, c3] = corners(s); // (u,w) = (1,1), (1,-1), (-1,1)
      expect(Math.abs((c3.x - c1.x) * tau.x + (c3.z - c1.z) * tau.z), "largura ⟂ trilha").toBeLessThan(1e-9);
      expect(Math.hypot(c3.x - c1.x, c3.z - c1.z)).toBeCloseTo(s.w, 9);
      expect(Math.abs((c2.x - c1.x) * -tau.z + (c2.z - c1.z) * tau.x), "profundidade ∥ trilha").toBeLessThan(1e-9);
      expect(Math.hypot(c2.x - c1.x, c2.z - c1.z)).toBeCloseTo(s.d, 9);
    }
    // as do portal são as mais altas, e o lintel assenta no topo delas, liga as duas e passa do vão
    for (const s of r.stones.filter((q) => !q.portal)) expect(s.h).toBeLessThan(PORTAL_H);
    expect(r.lintel.x).toBeCloseTo(r.portal.x, 9);
    expect(r.lintel.z).toBeCloseTo(r.portal.z, 9);
    expect(r.lintel.y).toBeCloseTo(r.floor + PORTAL_H, 6);
    expect(r.lintel.len).toBeCloseTo(sep + PORTAL_W + 0.8, 9);
    expect(r.lintel.len).toBeGreaterThan(sep + PORTAL_W);
    expect(r.lintel.d).toBe(PORTAL_D);
    expect(r.lintel.yaw).toBeCloseTo(a.yaw, 9);
  });

  it("de frente pra quem sobe: de 15 a 45 m de trilha antes do portal, ele fica a menos de 40° do rumo de quem anda", () => {
    const pts = trailSamples(PORTAL_BACK + 45, PORTAL_BACK + 15);
    expect(pts.length).toBeGreaterThan(100);
    let worst = 0;
    for (const q of pts) {
      const ang = Math.abs(wrap(Math.atan2(r.portal.z - q.z, r.portal.x - q.x) - r.portal.dir));
      worst = Math.max(worst, ang);
    }
    expect((worst * 180) / Math.PI, "pior ângulo (graus)").toBeLessThan(40);
  });

  it("nenhuma em água nem em declive absurdo, e a encosta que sobra é só da rampa da trilha", () => {
    for (const [i, s] of r.stones.entries()) {
      expect(waterLevel(s.x, s.z), `pedra ${i}: água`).toBeNull();
      expect(slope(s.x, s.z), `pedra ${i}: declive`).toBeLessThanOrEqual(RING_MAX_SLOPE);
    }
    // a imensa maioria pisa em chão manso
    expect(r.stones.filter((s) => slope(s.x, s.z) <= 0.3).length).toBeGreaterThanOrEqual(RING_STONES - 3);
  });

  it("alturas e plantas variam (jitter semeado), e cada pedra se lê da régua do filtro: do centro à borda, 2 colunas de largura e 3 linhas de altura", () => {
    const loose = r.stones.filter((s) => !s.portal);
    expect(new Set(loose.map((s) => s.h.toFixed(2))).size).toBeGreaterThan(8);
    expect(new Set(loose.map((s) => s.lean.toFixed(3))).size).toBeGreaterThan(8);
    // a d metros uma coluna vale ~0,016·d m e uma linha ~0,032·d m
    const d = T.arenaR + RING_GAP;
    for (const [i, s] of r.stones.entries()) {
      expect(s.w / (0.016 * d), `pedra ${i}: colunas`).toBeGreaterThanOrEqual(2);
      expect(s.h / (0.032 * d), `pedra ${i}: linhas`).toBeGreaterThanOrEqual(3);
    }
  });

  it("colidem como pedra no mundo, mas nunca dentro do raio da regra (o duelo não as sente) e o vão do portal passa", () => {
    const shapes = ringShapes();
    expect(shapes).toHaveLength(RING_STONES);
    const w = world().colliders;
    for (const [i, s] of r.stones.entries()) expect(w.blocked(s.x, s.z, 0.4), `pedra ${i}`).toBe(true);
    const only = new ColliderGrid();
    for (const sh of shapes) only.add(sh);
    // dentro do raio da regra (com o corpo do besteiro de raio ~0,6 m) nada colide, em toda a volta
    for (let k = 0; k < 720; k++) {
      const a = (k / 720) * Math.PI * 2;
      expect(only.blocked(r.cx + Math.cos(a) * T.arenaR, r.cz + Math.sin(a) * T.arenaR, 0.6), `rumo ${k / 2}°`).toBe(false);
    }
  });

  // mudou: o portal e a entrada não estão mais no eixo radial de portalAngle; a trilha atravessa o portal e entra pelo vão do anel
  it("sem choque: nenhuma solta a menos de PORTAL_CLEAR do portal, e a trilha (últimos 30 m) e a entrada do anel passam livres", () => {
    const [pa, pb] = portalStones();
    for (const [i, s] of r.stones.entries()) {
      if (s.portal) continue;
      for (const p of [pa, pb]) {
        const edge = Math.hypot(s.x - p.x, s.z - p.z) - halfDiag(s) - halfDiag(p);
        expect(edge, `pedra ${i} do portal`).toBeGreaterThanOrEqual(PORTAL_CLEAR);
      }
    }
    const only = stonesOnly();
    // um corpo de raio 0,6 m anda por TODA a polilinha dos últimos 30 m de trilha sem bater
    const walk = trailSamples(30, 0, 0.1);
    expect(walk.length).toBeGreaterThan(250);
    for (const q of walk) expect(only.blocked(q.x, q.z, 0.6), `trilha em (${q.x.toFixed(1)}, ${q.z.toFixed(1)})`).toBe(false);
    // e do fim da trilha, em linha reta, até 2 m dentro do raio da arena (a entrada do anel)
    const end = peakTrail().at(-1);
    expect(end).toBeDefined();
    if (!end) return;
    const target = { x: r.cx + Math.cos(r.portalAngle) * (r.arenaR - 2), z: r.cz + Math.sin(r.portalAngle) * (r.arenaR - 2) };
    const len = Math.hypot(target.x - end.x, target.z - end.z);
    for (let d = 0; d <= len; d += 0.1) {
      const f = d / len;
      const x = end.x + (target.x - end.x) * f;
      const z = end.z + (target.z - end.z) * f;
      expect(only.blocked(x, z, 0.6), `entrada em (${x.toFixed(1)}, ${z.toFixed(1)})`).toBe(false);
    }
    // a trava não é decorativa: um corpo largo demais (o vão tem 4,6 m) não passa pelo portal
    expect(only.blocked(r.portal.x, r.portal.z, 2.4)).toBe(true);
  });

  it("a boca do anel fica do lado de quem chega: nenhuma solta tapa o portal de quem sobe a trilha (de 12 a 45 m antes dele)", () => {
    const loose = r.stones.filter((s) => !s.portal);
    for (const s of loose) {
      const off = wrap(s.angle - r.portalAngle);
      expect(off <= -RING_MOUTH.before + 1e-9 || off >= RING_MOUTH.after - 1e-9, `solta em ${s.angle.toFixed(2)} dentro da boca`).toBe(true);
    }
    // de cada ponto da trilha, a linha de vista até o meio do portal passa a mais de 3 m do centro de toda solta
    // (com as soltas espalhadas por igual duas ficavam a 4 m da trilha e, em print, eram um muro na frente do portal)
    const t = peakTrail();
    let seen = 0;
    for (const p of t) {
      const d = Math.hypot(p.x - r.portal.x, p.z - r.portal.z);
      if (d < 12 || d > 45) continue;
      // só o trecho de chegada (o ponto vem ANTES do portal no sentido da subida)
      if ((r.portal.x - p.x) * Math.cos(r.portal.dir) + (r.portal.z - p.z) * Math.sin(r.portal.dir) <= 0) continue;
      seen++;
      for (const s of loose) {
        const dx = r.portal.x - p.x;
        const dz = r.portal.z - p.z;
        const u = Math.min(1, Math.max(0, ((s.x - p.x) * dx + (s.z - p.z) * dz) / (dx * dx + dz * dz)));
        expect(Math.hypot(s.x - p.x - u * dx, s.z - p.z - u * dz), `solta em ${s.angle.toFixed(2)} na vista de (${p.x.toFixed(0)}, ${p.z.toFixed(0)})`).toBeGreaterThan(3);
      }
    }
    expect(seen).toBeGreaterThanOrEqual(3);
  });
});
