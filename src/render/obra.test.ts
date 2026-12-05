import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { FIGURE_GEO_MATERIAL, GEO_ALPHA, GEO_CUTS, HOSTILE_GEO_MATERIAL, WATER_GEO_MATERIAL } from "./obra";

/** Um degrau de 8 bits: o alvo de geometria guarda o alfa em 1/255. */
const STEP = 1 / 255;

describe("marcas no alfa do passe de geometria", () => {
  it("cada classe cai dentro da sua faixa, com folga de pelo menos 10 degraus de 8 bits até o corte vizinho", () => {
    const bands: [number, number, number][] = [
      [GEO_ALPHA.water, GEO_CUTS.waterLo, GEO_CUTS.waterHi],
      [GEO_ALPHA.figure, GEO_CUTS.waterHi, GEO_CUTS.hostileLo],
      [GEO_ALPHA.hostile, GEO_CUTS.hostileLo, GEO_CUTS.figureHi],
      [GEO_ALPHA.held, GEO_CUTS.figureHi, GEO_CUTS.heldHi],
      [1, GEO_CUTS.heldHi, 1 + 10 * STEP], // geometria comum (alfa 1) fica acima do último corte
    ];
    for (const [a, lo, hi] of bands) {
      expect(a - lo).toBeGreaterThanOrEqual(10 * STEP);
      expect(hi - a).toBeGreaterThanOrEqual(10 * STEP);
    }
  });

  it("material de marca escreve o alfa cru: transparente, sem mistura e num passe só (sem isso a marca some calada)", () => {
    const marks: [THREE.Material, number][] = [
      [WATER_GEO_MATERIAL, GEO_ALPHA.water],
      [FIGURE_GEO_MATERIAL, GEO_ALPHA.figure],
      [HOSTILE_GEO_MATERIAL, GEO_ALPHA.hostile],
    ];
    for (const [m, a] of marks) {
      expect(m.transparent).toBe(true);
      expect(m.blending).toBe(THREE.NoBlending);
      expect(m.forceSinglePass).toBe(true);
      expect(m.opacity).toBe(a);
    }
  });
});
