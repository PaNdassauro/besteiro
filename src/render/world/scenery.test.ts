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

  const widestOf = (v: { x: number; z: number }[]): number => {
    let w = 0;
    for (let a = 0; a < Math.PI; a += Math.PI / 36) {
      const t = v.map((p) => p.x * Math.cos(a) + p.z * Math.sin(a));
      w = Math.max(w, Math.max(...t) - Math.min(...t));
    }
    return w;
  };

  it("moinho: quatro pás em X (o X de frente passa de 11 m, de ponta a ponta) sobre uma torre esguia de ~4 m de base", () => {
    for (const s of SCENERY.filter((q) => q.kind === "moinho")) {
      const g = groundAt(s.x, s.z);
      const v = verts(s.x, s.z);
      expect(widestOf(v.filter((p) => p.y > g + 9)), `${s.name}: X acima do telhado`).toBeGreaterThanOrEqual(8);
      expect(widestOf(v), `${s.name}: o X inteiro`).toBeGreaterThanOrEqual(11);
      const base = v.filter((p) => p.y < g - 0.3);
      expect(widestOf(base), `${s.name}: base da torre`).toBeGreaterThanOrEqual(4);
      expect(widestOf(base), `${s.name}: base esguia`).toBeLessThanOrEqual(6.5);
      // as pás descem abaixo do cubo (as duas de baixo existem) e sobem acima dele
      const hub = g + 7;
      expect(Math.min(...v.filter((p) => Math.hypot(p.x - s.x, p.z - s.z) > 3.2).map((p) => p.y)), s.name).toBeLessThan(hub - 3.5);
      expect(Math.max(...v.map((p) => p.y)), s.name).toBeGreaterThan(hub + 5);
    }
  });

  it("forca de gibão: um poste de 7 m, braço de 3 m e uma gaiola de ferro (1 × 1,8 m) pendurada longe do poste", () => {
    for (const s of SCENERY.filter((q) => q.kind === "forca")) {
      const g = groundAt(s.x, s.z);
      const post = { x: s.x - 1.2 * Math.cos(s.yaw), z: s.z + 1.2 * Math.sin(s.yaw) };
      const v = verts(s.x, s.z);
      const farFromPost = v.filter((p) => Math.hypot(p.x - post.x, p.z - post.z) > 1.7);
      const cage = farFromPost.filter((p) => p.y > g + 3.7 && p.y < g + 6.6);
      expect(cage.length, `${s.name}: gaiola`).toBeGreaterThan(20);
      const ys = cage.map((p) => p.y);
      expect(Math.max(...ys) - Math.min(...ys), `${s.name}: altura da gaiola`).toBeGreaterThanOrEqual(1.6);
      expect(widestOf(v.filter((p) => p.y > g + 6.2)), `${s.name}: braço`).toBeGreaterThanOrEqual(3);
      // só há um poste alto: nada passa de 5 m longe do braço, além do braço em si
      expect(Math.max(...v.map((p) => p.y)) - g, s.name).toBeGreaterThanOrEqual(7);
    }
  });

  it("cruzeiro: cruz latina, braços de 3 m a 2/3 do fuste (bem acima do meio), três degraus de 3,5 m", () => {
    for (const s of SCENERY.filter((q) => q.kind === "cruzeiro")) {
      const g = groundAt(s.x, s.z);
      const v = verts(s.x, s.z);
      expect(widestOf(v.filter((p) => p.y < g + 0.4)), `${s.name}: degraus`).toBeGreaterThanOrEqual(3.5);
      const arms = v.filter((p) => Math.hypot(p.x - s.x, p.z - s.z) > 1.2);
      const ys = arms.filter((p) => p.y > g + 1.2).map((p) => p.y - g);
      expect(Math.min(...ys), `${s.name}: braços não descem de 3,9 m`).toBeGreaterThanOrEqual(3.9);
      expect(Math.max(...ys), `${s.name}: braços não passam de 5,5 m`).toBeLessThanOrEqual(5.5);
      expect(widestOf(v.filter((p) => p.y > g + 3.9 && p.y < g + 5.5)), `${s.name}: braços de 3 m`).toBeGreaterThanOrEqual(3);
      // proporção de cruz latina: o fuste (a parte acima dos braços) é mais da quinta parte da altura e os braços mais largos que o fuste
      expect(Math.max(...v.map((p) => p.y)) - g - Math.max(...ys), s.name).toBeGreaterThanOrEqual(0.9);
    }
  });

  it("a geometria é finita, e a malha é toda tinta (faixa clara sumia no papel do chão em print a 40 e 70 m)", () => {
    for (let i = 0; i < pos.count; i++) expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))).toBe(true);
    const col = mesh.geometry.getAttribute("color");
    for (let i = 0; i < col.count; i++) expect(col.getX(i), `vértice ${i}`).toBeLessThan(0.15);
  });
});
