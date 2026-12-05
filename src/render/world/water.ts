import * as THREE from "three";
import { LAKE, RIVER_W } from "../../lib/world/layout";
import { lakeRadius, river } from "../../lib/world/terrain";
import { WATER_GEO_MATERIAL } from "../obra";
import { canvasTexture } from "../textures";

/**
 * Ondinhas: base clara (a água espelha o céu) com riscos mais claros, que correm com o tempo. Quem desenha a
 * onda de verdade é o filtro (tom liso + traços, pela marca `WATER_GEO_MATERIAL`); isto só dá o tom.
 */
function rippleTexture(): THREE.CanvasTexture {
  const tex = canvasTexture(256, (g, n, rnd) => {
    g.fillStyle = "#c4c4c4";
    g.fillRect(0, 0, n, n);
    for (let i = 0; i < 160; i++) {
      const v = 215 + Math.floor(rnd() * 40);
      g.strokeStyle = `rgb(${v},${v},${v})`;
      g.lineWidth = 2 + rnd() * 2;
      const x = rnd() * n;
      const y = rnd() * n;
      const l = 10 + rnd() * 30;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + l / 2, y - 3 - rnd() * 3, x + l, y);
      g.stroke();
    }
  });
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

/** Lago e rio. `update` faz a água correr. */
export class Water {
  readonly group = new THREE.Group();
  private lakeTex = rippleTexture();
  private riverTex = rippleTexture();

  constructor() {
    const mat = (map: THREE.Texture) =>
      new THREE.MeshLambertMaterial({ map, color: 0xffffff, transparent: false, side: THREE.DoubleSide });

    // lago: leque com a margem irregular, um pouco além da borda pra encostar no barranco
    const segs = 96;
    const pos: number[] = [LAKE.x, LAKE.y, LAKE.z];
    const uv: number[] = [LAKE.x / 14, LAKE.z / 14];
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const r = lakeRadius(LAKE.x + Math.cos(a), LAKE.z + Math.sin(a)) + 3;
      const x = LAKE.x + Math.cos(a) * r;
      const z = LAKE.z + Math.sin(a) * r;
      pos.push(x, LAKE.y, z);
      uv.push(x / 14, z / 14);
    }
    const idx: number[] = [];
    for (let i = 1; i <= segs; i++) idx.push(0, i + 1, i);
    const lake = new THREE.BufferGeometry();
    lake.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    lake.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    lake.setIndex(idx);
    lake.computeVertexNormals();
    this.lakeTex.repeat.set(1, 1);
    this.group.add(new THREE.Mesh(lake, mat(this.lakeTex)));

    // rio: fita ao longo do curso, no nível d'água de cada ponto; v corre rio abaixo
    // a foz: a fita desce até o nível do lago e para na margem (senão vira um teto sobre a água)
    const r: { x: number; y: number; z: number }[] = [];
    for (const p of river()) {
      const ld = Math.hypot(p.x - LAKE.x, p.z - LAKE.z) - lakeRadius(p.x, p.z);
      const k = Math.min(1, Math.max(0, ld / 28));
      r.push({ x: p.x, y: LAKE.y + 0.03 + (p.y - LAKE.y) * k, z: p.z });
      if (ld < -3) break;
    }
    const rp: number[] = [];
    const ruv: number[] = [];
    const ri: number[] = [];
    let along = 0;
    for (let i = 0; i < r.length; i++) {
      const a = r[Math.max(0, i - 1)];
      const b = r[Math.min(r.length - 1, i + 1)];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const l = Math.hypot(dx, dz) || 1;
      const nx = -dz / l;
      const nz = dx / l;
      if (i > 0) along += Math.hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z);
      const w = RIVER_W + 1.5;
      rp.push(r[i].x + nx * w, r[i].y, r[i].z + nz * w, r[i].x - nx * w, r[i].y, r[i].z - nz * w);
      ruv.push(0, along / 12, 1, along / 12);
      if (i > 0) {
        const k = i * 2;
        ri.push(k - 2, k - 1, k, k - 1, k + 1, k);
      }
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute("position", new THREE.Float32BufferAttribute(rp, 3));
    rg.setAttribute("uv", new THREE.Float32BufferAttribute(ruv, 2));
    rg.setIndex(ri);
    rg.computeVertexNormals();
    this.group.add(new THREE.Mesh(rg, mat(this.riverTex)));
    for (const m of this.group.children) {
      m.receiveShadow = true;
      m.userData.geoMaterial = WATER_GEO_MATERIAL;
    }
  }

  update(time: number): void {
    this.lakeTex.offset.set(time * 0.01, time * 0.006);
    this.riverTex.offset.set(0, -time * 0.12);
  }
}
