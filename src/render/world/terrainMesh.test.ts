import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { FOREST_FLOOR, groundTone, buildTerrain, buildTerrainTiles, coarseIndices, COARSE_STEP, TERRAIN_FAR_ENTER, TERRAIN_FAR_EXIT, TerrainLod, wantsCoarse } from "./terrainMesh";
import { FOREST_DENSE } from "../../lib/world/signReach";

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

/** Conta as arestas (dirigidas e sem direção) de uma lista de triângulos. */
function edgeCounts(idx: Uint32Array): { directed: Map<string, number>; undirected: Map<string, number> } {
  const directed = new Map<string, number>();
  const undirected = new Map<string, number>();
  for (let t = 0; t < idx.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = idx[t + e];
      const b = idx[t + ((e + 1) % 3)];
      directed.set(`${a}>${b}`, (directed.get(`${a}>${b}`) ?? 0) + 1);
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      undirected.set(key, (undirected.get(key) ?? 0) + 1);
    }
  }
  return { directed, undirected };
}

describe("coarseIndices", () => {
  // grade plana (x = i, z = j): a frente de cada triângulo tem de apontar pra cima (y > 0), como em buildTerrain
  const up = (idx: Uint32Array, w: number): number => {
    let bad = 0;
    for (let t = 0; t < idx.length; t += 3) {
      const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]].map((k) => [k % w, Math.floor(k / w)]);
      const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); // z do produto em (x, z)
      if (!(cross < 0)) bad++; // x × z aponta pra baixo em coordenadas (i, j): o sinal vem de (a, c, b) em buildTerrain
    }
    return bad;
  };

  for (const [w, h] of [
    [53, 53],
    [53, 41],
    [11, 7],
    [6, 6],
    [3, 3],
    [2, 2],
  ] as const) {
    it(`${w}×${h} nós: sem fresta (borda fina, miolo manifold), frente pra cima e bem menos triângulos`, () => {
      const idx = coarseIndices(w, h);
      const { directed, undirected } = edgeCounts(idx);
      // nenhuma aresta dirigida repete: a malha é consistente e sem sobreposição
      for (const n of directed.values()) expect(n).toBe(1);
      // arestas de uma só face = exatamente os segmentos finos da borda; as outras têm duas faces
      const border = new Set<string>();
      const add = (a: number, b: number): void => void border.add(a < b ? `${a}-${b}` : `${b}-${a}`);
      for (let i = 0; i + 1 < w; i++) {
        add(i, i + 1);
        add((h - 1) * w + i, (h - 1) * w + i + 1);
      }
      for (let j = 0; j + 1 < h; j++) {
        add(j * w, (j + 1) * w);
        add(j * w + w - 1, (j + 1) * w + w - 1);
      }
      for (const [key, n] of undirected) expect(n).toBe(border.has(key) ? 1 : 2);
      for (const key of border) expect(undirected.get(key)).toBe(1);
      expect(up(idx, w)).toBe(0);
      // cobre a mesma área: soma das áreas = (w-1)(h-1)
      let area = 0;
      for (let t = 0; t < idx.length; t += 3) {
        const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]].map((k) => [k % w, Math.floor(k / w)]);
        area += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
      }
      expect(area).toBeCloseTo((w - 1) * (h - 1), 6);
      const fine = (w - 1) * (h - 1) * 2;
      if (w > 10 && h > 10) expect(idx.length / 3).toBeLessThan(fine * 0.3);
      else expect(idx.length / 3).toBeLessThanOrEqual(fine);
    });
  }

  it("o passo é de 8 m (4 nós de 2 m)", () => {
    expect(COARSE_STEP).toBe(4);
  });
});

