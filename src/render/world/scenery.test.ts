import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { groundAt } from "../../lib/world/field";
import { SCENERY, SCENERY_KIND, sceneryRange } from "../../lib/world/scenery";
import { SceneryMeshes } from "./scenery";

describe("cenário alto: a malha cumpre o que os dados declaram", () => {
  const m = new SceneryMeshes();
  const mesh = m.group.getObjectByName("scenery:solid") as THREE.Mesh;
  const pos = mesh.geometry.getAttribute("position");

  /** Vértices da peça: tudo a até 7 m dela (as peças ficam a centenas de metros umas das outras). */
  const verts = (x: number, z: number): { x: number; y: number; z: number }[] => {
    const out: { x: number; y: number; z: number }[] = [];
    for (let i = 0; i < pos.count; i++) if (Math.hypot(pos.getX(i) - x, pos.getZ(i) - z) <= 7) out.push({ x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i) });
    return out;
  };

  it("são seis, duas de cada tipo, com nome próprio", () => {
    expect(m.info).toHaveLength(6);
    for (const k of ["moinho", "forca", "cruzeiro"] as const) expect(SCENERY.filter((s) => s.kind === k), k).toHaveLength(2);
    expect(new Set(SCENERY.map((s) => s.name)).size).toBe(6);
  });

  it("o topo da malha passa do topo declarado (e dos 6 m pedidos) sem ir muito além", () => {
    for (const s of SCENERY) {
      const v = verts(s.x, s.z);
      expect(v.length, s.name).toBeGreaterThan(0);
      const top = Math.max(...v.map((p) => p.y)) - groundAt(s.x, s.z);
      expect(top, s.name).toBeGreaterThanOrEqual(SCENERY_KIND[s.kind].top - 0.15);
      expect(top, s.name).toBeLessThanOrEqual(SCENERY_KIND[s.kind].top + 0.6);
      expect(SCENERY_KIND[s.kind].top).toBeGreaterThanOrEqual(6);
    }
  });

  it("o ponto mais largo da silhueta tem a largura declarada (que dá o alcance): ≥ 2,2 m", () => {
    for (const s of SCENERY) {
      const v = verts(s.x, s.z);
      let widest = 0;
      for (let a = 0; a < Math.PI; a += Math.PI / 36) {
        const c = Math.cos(a);
        const n = Math.sin(a);
        const t = v.map((p) => p.x * c + p.z * n);
        widest = Math.max(widest, Math.max(...t) - Math.min(...t));
      }
      expect(widest, s.name).toBeGreaterThanOrEqual(SCENERY_KIND[s.kind].width - 0.05);
      expect(SCENERY_KIND[s.kind].width).toBeGreaterThanOrEqual(2.2);
      expect(sceneryRange(widest), s.name).toBeGreaterThanOrEqual(sceneryRange(SCENERY_KIND[s.kind].width));
    }
  });

  it("a geometria é finita, e a malha é toda tinta (faixa clara sumia no papel do chão em print a 40 e 70 m)", () => {
    for (let i = 0; i < pos.count; i++) expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))).toBe(true);
    const col = mesh.geometry.getAttribute("color");
    for (let i = 0; i < col.count; i++) expect(col.getX(i), `vértice ${i}`).toBeLessThan(0.15);
  });
});
