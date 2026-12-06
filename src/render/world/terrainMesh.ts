import * as THREE from "three";
import { field, FIELD_EDGE, FIELD_N, FIELD_STEP } from "../../lib/world/field";
import { hash2, noise2, smoothstep } from "../../lib/world/noise";
import { heightAt, SNOW_LINE } from "../../lib/world/terrain";
import { trailAt } from "../../lib/world/trails";
import { canvasTexture } from "../textures";

/**
 * Chão de mata fechada: quanto o albedo sobe (`lift`) entre as coberturas `from` e `to` do campo de mata. Árvore em
 * mata densa não projeta sombra (`castsShadow` em `propField.ts`), então o chão lá é papel liso como o do campo, e
 * um tico mais claro pra seguir papel um pouco mais tarde no dia. `from` é o mesmo corte da sombra (`FOREST_DENSE`):
 * o chão clareia onde a árvore deixa de projetar, não antes.
 */
export const FOREST_FLOOR = { lift: 0.06, from: 0.5, to: 0.75 } as const;

/** Tom (cinza 0..1) da terra pisada da trilha: bem mais escuro que o chão de mata (~0,56) e que o capim (0,5). */
export const TRAIL_TONE = 0.24;

/**
 * Albedo do chão num ponto (cinza 0..1): capim, chão de mata, rocha nas encostas, neve no alto,
 * terra batida nas estradas e nos lugares, lama na beira d'água.
 */
export function groundTone(x: number, z: number, h: number, slope: number, forest: number, road: number, water: number, place: number): number {
  const n = noise2(x / 9, z / 9, 41) * 0.5 + noise2(x / 2.5, z / 2.5, 42) * 0.25;
  let v = 0.5 + 0.08 * n; // capim
  // mata fechada: papel como o campo. Em tinta (sombra de copa sobre copa) a mata de dia lia como noite, e com
  // manchas de sol era papel picado; tronco, bicho e sinal se recortam no chão claro
  v += FOREST_FLOOR.lift * smoothstep(FOREST_FLOOR.from, FOREST_FLOOR.to, forest);
  v = THREE.MathUtils.lerp(v, 0.3 + 0.1 * n, smoothstep(0.55, 1.0, slope)); // rocha: escura com estrias
  if (slope > 0.55) v += 0.12 * Math.sign(Math.sin(h * 1.7 + n * 3)); // estratos
  v = THREE.MathUtils.lerp(v, 0.64 + 0.06 * n, smoothstep(10, 2, place) * 0.7); // chão batido dos lugares
  v = THREE.MathUtils.lerp(v, 0.7 + 0.05 * n, smoothstep(3.2, 1.6, road)); // estrada clara
  v = THREE.MathUtils.lerp(v, 0.36, smoothstep(3, 0, water)); // lama da margem
  // trilha pisada na mata (`trails.ts`): terra escura, contra o papel do chão de mata de dia; a estrada é clara, ela não
  v = THREE.MathUtils.lerp(v, TRAIL_TONE + 0.05 * n, trailAt(x, z) * 0.95);
  const snow = smoothstep(SNOW_LINE - 4 + 8 * n, SNOW_LINE + 10, h) * (1 - smoothstep(0.85, 1.3, slope));
  v = THREE.MathUtils.lerp(v, 0.97, snow);
  return Math.min(1, Math.max(0.05, v));
}

