import { describe, expect, it } from "vitest";
import { field, sample } from "./field";
import { finds } from "./finds";
import { HALF } from "./layout";
import { minors } from "./minor";
import { SCENERY, SCENERY_CLEAR, SCENERY_COLUMN, SCENERY_KIND, SCENERY_RANGE_MAX, sceneryDist, sceneryRange, scenerySign } from "./scenery";
import { seen } from "./signReach";
import { WAYMARKS } from "./sites";
import { world } from "./world";

describe("cenário alto de campo aberto", () => {
  it("são seis: três tipos, dois de cada, nome próprio", () => {
    expect(SCENERY).toHaveLength(6);
    for (const k of ["moinho", "forca", "cruzeiro"] as const) expect(SCENERY.filter((s) => s.kind === k), k).toHaveLength(2);
    expect(new Set(SCENERY.map((s) => s.name)).size).toBe(6);
  });

  it("silhueta alta e fina: topo ≥ 6 m e o ponto mais largo ≥ 2,2 m", () => {
    for (const k of Object.values(SCENERY_KIND)) {
      expect(k.top).toBeGreaterThanOrEqual(6);
      expect(k.width).toBeGreaterThanOrEqual(2.2);
    }
  });

  it("o alcance sai da largura (4 colunas, medido em print) e nunca passa do teto: 2,4 m dá 30 m; 3 m, 40 m; 3,8 m, 50 m", () => {
    expect(sceneryRange(2.4)).toBe(30);
    expect(sceneryRange(3)).toBe(40);
    expect(sceneryRange(3.8)).toBe(50);
    expect(sceneryRange(20)).toBe(SCENERY_RANGE_MAX);
    for (const s of SCENERY) {
      const k = SCENERY_KIND[s.kind];
      // o alcance sai do corpo cheio, nunca da ponta mais larga (pá e braço finos não seguram 4 colunas)
      expect(k.mass).toBeLessThanOrEqual(k.width);
      expect(scenerySign(s).range, s.name).toBe(sceneryRange(k.mass));
      expect(scenerySign(s).range, s.name).toBeLessThanOrEqual(k.mass / SCENERY_COLUMN);
      expect(scenerySign(s)).toMatchObject({ type: "cenario", top: SCENERY_KIND[s.kind].top });
    }
  });

  it("cada uma está em campo aberto, em chão seco e plano, longe de estrada, lugar, achado e marco", () => {
    const f = field();
    for (const s of SCENERY) {
      expect(Math.abs(s.x), s.name).toBeLessThan(HALF - 20);
      expect(Math.abs(s.z), s.name).toBeLessThan(HALF - 20);
      expect(sample(f.forest, s.x, s.z), s.name).toBeLessThan(0.2);
      expect(sample(f.water, s.x, s.z), s.name).toBeGreaterThan(4);
      expect(sample(f.road, s.x, s.z), s.name).toBeGreaterThan(6);
      expect(sample(f.place, s.x, s.z), s.name).toBeGreaterThan(6);
      for (const [dx, dz] of [[4, 0], [-4, 0], [0, 4], [0, -4]]) expect(Math.abs(sample(f.height, s.x + dx, s.z + dz) - sample(f.height, s.x, s.z)), s.name).toBeLessThan(1.3);
      for (const a of finds()) expect(Math.hypot(a.x - s.x, a.z - s.z), `${s.name} x achado`).toBeGreaterThan(12);
      for (const a of WAYMARKS) expect(Math.hypot(a.x - s.x, a.z - s.z), `${s.name} x marco`).toBeGreaterThan(12);
    }
  });

  it("um miúdo que já existia mora ao pé: pedra na forca e no cruzeiro, toca no moinho, a menos de 5 m, um por peça", () => {
    const all = minors();
    const ids = SCENERY.map((s) => s.minor);
    expect(new Set(ids).size).toBe(6);
    for (const s of SCENERY) {
      const m = all[s.minor];
      expect(m.kind, s.name).toBe(SCENERY_KIND[s.kind].foot);
      const d = Math.hypot(m.x - s.x, m.z - s.z);
      expect(d, s.name).toBeGreaterThan(2.5);
      expect(d, s.name).toBeLessThan(5);
    }
  });

  it("não mexe no que aponta: nenhum bilhete, alforje ou esconderijo tem esses miúdos como alvo", async () => {
    const { ALJAVA_NOTES, ALFORJE_NOTES, ESCONDERIJO_NOTES } = await import("../rpg/minorLore");
    const targeted = new Set<number>();
    for (const n of [...ALJAVA_NOTES, ...ALFORJE_NOTES, ...ESCONDERIJO_NOTES]) if (n.target.type === "miudo") targeted.add(n.target.id);
    for (const s of SCENERY) expect(targeted.has(s.minor), s.name).toBe(false);
  });

  it("o espalhador deixa o pé livre: nenhuma planta ou pedra a menos de SCENERY_CLEAR", () => {
    for (const s of SCENERY) expect(sceneryDist(s.x, s.z)).toBe(0);
    expect(sceneryDist(1e6, 1e6)).toBeGreaterThan(1e6);
    for (const p of world().props) expect(sceneryDist(p.x, p.z), `${p.kind} ${p.x.toFixed(1)},${p.z.toFixed(1)}`).toBeGreaterThanOrEqual(SCENERY_CLEAR);
  });

  it("como sinal, se vê em campo aberto, a quase todo o alcance", () => {
    for (const s of SCENERY) {
      const sg = scenerySign(s);
      expect(seen(s.x + 10, s.z, sg, 12), s.name).not.toBeNull();
    }
  });
});
