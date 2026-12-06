import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CRYPT_Y } from "../../lib/world/crypt";
import { buildCrypt } from "./cryptMesh";

const BUDGET = 140_000;

function checks(geo: THREE.BufferGeometry): void {
  const pos = geo.getAttribute("position");
  const nor = geo.getAttribute("normal");
  const col = geo.getAttribute("color");
  expect(pos.count).toBe(nor.count);
  expect(pos.count).toBe(col.count);
  expect(pos.count % 3).toBe(0);
  expect(geo.index).toBeNull();
  let bad = 0;
  for (const a of [pos, nor, col]) for (const v of a.array) if (!Number.isFinite(v)) bad++;
  expect(bad).toBe(0);
}

describe("buildCrypt", () => {
  const { solid, glow } = buildCrypt();

  it("atributos coerentes, sem NaN", () => {
    checks(solid);
    checks(glow);
  });

  it("tem triângulos de verdade e cabe no orçamento", () => {
    const tris = solid.getAttribute("position").count / 3 + glow.getAttribute("position").count / 3;
    expect(tris).toBeGreaterThan(20_000);
    expect(tris).toBeLessThanOrEqual(BUDGET);
  });

  it("cabe em |x|, |z| <= 75 e entre CRYPT_Y - 1 e CRYPT_Y + 12", () => {
    for (const geo of [solid, glow]) {
      geo.computeBoundingBox();
      const b = geo.boundingBox as THREE.Box3;
      expect(Math.max(Math.abs(b.min.x), Math.abs(b.max.x))).toBeLessThanOrEqual(75);
      expect(Math.max(Math.abs(b.min.z), Math.abs(b.max.z))).toBeLessThanOrEqual(75);
      expect(b.min.y).toBeGreaterThanOrEqual(CRYPT_Y - 1);
      expect(b.max.y).toBeLessThanOrEqual(CRYPT_Y + 12);
    }
  });

  it("o brilho não é vazio e é todo branco", () => {
    expect(glow.getAttribute("position").count).toBeGreaterThan(0);
    for (const v of glow.getAttribute("color").array) expect(v).toBe(1);
  });

  it("os tons do sólido são cinza (r = g = b) entre 0 e 1", () => {
    const c = solid.getAttribute("color").array;
    for (let i = 0; i < c.length; i += 3) {
      if (c[i] !== c[i + 1] || c[i] !== c[i + 2] || c[i] < 0 || c[i] > 1) throw new Error(`tom inválido em ${i}`);
    }
  });

  it("é determinístico: duas construções saem idênticas", () => {
    const again = buildCrypt();
    for (const [a, b] of [[solid, again.solid], [glow, again.glow]] as const) {
      for (const name of ["position", "normal", "color"]) {
        const x = a.getAttribute(name).array;
        const y = b.getAttribute(name).array;
        expect(x.length).toBe(y.length);
        let diff = 0;
        for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) diff++;
        expect(diff).toBe(0);
      }
    }
  });
});