/** Textura de detalhe que repete a cada poucos metros: risquinhos de capim e grão de terra. */
export function detailTexture(): THREE.CanvasTexture {
  const tex = canvasTexture(256, (g, n, rnd) => {
    g.fillStyle = "#e8e8e8";
    g.fillRect(0, 0, n, n);
    for (let i = 0; i < 700; i++) {
      const v = 190 + Math.floor(rnd() * 65);
      g.strokeStyle = `rgb(${v},${v},${v})`;
      g.lineWidth = 1 + rnd() * 2;
      const x = rnd() * n;
      const y = rnd() * n;
      const a = -Math.PI / 2 + (rnd() - 0.5) * 0.9;
      const l = 4 + rnd() * 9;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      g.stroke();
    }
    for (let i = 0; i < 300; i++) {
      const v = 170 + Math.floor(rnd() * 85);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(rnd() * n, rnd() * n, 2 + rnd() * 3, 2 + rnd() * 3);
    }
  });
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

/** A malha do vale, nó a nó da grade de 2 m (mesma diagonal que `groundAt` usa). */
export function buildTerrain(): THREE.BufferGeometry {
  const f = field();
  const n = FIELD_N;
  const pos = new Float32Array(n * n * 3);
  const col = new Float32Array(n * n * 3);
  const uv = new Float32Array(n * n * 2);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const x = -FIELD_EDGE + i * FIELD_STEP;
      const z = -FIELD_EDGE + j * FIELD_STEP;
      const h = f.height[k];
      pos[k * 3] = x;
      pos[k * 3 + 1] = h;
      pos[k * 3 + 2] = z;
      const hl = f.height[j * n + Math.max(0, i - 1)];
      const hr = f.height[j * n + Math.min(n - 1, i + 1)];
      const hu = f.height[Math.max(0, j - 1) * n + i];
      const hd = f.height[Math.min(n - 1, j + 1) * n + i];
      const slope = Math.hypot(hr - hl, hd - hu) / (4 * FIELD_STEP) * 2;
      const v = groundTone(x, z, h, slope, f.forest[k], f.road[k], f.water[k], f.place[k]);
      col[k * 3] = col[k * 3 + 1] = col[k * 3 + 2] = v;
      uv[k * 2] = x / 5;
      uv[k * 2 + 1] = z / 5;
    }
  }
  const idx = new Uint32Array((n - 1) * (n - 1) * 6);
  let t = 0;
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i;
      const b = a + 1;
      const c = a + n;
      const d = c + 1;
      // (a, c, b) e (c, d, b): diagonal c-b, como em groundAt; frente pra cima
      idx[t++] = a;
      idx[t++] = c;
      idx[t++] = b;
      idx[t++] = c;
      idx[t++] = d;
      idx[t++] = b;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  return g;
}

/**
 * O mesmo vale de `buildTerrain()`, em `tiles × tiles` malhas pra o three recortar o que está fora
 * da vista. As normais vêm da grade inteira (contínuas nas emendas); cada ladrilho copia os nós do
 * seu trecho (a linha de nós da emenda aparece nos dois lados) e tem a própria esfera.
 */
export function buildTerrainTiles(material: THREE.Material, tiles = 8): THREE.Group {
  const full = buildTerrain();
  const n = FIELD_N;
  const quads = n - 1;
  const t = Math.max(1, Math.min(tiles, quads));
  const pos = full.getAttribute("position").array as Float32Array;
  const nor = full.getAttribute("normal").array as Float32Array;
  const col = full.getAttribute("color").array as Float32Array;
  const uv = full.getAttribute("uv").array as Float32Array;
  const group = new THREE.Group();
  group.name = "terrainTiles";
  for (let tj = 0; tj < t; tj++) {
    const j0 = Math.floor((tj * quads) / t);
    const j1 = Math.floor(((tj + 1) * quads) / t);
    for (let ti = 0; ti < t; ti++) {
      const i0 = Math.floor((ti * quads) / t);
      const i1 = Math.floor(((ti + 1) * quads) / t);
      const w = i1 - i0 + 1;
      const h = j1 - j0 + 1;
      const tp = new Float32Array(w * h * 3);
      const tn = new Float32Array(w * h * 3);
      const tc = new Float32Array(w * h * 3);
      const tu = new Float32Array(w * h * 2);
      for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) {
          const src = (j0 + j) * n + (i0 + i);
          const dst = j * w + i;
          for (let c = 0; c < 3; c++) {
            tp[dst * 3 + c] = pos[src * 3 + c];
            tn[dst * 3 + c] = nor[src * 3 + c];
            tc[dst * 3 + c] = col[src * 3 + c];
          }
          tu[dst * 2] = uv[src * 2];
          tu[dst * 2 + 1] = uv[src * 2 + 1];
        }
      }
      const idx = new Uint32Array((w - 1) * (h - 1) * 6);
      let k = 0;
      for (let j = 0; j < h - 1; j++) {
        for (let i = 0; i < w - 1; i++) {
          const a = j * w + i;
          const b = a + 1;
          const c = a + w;
          const d = c + 1;
          // mesma diagonal e mesma frente de buildTerrain
          idx[k++] = a;
          idx[k++] = c;
          idx[k++] = b;
          idx[k++] = c;
          idx[k++] = d;
          idx[k++] = b;
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(tp, 3));
      g.setAttribute("normal", new THREE.BufferAttribute(tn, 3));
      g.setAttribute("color", new THREE.BufferAttribute(tc, 3));
      g.setAttribute("uv", new THREE.BufferAttribute(tu, 2));
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      g.computeBoundingBox();
      g.computeBoundingSphere();
      g.userData.nodes = { w, h }; // nós por linha e por coluna (o ladrilho grosso reaproveita os mesmos nós)
      const mesh = new THREE.Mesh(g, material);
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      mesh.matrixAutoUpdate = false;
      mesh.name = `terrain:${ti},${tj}`;
      group.add(mesh);
    }
  }
  full.dispose();
  return group;
}

