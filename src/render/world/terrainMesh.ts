import * as THREE from "three";
import { field, FIELD_EDGE, FIELD_N, FIELD_STEP } from "../../lib/world/field";
import { hash2, noise2, smoothstep } from "../../lib/world/noise";
import { heightAt, SNOW_LINE } from "../../lib/world/terrain";
import { canvasTexture } from "../textures";

/**
 * Albedo do chão num ponto (cinza 0..1): capim, chão de mata, rocha nas encostas, neve no alto,
 * terra batida nas estradas e nos lugares, lama na beira d'água.
 */
export function groundTone(x: number, z: number, h: number, slope: number, forest: number, road: number, water: number, place: number): number {
  const n = noise2(x / 9, z / 9, 41) * 0.5 + noise2(x / 2.5, z / 2.5, 42) * 0.25;
  let v = 0.5 + 0.08 * n - 0.14 * forest; // capim, mais escuro na mata
  v = THREE.MathUtils.lerp(v, 0.3 + 0.1 * n, smoothstep(0.55, 1.0, slope)); // rocha: escura com estrias
  if (slope > 0.55) v += 0.12 * Math.sign(Math.sin(h * 1.7 + n * 3)); // estratos
  v = THREE.MathUtils.lerp(v, 0.64 + 0.06 * n, smoothstep(10, 2, place) * 0.7); // chão batido dos lugares
  v = THREE.MathUtils.lerp(v, 0.7 + 0.05 * n, smoothstep(3.2, 1.6, road)); // estrada clara
  v = THREE.MathUtils.lerp(v, 0.36, smoothstep(3, 0, water)); // lama da margem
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
