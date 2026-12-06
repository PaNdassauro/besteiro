import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { peakRing, PORTAL_LEG_H, PORTAL_LINTEL_H, PORTAL_W } from "../../lib/world/peakRing";
import { PeakRingMesh, RING_INK, RING_STRIP } from "./peakRing";

describe("a borda do cume: a malha", () => {
  const m = new PeakRingMesh();
  const r = peakRing();
  const meshes: THREE.Mesh[] = [];
  m.group.traverse((o) => {
    if (o instanceof THREE.Mesh) meshes.push(o);
  });
  const mesh = meshes[0];
  const pos = mesh.geometry.getAttribute("position");
  const col = mesh.geometry.getAttribute("color");

  it("é UMA malha que projeta sombra e entra no filtro de geometria, com poucos triângulos", () => {
    expect(meshes).toHaveLength(1);
    expect(mesh.castShadow).toBe(true);
    expect(mesh.userData.geoMaterial).toBeDefined();
    expect(m.triangles).toBeGreaterThan(300);
    expect(m.triangles).toBeLessThanOrEqual(500);
    expect(pos.count / 3).toBe(m.triangles);
  });

  it("corpo em tinta e só as tiras em papel; a geometria é finita", () => {
    let paper = 0;
    for (let i = 0; i < col.count; i++) {
      const c = col.getX(i);
      if (c > RING_INK + 1e-6) {
        expect(c, `vértice ${i}`).toBeCloseTo(RING_STRIP, 5);
        paper++;
      }
    }
    // duas tiras por face larga, duas faces, 6 vértices por tira: toda pedra alta e toda perna do portal têm corpo e riscas
    // (o marco baixo, de ~1 m, é um bloco liso)
    expect(paper).toBe(r.stones.filter((s) => !s.low).length * 4 * 6);
    for (let i = 0; i < pos.count; i++) expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))).toBe(true);
  });

  /** Vértices a até 6 m (em planta) de um ponto. */
  const around = (x: number, z: number, rad = 6): { x: number; y: number; z: number }[] => {
    const out: { x: number; y: number; z: number }[] = [];
    for (let i = 0; i < pos.count; i++) if (Math.hypot(pos.getX(i) - x, pos.getZ(i) - z) <= rad) out.push({ x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i) });
    return out;
  };

  it("cada pedra chega à altura declarada (o topo em y de mundo) e nunca invade o raio da arena (nem o topo inclinado)", () => {
    for (const [i, s] of r.stones.entries()) {
      const v = around(s.x, s.z, 2.6).filter((p) => Math.hypot(p.x - s.x, p.z - s.z) <= 2.6);
      const top = Math.max(...v.map((p) => p.y));
      // a inclinação (≤ 6°) encurta o topo um pouco: ele cai no máximo cos(6°) da altura visível
      expect(top, `pedra ${i}`).toBeGreaterThanOrEqual(s.top - 0.006 * s.rise - 0.35);
      expect(top, `pedra ${i}`).toBeLessThanOrEqual(s.top + (s.portal ? PORTAL_LINTEL_H : 0) + 0.05); // o lintel sobe a espessura dele acima das pernas
      for (const p of v) expect(Math.hypot(p.x - r.cx, p.z - r.cz), `pedra ${i}: vértice dentro do raio`).toBeGreaterThanOrEqual(r.arenaR);
    }
  });

  it("o marco baixo mostra a altura declarada (`rise`: de ~1 m até o nível do cume) acima do próprio chão, mesmo na encosta (a pedra é enterrada até o pé mais baixo)", () => {
    for (const s of r.stones.filter((q) => q.low)) {
      const v = around(s.x, s.z, 2).filter((p) => Math.hypot(p.x - s.x, p.z - s.z) <= 2);
      expect(Math.max(...v.map((p) => p.y)) - s.ground, "altura sobre o chão do centro").toBeCloseTo(s.rise, 1);
    }
  });

  // mudou: o portal fica sobre a trilha, longe do fim (no fim o vão dava pra tinta); as pernas são retas e o lintel as cobre
  it("o portal: o lintel cobre as duas pernas e o conjunto tem PORTAL_LEG_H mais a espessura do lintel acima do chão mais alto sob elas", () => {
    const [a, b] = r.stones.filter((s) => s.portal);
    const v = around(r.lintel.x, r.lintel.z, 8).filter((p) => p.y > r.lintel.y - 0.01);
    expect(v.length).toBeGreaterThan(0);
    const along = (p: { x: number; z: number }): number => (p.x - r.lintel.x) * Math.cos(r.lintel.yaw) - (p.z - r.lintel.z) * Math.sin(r.lintel.yaw);
    const w = Math.max(...v.map(along)) - Math.min(...v.map(along));
    expect(w).toBeGreaterThanOrEqual(Math.hypot(a.x - b.x, a.z - b.z) + PORTAL_W);
    expect(Math.max(...v.map((p) => p.y)) - Math.max(a.ground, b.ground)).toBeCloseTo(PORTAL_LEG_H + PORTAL_LINTEL_H, 5);
    // centrado em P (na trilha) e com a largura fina ao longo do rumo da trilha, não do raio
    const across = (p: { x: number; z: number }): number => (p.x - r.portal.x) * Math.cos(r.portal.dir) + (p.z - r.portal.z) * Math.sin(r.portal.dir);
    const mid = (Math.max(...v.map(along)) + Math.min(...v.map(along))) / 2;
    expect(Math.abs(mid)).toBeLessThan(0.05);
    expect(Math.max(...v.map(across)) - Math.min(...v.map(across))).toBeLessThanOrEqual(r.lintel.d + 0.05);
  });

  it("as pernas do portal são retas: a largura de cima passa de 90% da de baixo, pra o lintel assentar inteiro", () => {
    for (const s of r.stones.filter((q) => q.portal)) {
      const top = around(s.x, s.z, 2.6).filter((p) => Math.hypot(p.x - s.x, p.z - s.z) <= 2.6 && p.y > s.top - 0.01 && p.y < s.top + 0.01);
      expect(top.length, "vértices do topo da perna").toBeGreaterThan(0);
      const ux = Math.cos(s.yaw);
      const uz = -Math.sin(s.yaw);
      const span = Math.max(...top.map((p) => (p.x - s.x) * ux + (p.z - s.z) * uz)) - Math.min(...top.map((p) => (p.x - s.x) * ux + (p.z - s.z) * uz));
      expect(span).toBeGreaterThanOrEqual(s.w * 0.9);
    }
  });
});