/** Passo do ladrilho grosso, em nós da grade fina (4 nós = 8 m). */
export const COARSE_STEP = 4;
/** Distância (m) do ladrilho à câmera a partir da qual ele troca pra malha grossa. */
export const TERRAIN_FAR_ENTER = 140;
/** Volta à malha fina abaixo disso (histerese). */
export const TERRAIN_FAR_EXIT = 120;

/** Escolha pura do nível do ladrilho: `true` = grosso. Entre os dois limiares vale o que já estava. */
export function wantsCoarse(dist: number, wasCoarse: boolean): boolean {
  return wasCoarse ? dist > TERRAIN_FAR_EXIT : dist > TERRAIN_FAR_ENTER;
}

/** Nós da linha grossa: de `step` em `step`, e sempre o último. */
function coarseLine(n: number, step: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n - 1; i += step) out.push(i);
  out.push(n - 1);
  return out;
}

/**
 * Índices do ladrilho grosso de `w × h` nós. O miolo usa só os nós de `step` em `step`, mas a borda do
 * ladrilho segue em todos os nós: as células da beira viram leques que passam por cada nó fino da emenda.
 * Assim a emenda é idêntica à do vizinho, fino ou grosso, e não há fresta nem saia.
 */
export function coarseIndices(w: number, h: number, step = COARSE_STEP): Uint32Array {
  const xs = coarseLine(w, step);
  const ys = coarseLine(h, step);
  const out: number[] = [];
  const v = (i: number, j: number): number => j * w + i;
  type P = readonly [number, number];
  /** Nós finos entre a e b (exclusive) quando a aresta corre pela borda do ladrilho; senão, nenhum. */
  const along = (a: P, b: P): P[] => {
    const di = b[0] - a[0];
    const dj = b[1] - a[1];
    const onI = di === 0 && (a[0] === 0 || a[0] === w - 1);
    const onJ = dj === 0 && (a[1] === 0 || a[1] === h - 1);
    if (!onI && !onJ) return [];
    const n = Math.abs(onI ? dj : di);
    const mid: P[] = [];
    for (let k = 1; k < n; k++) mid.push(onI ? [a[0], a[1] + Math.sign(dj) * k] : [a[0] + Math.sign(di) * k, a[1]]);
    return mid;
  };
  /** Triângulo (a, b, c) na ordem de frente pra cima; null se tem mais de uma aresta de borda. */
  const tri = (a: P, b: P, c: P): number[] | null => {
    const edges: [P, P, P][] = [
      [a, b, c],
      [b, c, a],
      [c, a, b],
    ];
    const fine = edges.filter(([x, y]) => along(x, y).length > 0);
    if (fine.length === 0) return [v(...a), v(...b), v(...c)];
    if (fine.length > 1) return null;
    const [x, y, o] = fine[0]; // aresta x → y da borda, o é o vértice oposto
    const chain = [x, ...along(x, y), y];
    const t: number[] = [];
    for (let k = 0; k + 1 < chain.length; k++) t.push(v(...o), v(...chain[k]), v(...chain[k + 1]));
    return t;
  };
  for (let cj = 0; cj + 1 < ys.length; cj++) {
    for (let ci = 0; ci + 1 < xs.length; ci++) {
      const i0 = xs[ci];
      const i1 = xs[ci + 1];
      const j0 = ys[cj];
      const j1 = ys[cj + 1];
      const A: P = [i0, j0];
      const B: P = [i1, j0];
      const C: P = [i0, j1];
      const D: P = [i1, j1];
      // quina com duas bordas na mesma metade da célula: troca a diagonal pra cada triângulo ter uma só
      const flip = (j0 === 0 && i0 === 0) || (j1 === h - 1 && i1 === w - 1);
      const a = flip ? tri(A, C, D) : tri(A, C, B);
      const b = flip ? tri(A, D, B) : tri(C, D, B);
      if (a && b) {
        out.push(...a, ...b);
        continue;
      }
      // célula que encosta em borda demais (ladrilho minúsculo): fica fina, como em buildTerrain
      for (let j = j0; j < j1; j++) {
        for (let i = i0; i < i1; i++) out.push(v(i, j), v(i, j + 1), v(i + 1, j), v(i, j + 1), v(i + 1, j + 1), v(i + 1, j));
      }
    }
  }
  return Uint32Array.from(out);
}

