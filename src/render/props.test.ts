import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { PROP_KINDS, type PropKind } from "../lib/world/types";
import { buildProp, PROP_VARIANTS } from "./props";

/** Orçamento de triângulos por tipo. */
const BUDGET: Record<PropKind, number> = {
  pine: 260,
  pineTall: 260,
  birch: 220,
  deadTree: 200,
  rock: 80,
  boulder: 120,
  bush: 100,
  fern: 80,
  log: 90,
  stump: 70,
  grass: 30,
  flowers: 40,
  reeds: 60,
};

/** Tamanho esperado: altura (topo) e/ou maior largura horizontal, em metros. */
const SIZE: Record<PropKind, { h?: number; w?: number }> = {
  pine: { h: 9 },
  pineTall: { h: 14 },
  birch: { h: 8 },
  deadTree: { h: 6 },
  rock: { w: 1 },
  boulder: { w: 3, h: 2 },
  bush: { w: 1.2, h: 1 },
  fern: { w: 0.7 },
  log: { w: 4 },
  stump: { w: 0.6, h: 0.5 },
  grass: { h: 0.4 },
  flowers: { h: 0.3 },
  reeds: { h: 1.2 },
};

const cases = PROP_KINDS.flatMap((kind) =>
  Array.from({ length: PROP_VARIANTS[kind] }, (_, v) => [kind, v] as const),
);

describe("buildProp", () => {
  it("cobre todos os tipos com pelo menos uma variante", () => {
    for (const k of PROP_KINDS) expect(PROP_VARIANTS[k]).toBeGreaterThanOrEqual(1);
  });

  it.each(cases)("%s #%i: atributos, orçamento e tamanho", (kind, variant) => {
    const g = buildProp(kind, variant);
    const pos = g.getAttribute("position");
    const nor = g.getAttribute("normal");
    const col = g.getAttribute("color");
    expect(pos.itemSize).toBe(3);
    expect(nor.count).toBe(pos.count);
    expect(col.count).toBe(pos.count);
    expect(g.index).toBeNull();
    expect(pos.count % 3).toBe(0);
    for (const a of [pos, nor, col]) {
      for (const x of a.array) expect(Number.isFinite(x)).toBe(true);
    }
    for (const x of col.array) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(1);
    }

    expect(pos.count / 3).toBeLessThanOrEqual(BUDGET[kind]);

    g.computeBoundingBox();
    const box = g.boundingBox as THREE.Box3;
    expect(box.min.y).toBeGreaterThanOrEqual(-1);
    const size = box.getSize(new THREE.Vector3());
    const want = SIZE[kind];
    if (want.h !== undefined) {
      expect(box.max.y).toBeGreaterThan(want.h * 0.5);
      expect(box.max.y).toBeLessThan(want.h * 1.5);
    }
    if (want.w !== undefined) {
      const w = Math.max(size.x, size.z);
      expect(w).toBeGreaterThan(want.w * 0.5);
      expect(w).toBeLessThan(want.w * 1.5);
    }
    // centrado em x/z (folga: copas tortas e galhos deslocam)
    expect(Math.abs((box.min.x + box.max.x) / 2)).toBeLessThan(Math.max(1.5, size.x * 0.4));
    expect(Math.abs((box.min.z + box.max.z) / 2)).toBeLessThan(Math.max(1.5, size.z * 0.4));
  });

  it.each(cases)("%s #%i: determinístico", (kind, variant) => {
    const a = buildProp(kind, variant).getAttribute("position").array;
    const b = buildProp(kind, variant).getAttribute("position").array;
    expect(Array.from(b)).toEqual(Array.from(a));
  });

  it("normais unitárias e faces apontando pra fora do sólido (pedras)", () => {
    const g = buildProp("boulder", 0);
    const nor = g.getAttribute("normal");
    const pos = g.getAttribute("position");
    for (let i = 0; i < nor.count; i++) {
      expect(Math.hypot(nor.getX(i), nor.getY(i), nor.getZ(i))).toBeCloseTo(1, 4);
    }
    // o topo (y mais alto) tem que ter normal pra cima
    let top = 0;
    for (let i = 1; i < pos.count; i++) if (pos.getY(i) > pos.getY(top)) top = i;
    expect(nor.getY(top)).toBeGreaterThan(0);
  });

  it("variantes diferentes dão malhas diferentes", () => {
    const a = buildProp("pine", 0).getAttribute("position").array;
    const b = buildProp("pine", 1).getAttribute("position").array;
    expect(Array.from(a)).not.toEqual(Array.from(b));
  });
});
