import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { groundAt } from "../../lib/world/field";
import { SCENERY, SCENERY_KIND, sceneryRange } from "../../lib/world/scenery";
import { GALLOWS, SceneryMeshes } from "./scenery";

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

  it("forca de gibão: um Γ limpo (poste ≥ 0,7 m, braço ≥ 0,6 m com 3,5 m ou mais, uma mão-francesa) e UM bloco cheio na corda, 1,2 m ou mais longe do poste", () => {
    expect(GALLOWS.post).toBeGreaterThanOrEqual(0.7);
    expect(GALLOWS.arm).toBeGreaterThanOrEqual(0.6);
    expect(GALLOWS.reach - GALLOWS.post / 2).toBeGreaterThanOrEqual(3.5);
    expect(GALLOWS.height).toBeLessThanOrEqual(8.05);
    expect(GALLOWS.cageW * GALLOWS.cageH).toBeGreaterThanOrEqual(1.5); // bloco de ~1,0 × 1,6 m
    for (const s of SCENERY.filter((q) => q.kind === "forca")) {
      const g = groundAt(s.x, s.z);
      // coordenadas locais da peça: u ao longo do braço (x local), w pra frente (z local)
      const loc = verts(s.x, s.z).map((p) => ({
        u: (p.x - s.x) * Math.cos(s.yaw) - (p.z - s.z) * Math.sin(s.yaw),
        w: (p.x - s.x) * Math.sin(s.yaw) + (p.z - s.z) * Math.cos(s.yaw),
        h: p.y - g,
      }));
      const at = s.name;
      // o poste: grosso, de ponta a ponta do chão ao topo (8 m), e é o ponto mais alto
      expect(Math.max(...loc.map((p) => p.h)), at).toBeGreaterThanOrEqual(7.95);
      const cap = loc.filter((p) => p.h > 7.9 && p.u < 0.5);
      expect(Math.max(...cap.map((p) => p.w)) - Math.min(...cap.map((p) => p.w)), `${at}: poste`).toBeGreaterThanOrEqual(0.7);
      // o braço sai do topo pra UM lado: de ponta a ponta tem ≥ 3,5 m além do poste, e nada vai pro outro lado
      const top = loc.filter((p) => p.h > 7.2);
      expect(Math.max(...top.map((p) => p.u)), `${at}: braço`).toBeGreaterThanOrEqual(3.5 + GALLOWS.post / 2);
      expect(Math.min(...loc.filter((p) => p.h > 1).map((p) => p.u)), `${at}: um lado só`).toBeGreaterThanOrEqual(-0.6);
      // o bloco pendurado: longe do poste (3 m de céu), cheio (~1 × 1,6 m) e a corda sobe até o braço
      const cage = loc.filter((p) => p.u > GALLOWS.cageX - 0.7 && p.h > 4.5 && p.h < 6.4);
      expect(cage.length, `${at}: bloco`).toBeGreaterThan(8);
      expect(Math.min(...cage.map((p) => p.u)) - GALLOWS.post / 2, `${at}: vão de céu`).toBeGreaterThanOrEqual(1.2);
      expect(Math.max(...cage.map((p) => p.h)) - Math.min(...cage.map((p) => p.h)), `${at}: altura do bloco`).toBeGreaterThanOrEqual(1.59);
      const rope = loc.filter((p) => Math.abs(p.u - GALLOWS.cageX) < 0.2 && p.h > 7.2 && p.h < 7.4);
      expect(rope.length, `${at}: corda visível`).toBeGreaterThan(0);
      // sem segunda perna nem grade: abaixo do braço e do bloco só o poste (e a base baixa)
      for (const p of loc.filter((q) => q.h > 0.5 && q.h < 4.4)) expect(Math.hypot(p.u, p.w), `${at}: só um poste embaixo`).toBeLessThanOrEqual(0.95);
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
