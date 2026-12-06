import * as THREE from "three";
import { groundAt } from "../../lib/world/field";
import { peakRing, type PeakRing, type RingStone } from "../../lib/world/peakRing";
import { CUT_GEO_MATERIAL } from "../obra";
import { Builder } from "../structures";

/**
 * A borda do cume (dados e regra em `lib/world/peakRing.ts`): um círculo de menires em tinta, logo fora do raio da arena,
 * com um portal (duas pedras mais altas e um lintel) onde a trilha chega. Tudo em `INK` contra o papel do céu e do
 * chão, numa malha só que projeta sombra: UMA chamada de desenho (mais o passe de geometria do filtro e o de sombra).
 * Cada pedra é um prisma que afina pra cima, mais uma ponta mais fina, inclinada pra fora com um jitter semeado, e
 * enterrada até o pé mais baixo (a encosta cai do lado de fora). Malha fixa: nada aqui se mexe.
 * Ligação: `new PeakRingMesh()` e `scene.add(ring.group)`; não precisa de `update`.
 */
export const RING_INK = 0.05;

/** O pé mais baixo do chão sob a planta de uma pedra (4 cantos e o centro): a pedra enterra até ali. */
function lowestGround(s: RingStone): number {
  let lo = s.ground;
  const c = Math.cos(s.yaw);
  const n = Math.sin(s.yaw);
  for (const [u, w] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
    // o x local cai em (cos yaw, -sin yaw) e o z local em (sin yaw, cos yaw)
    const x = s.x + (u * s.w * 0.5) * c + (w * s.d * 0.5) * n;
    const z = s.z - (u * s.w * 0.5) * n + (w * s.d * 0.5) * c;
    lo = Math.min(lo, groundAt(x, z));
  }
  return lo;
}

/** Uma pedra de pé: corpo que afina e uma ponta mais fina por cima, inclinadas em torno do pé (já enterrado). */
function stone(b: Builder, s: RingStone, floor: number): void {
  const base = lowestGround(s) - 0.8;
  const top = floor + s.h;
  const H = top - base;
  const body = H * 0.8;
  b.frame(s.x, base, s.z, -s.lean, s.yaw, s.roll, () => {
    b.prism(s.w, s.d, s.w * 0.82, s.d * 0.82, body, 0, 0, 0, RING_INK);
    // a ponta: mais estreita, um pouco torta, é o que faz do bloco um menir e não um pilar
    b.prism(s.w * 0.82, s.d * 0.82, s.w * 0.42, s.d * 0.5, H - body, 0, body, 0, RING_INK);
  });
}

/** O lintel: uma laje grossa sobre as duas pedras do portal, mais comprida que o vão. */
function lintel(b: Builder, r: PeakRing): void {
  const L = r.lintel;
  b.box(L.len, L.thick, L.d, L.x, L.y, L.z, RING_INK, { ry: L.yaw });
}

export class PeakRingMesh {
  readonly group = new THREE.Group();
  /** triângulos da malha fixa */
  readonly triangles: number;

  constructor() {
    this.group.name = "peakRing";
    const r = peakRing();
    const solid = new Builder();
    for (const s of r.stones) stone(solid, s, r.floor);
    lintel(solid, r);
    this.triangles = solid.triCount;
    const mesh = new THREE.Mesh(solid.build(), new THREE.MeshBasicMaterial({ vertexColors: true }));
    mesh.name = "peakRing:solid";
    mesh.castShadow = true;
    mesh.userData.geoMaterial = CUT_GEO_MATERIAL;
    this.group.add(mesh);
  }
}