describe("TerrainLod", () => {
  const lod = new TerrainLod(new THREE.MeshBasicMaterial(), 8);
  const fine = lod.group.children[0].children as THREE.Mesh[];
  const coarse = lod.group.children[1].children as THREE.Mesh[];

  it("histerese: entre os limiares vale o que já estava", () => {
    expect(TERRAIN_FAR_EXIT).toBeLessThan(TERRAIN_FAR_ENTER);
    const mid = (TERRAIN_FAR_ENTER + TERRAIN_FAR_EXIT) / 2;
    expect(wantsCoarse(0, false)).toBe(false);
    expect(wantsCoarse(TERRAIN_FAR_ENTER + 1, false)).toBe(true);
    expect(wantsCoarse(mid, false)).toBe(false);
    expect(wantsCoarse(mid, true)).toBe(true);
    expect(wantsCoarse(TERRAIN_FAR_EXIT - 1, true)).toBe(false);
  });

  it("cada ladrilho tem um par fino/grosso com os mesmos nós, e só um aparece", () => {
    expect(fine.length).toBe(64);
    expect(coarse.length).toBe(64);
    fine.forEach((f, i) => {
      const c = coarse[i];
      for (const name of ["position", "normal", "color", "uv"]) expect(c.geometry.getAttribute(name)).toBe(f.geometry.getAttribute(name));
      expect(c.geometry.boundingSphere?.radius).toBeCloseTo(f.geometry.boundingSphere?.radius ?? -1, 6);
      expect(c.receiveShadow).toBe(true);
      expect(c.castShadow).toBe(false);
    });
    lod.update(0, 0);
    for (let i = 0; i < 64; i++) expect(fine[i].visible !== coarse[i].visible).toBe(true);
  });

  it("perto = fino, longe = grosso, e o grosso tem uma fração dos triângulos", () => {
    lod.update(0, 0);
    const tris = (m: THREE.Mesh): number => (m.geometry.index?.count ?? 0) / 3;
    const drawn = (): number => [...fine, ...coarse].filter((m) => m.visible).reduce((a, m) => a + tris(m), 0);
    const center = fine.filter((m) => m.visible).length;
    expect(center).toBeGreaterThan(0);
    expect(center).toBeLessThan(64); // a distâncias de 140 m+ do centro já há ladrilho grosso
    expect(coarse.some((m) => m.visible)).toBe(true);
    expect(drawn()).toBeLessThan(fine.reduce((a, m) => a + tris(m), 0) * 0.6);
    // o ladrilho sob a câmera é sempre fino
    const under = fine.find((m) => {
      const b = m.geometry.boundingBox;
      return !!b && b.min.x <= 0 && b.max.x >= 0 && b.min.z <= 0 && b.max.z >= 0;
    });
    expect(under?.visible).toBe(true);
    // andar pra um canto não deixa fresta nem some com o chão: todo ladrilho mostra um dos dois
    lod.update(-400, -400);
    for (let i = 0; i < 64; i++) expect(fine[i].visible || coarse[i].visible).toBe(true);
  });
});

describe("chão de mata fechada", () => {
  it("é papel como o campo (a mata de dia não lê como noite), sem faixa mais escura na borda; a estrada segue clara", () => {
    const tone = (forest: number, road: number): number => groundTone(40, 40, 20, 0.1, forest, road, 50, 50);
    expect(tone(0, 50)).toBeGreaterThan(0.42);
    // da campina à mata fechada o tom só sobe: nenhuma cobertura intermediária fica abaixo do campo
    let last = tone(0, 50);
    for (let f = 0.1; f <= 1.001; f += 0.1) {
      expect(tone(f, 50)).toBeGreaterThanOrEqual(last);
      last = tone(f, 50);
    }
    expect(tone(1, 50) - tone(0, 50)).toBeCloseTo(FOREST_FLOOR.lift, 5);
    expect(FOREST_FLOOR.lift).toBeGreaterThan(0);
    expect(FOREST_FLOOR.lift).toBeLessThanOrEqual(0.1);
    expect(tone(1, 0)).toBeGreaterThan(0.6);
    expect(FOREST_FLOOR.from).toBeLessThan(FOREST_FLOOR.to);
    // o chão clareia onde a árvore deixa de projetar sombra (mesmo corte de castsShadow)
    expect(FOREST_FLOOR.from).toBe(FOREST_DENSE);
  });
});
