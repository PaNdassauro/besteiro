import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { matas, MATA_SIGN, type MataKind } from "../../lib/world/matas";
import { groundAt } from "../../lib/world/field";
import { MATA_DARK, MATA_INK, MATA_PALE, MataMeshes } from "./matas";

describe("as coisas de mata: a malha", () => {
  const m = new MataMeshes();
  const meshes: THREE.Mesh[] = [];
  m.group.traverse((o) => {
    if (o instanceof THREE.Mesh) meshes.push(o);
  });
  // Rodada 16: a canoa saiu da malha com luz (o casco pegava meio-tom pontilhado conforme o lado do sol) pra uma malha sem luz, só dela:
  // são DUAS malhas, `matas:solid` (raiz, roda e carvão, Lambert) e `matas:canoa` (Basic, tinta lisa). Uma chamada de desenho a mais.
  const mesh = meshes.find((q) => q.name === "matas:solid") as THREE.Mesh;
  const canoaMesh = meshes.find((q) => q.name === "matas:canoa") as THREE.Mesh;
  const col = mesh.geometry.getAttribute("color");

  it("são duas malhas (a de luz e a da canoa, sem luz) que projetam sombra e entram no filtro de geometria, com poucos triângulos por coisa", () => {
    expect(meshes).toHaveLength(2);
    expect(canoaMesh.material).toBeInstanceOf(THREE.MeshBasicMaterial);
    expect(mesh.material).toBeInstanceOf(THREE.MeshLambertMaterial);
    for (const q of meshes) {
      expect(q.castShadow).toBe(true);
      expect(q.userData.geoMaterial).toBeDefined();
    }
    const n = (q: THREE.Mesh): number => q.geometry.getAttribute("position").count;
    expect((n(mesh) + n(canoaMesh)) / 3).toBe(m.triangles);
    expect(m.triangles / matas().length).toBeLessThan(400);
    for (const q of meshes) {
      const p = q.geometry.getAttribute("position");
      for (let i = 0; i < p.count; i++) expect(Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i))).toBe(true);
    }
  });

  // Rodada 16: o casco é tinta lisa (a canoa se deita na beira da mata olhando pra campo aberto, e o papel do chão e do céu é o fundo)
  it("canoa (rodada 16): casco e cavaletes só em tinta lisa, comprido (4,5 m ou mais) e com as duas pontas mais baixas que o dorso e acima da borda do meio", () => {
    const cp = canoaMesh.geometry.getAttribute("position");
    const cc = canoaMesh.geometry.getAttribute("color");
    for (let i = 0; i < cc.count; i++) expect(cc.getX(i), `vértice ${i}`).toBeLessThanOrEqual(MATA_INK + 1e-6);
    for (const one of matas().filter((q) => q.kind === "canoa")) {
      const v: { u: number; h: number }[] = [];
      const g = groundAt(one.x, one.z);
      for (let i = 0; i < cp.count; i++) {
        if (Math.hypot(cp.getX(i) - one.x, cp.getZ(i) - one.z) > 3) continue;
        // u: ao longo do casco (x local, (cos yaw, -sen yaw))
        v.push({ u: (cp.getX(i) - one.x) * Math.cos(one.yaw) - (cp.getZ(i) - one.z) * Math.sin(one.yaw), h: cp.getY(i) - g });
      }
      const at = `canoa#${one.id}`;
      const us = v.map((p) => p.u);
      expect(Math.max(...us) - Math.min(...us), `${at}: comprimento`).toBeGreaterThanOrEqual(4.5);
      const top = (lo: number, hi: number): number => Math.max(...v.filter((p) => p.u >= lo && p.u <= hi).map((p) => p.h));
      const bottom = (lo: number, hi: number): number => Math.min(...v.filter((p) => p.u >= lo && p.u <= hi && p.h > 0.4).map((p) => p.h));
      expect(top(-0.5, 0.5), `${at}: o dorso`).toBeGreaterThanOrEqual(1.8);
      expect(top(1.9, 2.3), `${at}: a ponta`).toBeLessThan(top(-0.5, 0.5)); // as pontas afinam, abaixo do dorso
      expect(bottom(1.9, 2.3), `${at}: a borda sobe pra ponta`).toBeGreaterThan(bottom(-0.5, 0.5) + 0.5);
      // vão de papel sob o casco, entre os dois cavaletes: nada abaixo de 0,5 m no miolo (|u| < 0,8) e a 0,4 m do eixo
      expect(v.filter((p) => Math.abs(p.u) < 0.8 && p.h < 0.5), `${at}: vão sob o casco`).toHaveLength(0);
    }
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
      // altura de cada vértice acima do chão dele (a roda de cogumelos acompanha o relevo); a canoa mora na outra malha
      for (const q of meshes) {
        const p = q.geometry.getAttribute("position");
        for (let i = 0; i < p.count; i++) if (Math.hypot(p.getX(i) - one.x, p.getZ(i) - one.z) < 4.5) hi = Math.max(hi, p.getY(i) - groundAt(p.getX(i), p.getZ(i)));
      }
      return hi;
    };
    for (const k of ["raiz", "roda", "canoa", "carvao"] as const) {
      expect(top(k), k).toBeGreaterThanOrEqual(MATA_SIGN[k].top * 0.9);
      expect(top(k), k).toBeLessThanOrEqual(MATA_SIGN[k].top + 1.6);
    }
  });
});
