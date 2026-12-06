import * as THREE from "three";
import { groundAt } from "../../lib/world/field";
import { peakRing, type PeakRing, type RingStone } from "../../lib/world/peakRing";
import { CUT_GEO_MATERIAL } from "../obra";
import { Builder } from "../structures";

/**
 * A borda do cume (dados e regra em `lib/world/peakRing.ts`): um círculo de menires em tinta, logo fora do raio da
 * arena, com UM vão de entrada onde a trilha acaba e marcos BAIXOS onde a encosta é íngreme demais pra uma pedra alta.
 * O portal (duas pernas retas e um lintel) não está no anel: atravessa a própria trilha, bem antes do fim, de frente
 * pra quem sobe, com o vão contra o céu. Tudo em `INK` contra o papel do céu e do chão, numa malha só que projeta sombra:
 * UMA chamada de desenho (mais o passe de geometria do filtro e o de sombra). Cada menir é um prisma que afina pra
 * cima, mais uma ponta mais fina, inclinada pra fora com um jitter semeado, e enterrada até o pé mais baixo (a encosta
 * cai do lado de fora). Malha fixa: nada aqui se mexe.
 * Ligação: `new PeakRingMesh()` e `scene.add(ring.group)`; não precisa de `update`.
 */
export const RING_INK = 0.05;
/** Tom das tiras de papel nas faces: o filtro decide o tom pela luminância, e tinta sobre a serra em tinta lia como "janela vazia". */
export const RING_STRIP = 0.9;
/** Tiras por face (largura em m, e a que fração da largura da pedra cada uma fica do eixo) e a folga que as tira da face. */
const STRIP_W = 0.34;
const STRIP_AT: readonly number[] = [-0.24, 0.24];
const STRIP_OUT = 0.05;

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

/**
 * Uma pedra de pé: corpo que afina e uma ponta mais fina por cima, inclinadas em torno do pé (já enterrado). A perna do
 * portal é reta até o topo chato (o lintel assenta inteiro nela); o marco baixo é um bloco raso que afina um pouco.
 */
function stone(b: Builder, s: RingStone): void {
  const base = lowestGround(s) - 0.8;
  const H = s.top - base;
  if (s.low) {
    b.frame(s.x, base, s.z, 0, s.yaw, 0, () => b.prism(s.w, s.d, s.w * 0.7, s.d * 0.7, H, 0, 0, 0, RING_INK));
    return;
  }
  if (s.portal) {
    b.frame(s.x, base, s.z, 0, s.yaw, 0, () => {
      b.prism(s.w, s.d, s.w * 0.94, s.d * 0.94, H, 0, 0, 0, RING_INK);
      strips(b, s, H, 0.06);
    });
    return;
  }
  const body = H * 0.8;
  b.frame(s.x, base, s.z, -s.lean, s.yaw, s.roll, () => {
    b.prism(s.w, s.d, s.w * 0.82, s.d * 0.82, body, 0, 0, 0, RING_INK);
    // a ponta: mais estreita, um pouco torta, é o que faz do bloco um menir e não um pilar
    b.prism(s.w * 0.82, s.d * 0.82, s.w * 0.42, s.d * 0.5, H - body, 0, body, 0, RING_INK);
    strips(b, s, body, 0.18);
  });
}

/**
 * Tiras verticais de papel nas duas faces largas (a de dentro, +z local, e a de fora, -z): uma pedra em tinta contra a
 * serra em tinta sumia ("janelas vazias"); com duas riscas claras ela ganha corpo e lê como pedra. Seguem o afinar do corpo (`narrow`: quanto ele estreita no topo).
 */
function strips(b: Builder, s: RingStone, body: number, narrow: number): void {
  const y0 = body * 0.14;
  const y1 = body * 0.9;
  const taper = (y: number): number => 1 - narrow * (y / body);
  for (const at of STRIP_AT) {
    const xa = (at - STRIP_W / (2 * s.w)) * s.w;
    const xb = (at + STRIP_W / (2 * s.w)) * s.w;
    const f = (x: number, y: number, side: 1 | -1): [number, number, number] => [x * taper(y), y, side * (s.d * taper(y) * 0.5 + STRIP_OUT)];
    b.quad(f(xa, y0, 1), f(xb, y0, 1), f(xb, y1, 1), f(xa, y1, 1), RING_STRIP);
    b.quad(f(xb, y0, -1), f(xa, y0, -1), f(xa, y1, -1), f(xb, y1, -1), RING_STRIP);
  }
}

/** O lintel: uma laje grossa sobre as duas pedras do portal (sobre a trilha), mais comprida que o vão. */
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
    for (const s of r.stones) stone(solid, s);
    lintel(solid, r);
    this.triangles = solid.triCount;
    const mesh = new THREE.Mesh(solid.build(), new THREE.MeshBasicMaterial({ vertexColors: true }));
    mesh.name = "peakRing:solid";
    mesh.castShadow = true;
    mesh.userData.geoMaterial = CUT_GEO_MATERIAL;
    this.group.add(mesh);
  }
}
