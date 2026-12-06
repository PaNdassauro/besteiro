import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { LINTEL_H, peakRing, PORTAL_H, PORTAL_W } from "../../lib/world/peakRing";
import { PeakRingMesh, RING_INK } from "./peakRing";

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

  it("tudo em tinta, e a geometria é finita", () => {
    for (let i = 0; i < col.count; i++) expect(col.getX(i), `vértice ${i}`).toBeLessThanOrEqual(RING_INK + 1e-6);
    for (let i = 0; i < pos.count; i++) expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))).toBe(true);
  });

  /** Vértices a até 6 m (em planta) de um ponto. */
  const around = (x: number, z: number, rad = 6): { x: number; y: number; z: number }[] => {
    const out: { x: number; y: number; z: number }[] = [];
    for (let i = 0; i < pos.count; i++) if (Math.hypot(pos.getX(i) - x, pos.getZ(i) - z) <= rad) out.push({ x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i) });
    return out;
  };

  it("cada pedra chega à altura declarada acima do chão do cume e nunca invade o raio da arena (nem o topo inclinado)", () => {
    for (const [i, s] of r.stones.entries()) {
      const v = around(s.x, s.z, 2.6).filter((p) => Math.hypot(p.x - s.x, p.z - s.z) <= 2.6);
      const top = Math.max(...v.map((p) => p.y)) - r.floor;
      // a inclinação (≤ 6°) encurta o topo um pouco: ele cai no máximo cos(6°) da altura
      expect(top, `pedra ${i}`).toBeGreaterThanOrEqual(s.h * 0.99 - 0.35);
      expect(top, `pedra ${i}`).toBeLessThanOrEqual(s.h + (s.portal ? LINTEL_H : 0) + 0.05); // o lintel sobe 1,1 m acima das do portal
      for (const p of v) expect(Math.hypot(p.x - r.cx, p.z - r.cz), `pedra ${i}: vértice dentro do raio`).toBeGreaterThanOrEqual(r.arenaR);
    }
  });

  it("o portal: o lintel cobre as duas pedras altas e o topo do conjunto passa de 9 m do chão do cume", () => {
    const [a, b] = r.stones.filter((s) => s.portal);
    const v = around(r.lintel.x, r.lintel.z, 8).filter((p) => p.y > r.floor + PORTAL_H - 0.01);
    expect(v.length).toBeGreaterThan(0);
    const along = (p: { x: number; z: number }): number => (p.x - r.lintel.x) * Math.cos(r.lintel.yaw) - (p.z - r.lintel.z) * Math.sin(r.lintel.yaw);
    const w = Math.max(...v.map(along)) - Math.min(...v.map(along));
    expect(w).toBeGreaterThanOrEqual(Math.hypot(a.x - b.x, a.z - b.z) + PORTAL_W);
    expect(Math.max(...v.map((p) => p.y)) - r.floor).toBeGreaterThanOrEqual(9);
  });
});