/**
 * O vale em ladrilhos com dois níveis: o fino de `buildTerrainTiles` (grade de 2 m) e, por cima da mesma
 * lista de nós, um índice grosso (8 m no miolo, borda fina). Só um dos dois aparece por ladrilho, trocado
 * pela distância da câmera com histerese; nenhum nó, cor ou normal é duplicado.
 */
export class TerrainLod {
  readonly group = new THREE.Group();
  private fine: THREE.Mesh[];
  private coarse: THREE.Mesh[] = [];

  constructor(material: THREE.Material, tiles = 8) {
    const fineGroup = buildTerrainTiles(material, tiles);
    this.fine = fineGroup.children as THREE.Mesh[];
    const coarseGroup = new THREE.Group();
    coarseGroup.name = "terrainCoarse";
    for (const f of this.fine) {
      const src = f.geometry;
      const nodes = src.userData.nodes as { w: number; h: number };
      const g = new THREE.BufferGeometry();
      for (const name of ["position", "normal", "color", "uv"]) g.setAttribute(name, src.getAttribute(name));
      g.setIndex(new THREE.BufferAttribute(coarseIndices(nodes.w, nodes.h), 1));
      g.boundingBox = src.boundingBox ? src.boundingBox.clone() : null;
      g.boundingSphere = src.boundingSphere ? src.boundingSphere.clone() : null;
      const m = new THREE.Mesh(g, material);
      m.receiveShadow = f.receiveShadow;
      m.castShadow = f.castShadow;
      m.matrixAutoUpdate = false;
      m.visible = false;
      m.name = `${f.name}:coarse`;
      this.coarse.push(m);
      coarseGroup.add(m);
    }
    this.group.name = "terrain";
    this.group.add(fineGroup, coarseGroup);
  }

  /** Troca o nível de cada ladrilho pela distância horizontal da câmera à caixa dele. */
  update(x: number, z: number): void {
    for (let i = 0; i < this.fine.length; i++) {
      const box = this.fine[i].geometry.boundingBox;
      if (!box) continue;
      const dx = Math.max(box.min.x - x, 0, x - box.max.x);
      const dz = Math.max(box.min.z - z, 0, z - box.max.z);
      const far = wantsCoarse(Math.hypot(dx, dz), this.coarse[i].visible);
      this.coarse[i].visible = far;
      this.fine[i].visible = !far;
    }
  }
}

/**
 * Serra ao longe: grade grossa até 1 km, afundada onde a malha fina já cobre (pra não brigar).
 */
export function buildFarTerrain(): THREE.BufferGeometry {
  const R = 1100;
  const step = 20;
  const n = Math.round((2 * R) / step) + 1;
  const pos = new Float32Array(n * n * 3);
  const col = new Float32Array(n * n * 3);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const x = -R + i * step;
      const z = -R + j * step;
      const inner = Math.abs(x) < FIELD_EDGE - step && Math.abs(z) < FIELD_EDGE - step;
      const h = heightAt(x, z) - (inner ? 6 : 0) + (hash2(i, j, 5) - 0.5) * 3;
      pos[k * 3] = x;
      pos[k * 3 + 1] = h;
      pos[k * 3 + 2] = z;
      const snow = smoothstep(SNOW_LINE, SNOW_LINE + 30, h);
      const v = 0.32 + 0.6 * snow;
      col[k * 3] = col[k * 3 + 1] = col[k * 3 + 2] = v;
    }
  }
  const g = new THREE.PlaneGeometry(1, 1, n - 1, n - 1);
  const idx = g.getIndex();
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("color", new THREE.BufferAttribute(col, 3));
  // índices da PlaneGeometry: (i, j), (i, j+1), (i+1, j)... com j crescendo em +z, a frente fica pra cima
  if (idx) out.setIndex(new THREE.BufferAttribute(Uint32Array.from(idx.array), 1));
  g.dispose();
  out.computeVertexNormals();
  return out;
}
