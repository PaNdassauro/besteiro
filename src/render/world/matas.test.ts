import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { matas, MATA_SIGN, type MataKind } from "../../lib/world/matas";
import { groundAt } from "../../lib/world/field";
import { CANOA, canoaPerfil, MATA_DARK, MATA_INK, MATA_PALE, MataMeshes } from "./matas";

/** Triângulos de cada canoa antes da rodada 17 (casco emborcado em fatias): o teto pra não estourar a cena do dragão. */
const CANOA_TRIS_BEFORE = 360;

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

  // Rodada 17: o casco emborcado lia "mesa" e "cogumelo preto gigante" (86, 102, 103). Agora é barco de casco pra cima, de perfil em meia-lua:
  // a borda sobe nas duas pontas, que fecham em bico e passam dos cavaletes.
  it("canoa (rodada 17): perfil de barco, a borda sobe pelo menos 1,2 m do meio às duas pontas, que fecham em bico e crescem sem degrau", () => {
    expect(canoaPerfil(1).half).toBeCloseTo(0, 6);
    expect(canoaPerfil(-1).half).toBeCloseTo(0, 6);
    expect(canoaPerfil(1).sheer - canoaPerfil(0).sheer).toBeGreaterThanOrEqual(1.2);
    expect(canoaPerfil(1).sheer).toBeCloseTo(canoaPerfil(-1).sheer, 6);
    expect(canoaPerfil(1).keel).toBeCloseTo(canoaPerfil(1).sheer, 6); // o fundo sobe e encontra a borda no bico
    for (let k = 1; k <= 20; k++) {
      const a = canoaPerfil(k / 20);
      const b = canoaPerfil((k - 1) / 20);
      expect(a.sheer, `a borda só sobe em ${k}/20`).toBeGreaterThanOrEqual(b.sheer);
      expect(a.keel, `o fundo só sobe em ${k}/20`).toBeGreaterThanOrEqual(b.keel);
      expect(a.half, `a boca só afina em ${k}/20`).toBeLessThanOrEqual(b.half + 1e-9);
    }
    // a proa não é um fio: a 80% do caminho ainda tem 0,6 m de altura (a 20 m, 1,4 linha) e a boca já estreitou
    const prow = canoaPerfil(0.8);
    expect(prow.sheer - prow.keel, "proa grossa").toBeGreaterThanOrEqual(0.6);
    // meio do casco: pelo menos 2 células de altura a 20 m (1 m de mundo ≈ 2,25 linhas) e 1 m de boca
    const mid = canoaPerfil(0);
    expect(mid.sheer - mid.keel).toBeGreaterThanOrEqual(0.9);
    expect(2 * mid.half).toBeGreaterThanOrEqual(1);
    expect(2 * CANOA.half).toBeGreaterThanOrEqual(5);
    expect(CANOA.half - CANOA.trestle, "as pontas passam dos cavaletes").toBeGreaterThanOrEqual(1.4);
  });

  it("canoa (rodada 17) na malha: tinta por fora e papel por dentro, comprida (5 m ou mais), pontas mais altas que a borda do meio e ar sob elas", () => {
    const cp = canoaMesh.geometry.getAttribute("position");
    const cc = canoaMesh.geometry.getAttribute("color");
    for (let i = 0; i < cc.count; i++) expect(cc.getX(i) <= MATA_INK + 1e-6 || cc.getX(i) >= 0.85, `vértice ${i}: ${cc.getX(i)}`).toBe(true);
    for (const one of matas().filter((q) => q.kind === "canoa")) {
      const v: { u: number; h: number; tone: number }[] = [];
      const g = groundAt(one.x, one.z);
      for (let i = 0; i < cp.count; i++) {
        if (Math.hypot(cp.getX(i) - one.x, cp.getZ(i) - one.z) > 3.2) continue;
        // u: ao longo do casco (x local, (cos yaw, -sen yaw))
        v.push({ u: (cp.getX(i) - one.x) * Math.cos(one.yaw) - (cp.getZ(i) - one.z) * Math.sin(one.yaw), h: cp.getY(i) - g, tone: cc.getX(i) });
      }
      const at = `canoa#${one.id}`;
      const us = v.map((p) => p.u);
      expect(Math.max(...us) - Math.min(...us), `${at}: comprimento`).toBeGreaterThanOrEqual(5);
      const top = (lo: number, hi: number): number => Math.max(...v.filter((p) => p.u >= lo && p.u <= hi).map((p) => p.h));
      // o relevo cai ao lado da canoa: o topo da ponta se compara com o da borda do meio, no mesmo chão de referência
      expect(top(2.2, 2.7) - top(-0.5, 0.5), `${at}: a ponta passa da borda do meio`).toBeGreaterThanOrEqual(1.2);
      expect(top(-2.7, -2.2) - top(-0.5, 0.5), `${at}: a popa também`).toBeGreaterThanOrEqual(1.2);
      // ar sob as pontas: a 2 m do centro (um metro além do cavalete) o casco já está a mais de 0,9 m do chão
      expect(v.filter((p) => Math.abs(p.u) > 2 && p.h < 0.9), `${at}: vão sob as pontas`).toHaveLength(0);
      // o interior é papel: tem vértice claro, e todos abaixo da borda
      const pale = v.filter((p) => p.tone >= 0.85);
      expect(pale.length, `${at}: interior claro`).toBeGreaterThan(20);
    }
  });

  it("a canoa não gasta mais triângulos que a emborcada (360): o saldo da malha de mata só desce", () => {
    const n = canoaMesh.geometry.getAttribute("position").count / 3;
    expect(n / matas().filter((q) => q.kind === "canoa").length).toBeLessThanOrEqual(CANOA_TRIS_BEFORE);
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
