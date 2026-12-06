import { describe, expect, it } from "vitest";
import { T } from "../tuning";
import { ColliderGrid } from "./collide";
import { groundAt, waterLevel } from "./field";
import { peakTrail, place } from "./layout";
import { LEAN_MAX, PORTAL_D, PORTAL_H, PORTAL_HALF, PORTAL_W, RING_GAP, RING_LOOSE, RING_MAX_SLOPE, RING_STONES, peakRing, ringShapes, type RingStone } from "./peakRing";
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

  it("nenhuma pedra invade o raio da regra: a face de dentro fica a pelo menos RING_GAP dele (e as soltas, no máximo 2,2 m além do raio de projeto)", () => {
    for (const [i, s] of r.stones.entries()) {
      const inner = Math.min(...corners(s).map((c) => Math.hypot(c.x - r.cx, c.z - r.cz)));
      expect(inner, `pedra ${i}: face de dentro`).toBeGreaterThanOrEqual(T.arenaR + RING_GAP - 0.5);
      expect(dist(s), `pedra ${i}: raio`).toBeGreaterThanOrEqual(r.ringR - 1e-6);
      expect(dist(s), `pedra ${i}: raio`).toBeLessThanOrEqual(r.ringR + 2.2);
      // inclinada só pra fora (o topo nunca invade a arena) e no máximo ~6° de lado
      expect(s.lean).toBeGreaterThanOrEqual(0);
      expect(s.lean).toBeLessThanOrEqual(LEAN_MAX);
      expect(Math.abs(s.roll)).toBeLessThanOrEqual(LEAN_MAX);
    }
  });

  it("os vãos são largos: entre soltas vizinhas passam de 8 m de céu; entre as do portal, 4 a 5 m", () => {
    const sorted = [...r.stones].sort((a, b) => wrap(a.angle - r.portalAngle) - wrap(b.angle - r.portalAngle));
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i];
      const b = sorted[(i + 1) % sorted.length];
      const gap = Math.hypot(a.x - b.x, a.z - b.z) - (a.w + b.w) / 2;
      if (a.portal && b.portal) {
        expect(gap, "vão do portal").toBeGreaterThanOrEqual(4);
        expect(gap, "vão do portal").toBeLessThanOrEqual(5);
      } else expect(gap, `vão ${i}`).toBeGreaterThanOrEqual(8);
    }
  });

  it("o portal aponta pra chegada: está no rumo do fim da trilha do pico, que passa pelo vão", () => {
    const end = peakTrail().at(-1);
    expect(end).toBeDefined();
    if (!end) return;
    expect(Math.abs(wrap(Math.atan2(end.z - r.cz, end.x - r.cx) - r.portalAngle))).toBeLessThan(1e-9);
    const [a, b] = r.stones.filter((s) => s.portal);
    expect(Math.abs(wrap(a.angle - r.portalAngle) + wrap(b.angle - r.portalAngle))).toBeLessThan(1e-9); // uma de cada lado
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeCloseTo(2 * PORTAL_HALF, 0);
    // o fim da trilha (a 5 m do anel) é um ponto do eixo do portal: dali em linha reta pro centro se passa pelo meio do vão
    const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    const toEnd = Math.atan2(end.z - mid.z, end.x - mid.x);
    const toCenter = Math.atan2(r.cz - mid.z, r.cx - mid.x);
    expect(Math.abs(wrap(toEnd - toCenter - Math.PI)), "o eixo do portal passa pela trilha").toBeLessThan(0.12);
    // as do portal são as mais altas, e o lintel assenta no topo delas e passa do vão
    for (const s of r.stones.filter((q) => !q.portal)) expect(s.h).toBeLessThan(PORTAL_H);
    expect(r.lintel.y).toBeCloseTo(r.floor + PORTAL_H, 6);
    expect(r.lintel.len).toBeGreaterThan(Math.hypot(a.x - b.x, a.z - b.z) + PORTAL_W);
    expect(r.lintel.d).toBe(PORTAL_D);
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
    // o vão do portal: dá pra passar com o corpo no eixo da trilha, do lado de fora ao de dentro
    for (let d = r.arenaR - 2; d <= r.arenaR + 8; d += 0.5) {
      expect(only.blocked(r.cx + Math.cos(r.portalAngle) * d, r.cz + Math.sin(r.portalAngle) * d, 0.6), `portal a ${d} m`).toBe(false);
    }
  });
});
