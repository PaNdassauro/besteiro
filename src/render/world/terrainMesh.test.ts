import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildTerrain, buildTerrainTiles } from "./terrainMesh";

const tris = (g: THREE.BufferGeometry): number => (g.index ? g.index.count : g.getAttribute("position").count) / 3;

describe("buildTerrainTiles", () => {
  const mat = new THREE.MeshBasicMaterial();
  const full = buildTerrain();
  const group = buildTerrainTiles(mat, 8);
  const meshes = group.children as THREE.Mesh[];

  it("tem tiles × tiles malhas, com as flags de sombra do terreno", () => {
    expect(meshes.length).toBe(64);
    for (const m of meshes) {
      expect(m.receiveShadow).toBe(true);
      expect(m.castShadow).toBe(false);
      expect(m.material).toBe(mat);
    }
  });

  it("a soma de triângulos é a de buildTerrain", () => {
    const sum = meshes.reduce((a, m) => a + tris(m.geometry), 0);
    expect(sum).toBe(tris(full));
  });

  it("toda esfera contém os vértices do ladrilho", () => {
    let bad = 0;
    const v = new THREE.Vector3();
    for (const m of meshes) {
      const g = m.geometry;
      const sphere = g.boundingSphere;
      expect(sphere).not.toBeNull();
      const pos = g.getAttribute("position");
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i);
        if (!sphere || sphere.distanceToPoint(v) > 1e-3) bad++;
      }
    }
    expect(bad).toBe(0);
  });

  it("normais contínuas nas emendas: iguais às da grade inteira", () => {
    const pos = full.getAttribute("position");
    const nor = full.getAttribute("normal");
    // índice de nó por posição (x, z) na malha inteira
    const byXZ = new Map<string, number>();
    for (let i = 0; i < pos.count; i++) byXZ.set(`${pos.getX(i)},${pos.getZ(i)}`, i);
    let bad = 0;
    for (const m of meshes) {
      const p = m.geometry.getAttribute("position");
      const n = m.geometry.getAttribute("normal");
      for (let i = 0; i < p.count; i++) {
        const k = byXZ.get(`${p.getX(i)},${p.getZ(i)}`);
        if (k === undefined || Math.abs(nor.getX(k) - n.getX(i)) + Math.abs(nor.getY(k) - n.getY(i)) + Math.abs(nor.getZ(k) - n.getZ(i)) > 1e-6) bad++;
      }
    }
    expect(bad).toBe(0);
  });
});
