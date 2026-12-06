import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { BEACON, CANOPY_TOP } from "../../lib/world/beacons";
import { groundAt } from "../../lib/world/field";
import { WAYMARKS } from "../../lib/world/sites";
import { BEACON_MESH_MIN, Beacons } from "./beacons";

describe("faróis de mata", () => {
  const marks = WAYMARKS.filter((m) => m.beacon);
  const b = new Beacons(WAYMARKS);

  it("são 5 ou 6, no máximo dois de cada tipo, e cada um no pé de um marco", () => {
    expect(marks.length).toBeGreaterThanOrEqual(5);
    expect(marks.length).toBeLessThanOrEqual(6);
    for (const k of ["arvore", "totem", "fogo"] as const) expect(marks.filter((m) => m.beacon === k).length, k).toBeLessThanOrEqual(2);
    expect(new Set(marks.map((m) => m.beacon)).size).toBe(3);
    expect(b.info).toHaveLength(marks.length);
  });

  it("a malha fixa de cada um passa da copa mais alta (17,5 m) e dos 14 m pedidos", () => {
    for (const i of b.info) {
      expect(i.top, `${i.kind} ${i.x},${i.z}`).toBeGreaterThanOrEqual(BEACON_MESH_MIN[i.kind]);
      expect(i.top).toBeGreaterThanOrEqual(14);
    }
    for (const k of ["arvore", "totem"] as const) expect(BEACON[k].top).toBeGreaterThan(CANOPY_TOP);
    expect(BEACON.fogo.top).toBeGreaterThan(CANOPY_TOP);
  });

  it("a geometria sai do chão e fica de pé: o ponto mais alto bate com o topo declarado", () => {
    const solid = b.group.getObjectByName("beacons:solid") as THREE.Mesh;
    const pos = solid.geometry.getAttribute("position");
    let maxY = -Infinity;
    for (let i = 0; i < pos.count; i++) maxY = Math.max(maxY, pos.getY(i));
    const tallest = Math.max(...b.info.map((i) => groundAt(i.x, i.z) + i.top));
    expect(maxY).toBeCloseTo(tallest, 0);
    for (let i = 0; i < pos.count; i++) expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))).toBe(true);
  });

  it("o fogo tem fumaça que passa dos 30 m e brasa; só ele", () => {
    const fogos = marks.filter((m) => m.beacon === "fogo").length;
    const smoke = b.group.getObjectByName("beacons:smoke") as THREE.InstancedMesh;
    const embers = b.group.getObjectByName("beacons:embers") as THREE.InstancedMesh;
    expect(smoke.count).toBeGreaterThan(0);
    expect(embers.count).toBe(fogos * 2);
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    let top = -Infinity;
    for (let i = 0; i < smoke.count; i++) {
      smoke.getMatrixAt(i, m);
      p.setFromMatrixPosition(m);
      top = Math.max(top, p.y);
    }
    const base = Math.min(...marks.filter((q) => q.beacon === "fogo").map((q) => groundAt(q.x, q.z)));
    expect(top).toBeGreaterThan(base + 30);
  });

  it("a fumaça é tinta de dia e clareia de noite; update não quebra em nenhum instante", () => {
    const mat = (b.group.getObjectByName("beacons:smoke") as THREE.InstancedMesh).material as THREE.MeshBasicMaterial;
    b.update(3.7, 1);
    const day = mat.color.r;
    b.update(3.7, 0);
    expect(mat.color.r).toBeGreaterThan(day);
    for (const t of [0, 1, 17.5, 1e4]) expect(() => b.update(t, 0.5)).not.toThrow();
  });
});
