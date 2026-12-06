import * as THREE from "three";
import { groundAt } from "../../lib/world/field";
import { matas, mataPoint, RAIZ_AT, RODA_N, RODA_R, type Mata, type MataKind } from "../../lib/world/matas";
import { hash2 } from "../../lib/world/noise";
import { CUT_GEO_MATERIAL } from "../obra";
import { Builder } from "../structures";

/**
 * As coisas de mata (dados em `lib/world/matas.ts`): quatro silhuetas fixas, escuras com o claro que o filtro lê no escuro da
 * mata (chapéu de cogumelo, tábua, acha, prateleira de fungo). Uma malha só (luz de Lambert, projeta sombra): UMA chamada de
 * desenho mais o passe de geometria do filtro e o de sombra. Cada uma se lê a 12 m (coluna ≈ 0,19 m, linha ≈ 0,38 m): nada
 * abaixo de uns 5 × 6 células. Ligação: `new MataMeshes()` e `scene.add(m.group)`; malha fixa, não precisa de `update`.
 */
export const MATA_DARK = 0.2;
export const MATA_PALE = 0.92;
const STALK = 0.78;

/** Cilindro deitado ao longo do x local: o lado grosso `rb` em +x e o fino `rt` em -x. */
function cylX(b: Builder, rb: number, rt: number, len: number, seg: number, cx: number, cy: number, cz: number, tone: number): void {
  b.cyl(rb, rt, len, seg, cx, cy - len / 2, cz, tone, { rz: Math.PI / 2 });
}

const BUILD: Readonly<Record<MataKind, (b: Builder, m: Mata) => void>> = {
  // árvore tombada com a raiz em pé: uma roda escura de 3,3 m com as pontas das raízes saindo, o tronco deitado e cogumelos claros
  raiz(b, m) {
    // a raiz fica no chão dela (a encosta cai a seu lado): a roda sobe ou desce com o relevo sob ela
    const root = mataPoint(m, RAIZ_AT, 0);
    const cy = 1.6 + groundAt(root.x, root.z) - groundAt(m.x, m.z);
    b.cyl(1.65, 1.65, 0.55, 10, RAIZ_AT, cy - 0.275, 0, MATA_DARK, { rz: Math.PI / 2 });
    for (let k = 0; k < 11; k++) {
      const a = (k / 11) * Math.PI * 2 + 0.2;
      const r0 = 1.45;
      const r1 = 2.1 + 0.3 * hash2(k, 4, 9);
      b.bar([RAIZ_AT - 0.1, cy + Math.cos(a) * r0, Math.sin(a) * r0], [RAIZ_AT - 0.45, cy + Math.cos(a) * r1, Math.sin(a) * r1], 0.22, MATA_DARK, 0);
    }
    cylX(b, 0.42, 0.58, 5.4, 8, 0.2, 0.55, 0, MATA_DARK);
    for (const x of [-0.8, 0.5, 1.7]) {
      b.cyl(0.6, 0.42, 0.2, 8, x, 1.0, 0, MATA_PALE);
      b.cyl(0.4, 0.28, 0.2, 8, x, 1.18, 0, MATA_PALE);
    }
    for (const [x, z] of [[-1.3, 0.62], [1.1, -0.62]] as const) b.box(0.8, 0.16, 0.6, x, 0.5, z, MATA_PALE);
  },
  // círculo de cogumelos gigantes: oito chapéus claros de 2 m, de pé em volta de um chão limpo
  roda(b, m) {
    const g0 = groundAt(m.x, m.z);
    for (let k = 0; k < RODA_N; k++) {
      const a = (k / RODA_N) * Math.PI * 2;
      const p = mataPoint(m, Math.cos(a) * RODA_R, Math.sin(a) * RODA_R);
      const gy = groundAt(p.x, p.z) - g0;
      const sc = 0.85 + 0.3 * hash2(m.id, k, 21);
      const px = Math.cos(a) * RODA_R;
      const pz = Math.sin(a) * RODA_R;
      b.cyl(0.17 * sc, 0.21 * sc, 1.9 * sc, 6, px, gy - 0.2, pz, STALK);
      b.cyl(1.0 * sc, 0.2 * sc, 0.7 * sc, 9, px, gy + 1.6 * sc, pz, MATA_PALE);
    }
  },
  // canoa virada sobre dois cavaletes: o casco em lente (camadas que afinam) e as tábuas claras nos dois lados
  canoa(b) {
    const layers: [number, number, number, number][] = [[4.6, 0.46, 0.9, 1.0], [4.0, 0.4, 0.86, 1.44], [3.0, 0.36, 0.78, 1.82], [1.6, 0.3, 0.6, 2.16]];
    for (const [w, h, d, y] of layers) b.box(w, h, d, 0, y, 0, MATA_DARK);
    for (let k = 0; k < 7; k++) {
      const x = -1.65 + k * 0.55;
      const top = 1.0 + 1.35 * Math.sqrt(Math.max(0, 1 - (x / 2.45) ** 2)) + 0.1;
      for (const sz of [-1, 1]) b.quad([x - 0.1, 1.05, sz * 0.5], [x + 0.1, 1.05, sz * 0.5], [x + 0.1, top, sz * 0.46], [x - 0.1, top, sz * 0.46], MATA_PALE, [0, 0, sz]);
    }
    for (const x of [-1.5, 1.5]) for (const sz of [-1, 1]) b.bar([x + 0.15 * sz, -0.2, sz * 0.7], [x, 1.05, sz * 0.2], 0.16, MATA_DARK, 0);
  },
  // carvoaria abandonada: o monte escuro, as achas claras encostadas em volta (viram riscos claros no escuro) e a chaminé
  carvao(b) {
    b.cyl(2.3, 0.7, 1.9, 10, 0, -0.3, 0, MATA_DARK);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      b.bar([Math.cos(a) * 2.4, -0.1, Math.sin(a) * 2.4], [Math.cos(a) * 1.35, 1.3, Math.sin(a) * 1.35], 0.3, MATA_PALE, 0);
    }
    b.bar([0, 1.4, 0], [0, 2.6, 0], 0.36, MATA_DARK, 0);
    b.box(0.8, 0.22, 0.8, 0, 2.6, 0, MATA_PALE);
  },
};

export class MataMeshes {
  readonly group = new THREE.Group();
  /** triângulos da malha fixa */
  readonly triangles: number;

  constructor() {
    this.group.name = "matas";
    const b = new Builder();
    for (const m of matas()) b.at(m.x, groundAt(m.x, m.z), m.z, m.yaw, () => BUILD[m.kind](b, m));
    this.triangles = b.triCount;
    if (b.triCount === 0) return;
    const mesh = new THREE.Mesh(b.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
    mesh.name = "matas:solid";
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.geoMaterial = CUT_GEO_MATERIAL;
    this.group.add(mesh);
  }
}
