import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { matas, MATA_SIGN, type MataKind } from "../../lib/world/matas";
import { groundAt } from "../../lib/world/field";
import { MATA_DARK, MATA_PALE, MataMeshes } from "./matas";

describe("as coisas de mata: a malha", () => {
  const m = new MataMeshes();
  const meshes: THREE.Mesh[] = [];
  m.group.traverse((o) => {
    if (o instanceof THREE.Mesh) meshes.push(o);
  });
  const mesh = meshes[0];
  const pos = mesh.geometry.getAttribute("position");
  const col = mesh.geometry.getAttribute("color");

  it("é UMA malha que projeta sombra e entra no filtro de geometria, com poucos triângulos por coisa", () => {
    expect(meshes).toHaveLength(1);
    expect(mesh.castShadow).toBe(true);
    expect(mesh.userData.geoMaterial).toBeDefined();
    expect(pos.count / 3).toBe(m.triangles);
    expect(m.triangles / matas().length).toBeLessThan(400);
    for (let i = 0; i < pos.count; i++) expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))).toBe(true);
  });

  it("só dois tons, escuro e claro (o filtro lê pela luminância): a coisa lê a 12 m como corpo escuro com riscos claros", () => {
    let dark = 0;
    let pale = 0;
    for (let i = 0; i < col.count; i++) {
      const c = col.getX(i);
      if (c <= MATA_DARK + 1e-6) dark++;
      else if (c >= 0.7) pale++;
      expect(c <= MATA_DARK + 1e-6 || c >= 0.7, `vértice ${i}: ${c}`).toBe(true);
    }
    expect(pale).toBeGreaterThan(0);
    expect(dark).toBeGreaterThan(0);
    expect(MATA_PALE).toBeGreaterThan(0.85);
  });

  it("cada tipo chega ao topo prometido em MATA_SIGN (a medida usa esse número) sem passar muito dele", () => {
    const top = (kind: MataKind): number => {
      const one = matas().find((q) => q.kind === kind);
      if (!one) throw new Error(kind);
      let hi = -Infinity;
      // altura de cada vértice acima do chão dele (a roda de cogumelos acompanha o relevo)
      for (let i = 0; i < pos.count; i++) if (Math.hypot(pos.getX(i) - one.x, pos.getZ(i) - one.z) < 4.5) hi = Math.max(hi, pos.getY(i) - groundAt(pos.getX(i), pos.getZ(i)));
      return hi;
    };
    for (const k of ["raiz", "roda", "canoa", "carvao"] as const) {
      expect(top(k), k).toBeGreaterThanOrEqual(MATA_SIGN[k].top * 0.9);
      expect(top(k), k).toBeLessThanOrEqual(MATA_SIGN[k].top + 1.6);
    }
  });
});
