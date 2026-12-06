import * as THREE from "three";
import { groundAt } from "../../lib/world/field";
import { matas, mataPoint, RAIZ_AT, RODA_N, RODA_R, type Mata, type MataKind } from "../../lib/world/matas";
import { hash2 } from "../../lib/world/noise";
import { CUT_GEO_MATERIAL } from "../obra";
import { BACK, Builder, FRONT, type V3 } from "../structures";

/**
 * As coisas de mata (dados em `lib/world/matas.ts`): quatro silhuetas fixas, escuras com o claro que o filtro lê no escuro da
 * mata (chapéu de cogumelo, tábua, acha, prateleira de fungo). Uma malha só (luz de Lambert, projeta sombra): UMA chamada de
 * desenho mais o passe de geometria do filtro e o de sombra. Cada uma se lê a 12 m (coluna ≈ 0,19 m, linha ≈ 0,38 m): nada
 * abaixo de uns 5 × 6 células. Ligação: `new MataMeshes()` e `scene.add(m.group)`; malha fixa, não precisa de `update`.
 */
export const MATA_DARK = 0.2;
export const MATA_PALE = 0.92;
/** Tinta pura da canoa: escura com sol e na sombra (o escuro de `MATA_DARK` ainda clareia ao sol). */
export const MATA_INK = 0.05;
const STALK = 0.78;
const ENDS = FRONT | BACK; // sem tampas nas barras

/** Cilindro deitado ao longo do x local: o lado grosso `rb` em +x e o fino `rt` em -x. */
function cylX(b: Builder, rb: number, rt: number, len: number, seg: number, cx: number, cy: number, cz: number, tone: number): void {
  b.cyl(rb, rt, len, seg, cx, cy - len / 2, cz, tone, { rz: Math.PI / 2 });
}

// canoa de casco pra cima (rodada 17): o casco emborcado lia "mesa" e "cogumelo preto" (86, 102, 103). Agora é um barco de verdade visto de
// lado: a borda (a "amurada") é um arco de concha, baixa no meio (1,25 m) e subindo a 2,65 m nas duas pontas, que afinam em bico e passam
// 1,6 m dos cavaletes; o fundo sobe mais tarde que a borda (expoente 3,5 contra 2), então a proa e a popa seguem grossas (0,8 m a 80% do
// caminho) e fecham de repente no bico: a 20 m uma ponta fina some em uma célula e o casco volta a ser uma laje. O casco é uma meia-lua de tinta. O interior é papel: de lado a borda faz o traço e de cima se
// vê o vão claro. Dois cavaletes baixos seguram o meio. Sem luz (tinta lisa de qualquer rumo).
export const CANOA = { half: 2.6, segments: 14, sheerMid: 1.25, sheerRise: 1.4, keelMid: 0.3, sheerCurve: 2, keelCurve: 3.5, beam: 0.55, trestle: 1.0, wall: 0.12 } as const;

/** Perfil do casco na fração `t` (-1 popa, 1 proa) do comprimento: topo da borda, quilha e meia-boca (m). Os três fecham em ponta em |t| = 1. */
export function canoaPerfil(t: number): { sheer: number; keel: number; half: number } {
  const s = Math.abs(t);
  const sheer = CANOA.sheerMid + CANOA.sheerRise * s ** CANOA.sheerCurve;
  const tip = CANOA.sheerMid + CANOA.sheerRise;
  const keel = CANOA.keelMid + (tip - CANOA.keelMid) * s ** CANOA.keelCurve;
  return { sheer, keel, half: CANOA.beam * (1 - s * s) ** 0.55 };
}

function canoa(b: Builder): void {
  const C = CANOA;
  const ring = (i: number): { x: number; sheer: number; keel: number; half: number; floor: number; inner: number } => {
    const t = -1 + (2 * i) / C.segments;
    const p = canoaPerfil(t);
    // o piso interno nunca passa da borda: nas pontas o casco fecha em ponta maciça
    const floor = Math.min(p.keel + 0.1, p.sheer - 0.03);
    return { x: t * C.half, sheer: p.sheer, keel: p.keel, half: p.half, floor, inner: Math.max(p.half - C.wall, 0) };
  };
  for (let i = 0; i < C.segments; i++) {
    const a = ring(i);
    const c = ring(i + 1);
    for (const sz of [-1, 1]) {
      const lat: V3 = [0, 0, sz];
      // bojo de fora, em tinta: da borda à quilha (o fundo chato embaixo não se vê e fica sem tampa)
      b.quad([a.x, a.sheer, sz * a.half], [c.x, c.sheer, sz * c.half], [c.x, c.keel, sz * c.half * 0.55], [a.x, a.keel, sz * a.half * 0.55], MATA_INK, lat);
      // bojo de dentro, em papel
      b.quad([a.x, a.sheer, sz * a.inner], [c.x, c.sheer, sz * c.inner], [c.x, c.floor, sz * c.inner * 0.55], [a.x, a.floor, sz * a.inner * 0.55], MATA_PALE, [0, 0, -sz]);
      // a borda, em tinta: a linha que desenha o perfil do barco
      b.quad([a.x, a.sheer, sz * a.half], [c.x, c.sheer, sz * c.half], [c.x, c.sheer, sz * c.inner], [a.x, a.sheer, sz * a.inner], MATA_INK, [0, 1, 0]);
    }
    // o piso, em papel
    b.quad([a.x, a.floor, -a.inner * 0.55], [c.x, c.floor, -c.inner * 0.55], [c.x, c.floor, c.inner * 0.55], [a.x, a.floor, a.inner * 0.55], MATA_PALE, [0, 1, 0]);
  }
  // os dois cavaletes: duas pernas abertas, que se encontram sob a quilha
  for (const x of [-C.trestle, C.trestle]) {
    const top = canoaPerfil(x / C.half).keel;
    for (const sz of [-1, 1]) b.bar([x, -0.15, sz * 0.8], [x, top, sz * 0.25], 0.32, MATA_INK, ENDS);
  }
}

const BUILD: Readonly<Record<Exclude<MataKind, "canoa">, (b: Builder, m: Mata) => void>> = {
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
    const flat = new Builder();
    for (const m of matas()) {
      const kind = m.kind;
      if (kind === "canoa") flat.at(m.x, groundAt(m.x, m.z), m.z, m.yaw, () => canoa(flat));
      else b.at(m.x, groundAt(m.x, m.z), m.z, m.yaw, () => BUILD[kind](b, m));
    }
    this.triangles = b.triCount + flat.triCount;
    if (b.triCount > 0) {
      const mesh = new THREE.Mesh(b.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
      mesh.name = "matas:solid";
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.geoMaterial = CUT_GEO_MATERIAL;
      this.group.add(mesh);
    }
    // a canoa sem luz: com Lambert o casco pegava meio-tom (pontilhado) conforme o lado do sol; sem luz é tinta lisa de qualquer rumo
    if (flat.triCount > 0) {
      const mesh = new THREE.Mesh(flat.build(), new THREE.MeshBasicMaterial({ vertexColors: true }));
      mesh.name = "matas:canoa";
      mesh.castShadow = true;
      mesh.userData.geoMaterial = CUT_GEO_MATERIAL;
      this.group.add(mesh);
    }
  }
}
