import * as THREE from "three";
import { groundAt } from "../../lib/world/field";
import { BEACON, type BeaconKind } from "../../lib/world/beacons";
import { CUT_GEO_MATERIAL, NO_OUTLINE_LAYER } from "../obra";
import { Builder } from "../structures";
import { plumeDrift, plumeRise, SMOKE_DAY, SMOKE_NIGHT } from "./findSigns";
import { GLOW_COLOR } from "./siteMeshes";

/**
 * Os faróis de mata: uma peça alta no miolo de cada mancha de mata densa, mais alta que a copa (o pinheiro alto tem
 * ~14 m e escala até 1,25: ~17,5 m), de silhueta própria. Os dados (onde, que tipo, topo e alcance) moram em
 * `lib/world/beacons.ts` e em `WAYMARKS` (campo `beacon`); aqui só o desenho. Os seis têm brasa ou chama no alto (o
 * acento é o que chama de longe, igual ao fogo, que as personas acharam "o único que funciona"):
 * - arvore: árvore morta em TINTA (acima da copa o fundo é o céu, papel): tronco de 1 m, seis galhos grossos (0,5 m)
 *   que abrem num leque de ~9 m acima da copa, e uma lanterna de brasa pendurada num galho;
 * - totem: poste grosso de 20 m com uma trave larga (4,4 m) no alto, chifres nas pontas e crânios pendurados em bloco
 *   cheio, a brasa no centro: um "T" com chifres em tinta contra o céu, pra ser forma e não ponto;
 * - fogo: tripé de varas de 16 m com um cesto de brasa no topo e uma COLUNA de fumaça que afina com a altura (gorda
 *   na base, fina no alto), em vez da bola que de dia lia como "um bloco preto pendurado".
 * Como os outros sinais: tons por vértice, sem luz.
 */

const WOOD = 0.3;
/**
 * Tinta: tudo o que passa da copa se recorta contra o CÉU, que de dia é papel. A árvore morta e o cacho do totem
 * eram claros ("contra a copa preta dos pinheiros"), e em print a 30 e a 67 m sumiam no céu: só a brasa se lia.
 */
export const INK = 0.05;
const ASH = 0.22;
/** Meia altura da brasa e o quanto a pluma sobe (a de `findSigns` sobe 30 m a partir da chaminé; aqui 22 m do cesto). */
const FIRE_HEIGHT = 15.4;
const PLUME_SCALE = 0.75;
/** A coluna de fumaça: tufos que seguem a subida da pluma dos achados, mas com raio que só diminui (`columnRadius`) e vento fraco. */
const COLUMN_PUFFS = 16;
const COLUMN_R0 = 2.4;
const COLUMN_R1 = 0.7;
const COLUMN_DRIFT = 0.4;
/** Rumo do vento no plano (rad), o mesmo de `findSigns`. */
const WIND_YAW = 0.6;
const SMOKE_RATE = 0.06;
const ENDS = 12; // sem tampas nas barras (faces 4 e 8 do `Builder`)

type V3 = readonly [number, number, number];

export type BeaconInfo = { x: number; z: number; kind: BeaconKind; /** topo da malha fixa (m acima do chão) */ top: number };

/** Número reproduzível em [0, 1) a partir de dois números. */
function jit(a: number, b: number): number {
  const x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/** Raio do tufo da coluna na fração `u` da subida: gorda na base e fina no alto, nunca uma bola. */
export const columnRadius = (u: number): number => COLUMN_R1 + (COLUMN_R0 - COLUMN_R1) * Math.pow(1 - u, 1.1);

/** Uma brasa que acende no alto de um farol (`at` é a base; `scale`, o tamanho da maior pedra de brasa). */
type Glow = { at: V3; scale: number };

/** Árvore morta clara: tronco grosso, leque de galhos grossos de ~9 m de largura por cima da copa e uma lanterna de brasa. */
function dead(b: Builder, x: number, z: number, glows: Glow[]): number {
  const y = groundAt(x, z);
  b.cyl(0.62, 0.45, 14.2, 10, x, y - 0.3, z, INK, { skip: 1 });
  b.cyl(0.45, 0.14, 6, 8, x, y + 13.9, z, INK);
  // raízes expostas
  for (let k = 0; k < 4; k++) {
    const a = k * 1.6 + jit(x, z);
    b.bar([x, y + 1, z], [x + Math.cos(a) * 1.8, y - 0.1, z + Math.sin(a) * 1.8], 0.42, INK, ENDS);
  }
  // seis galhos grossos saindo do alto do tronco, abrindo em leque; cada um se bifurca na ponta
  const a0 = jit(z, x) * 6.28;
  for (let k = 0; k < 6; k++) {
    const a = a0 + (k * Math.PI * 2) / 6 + (jit(k, x) - 0.5) * 0.4;
    const base = [x, y + 12.4 + (k % 3) * 0.9, z] as const;
    const reach = 3.5 + (k % 2) * 0.5;
    const tip = [x + Math.cos(a) * reach, y + 17.2 + (k % 3) * 0.55, z + Math.sin(a) * reach] as const;
    b.bar(base, tip, 0.5, INK, ENDS);
    for (const turn of [-0.55, 0.55]) {
      const e = [tip[0] + Math.cos(a + turn) * 1.2, tip[1] + 2.2, tip[2] + Math.sin(a + turn) * 1.2] as const;
      b.bar(tip, e, 0.36, INK, ENDS);
    }
    // a lanterna de brasa pendura do primeiro galho, a 70% do caminho
    if (k === 0) {
      const hx = base[0] + (tip[0] - base[0]) * 0.75;
      const hy = base[1] + (tip[1] - base[1]) * 0.75;
      const hz = base[2] + (tip[2] - base[2]) * 0.75;
      b.bar([hx, hy, hz], [hx, hy - 1.5, hz], 0.07, WOOD, ENDS);
      b.box(0.55, 0.12, 0.55, hx, hy - 1.55, hz, WOOD);
      glows.push({ at: [hx, hy - 1.45, hz], scale: 0.36 });
    }
  }
  return y + 20.6;
}

/**
 * O totem acima da copa (os últimos ~5 m, de 17,5 a 23 m): uma trave larga de 4,4 m por 1 m, CRUZADA no mesmo nível por outra
 * de 4 m (de ponta pra primeira ainda se vê uma trave larga: com uma só era uma vara fina), com um galho de chifre
 * subindo de cada ponta das duas (um ramo com uma bifurcação) e três crânios pendurados de cordas curtas, blocos cheios de ~1 m,
 * a brasa no meio. De longe é um "T" com chifres, tudo em tinta contra o céu de papel: a 30 m o cacho de caveiras
 * (0,016·d de coluna = 0,5 m) sumia e o que sobrava era a brasa em cima de um pinheiro.
 */
export const TOTEM = { barLen: 4.4, crossLen: 4, barThick: 1, barY: 20.4, top: 23, skull: [0.95, 1.1, 0.95] as const, pole: 0.5 };

/** O eixo da trave: de lado pro centro do vale, de onde mais se chega (o totem fica na beira, a trave de frente pra quem vem). Em planta, vetor unitário. */
export function totemAxis(x: number, z: number): { ux: number; uz: number } {
  const r = Math.hypot(x, z) || 1;
  return { ux: z / r, uz: -x / r };
}

/** Totem em T com chifres: poste grosso até a trave, galhos nas pontas, crânios pendurados e a brasa no centro. */
function totem(b: Builder, x: number, z: number, glows: Glow[]): number {
  const y = groundAt(x, z);
  const { ux, uz } = totemAxis(x, z);
  const ry = Math.atan2(-uz, ux); // o x local da caixa cai no eixo da trave
  const T = TOTEM;
  const P = (u: number, h: number): [number, number, number] => [x + ux * u, y + h, z + uz * u]; // u ao longo da trave, h acima do chão
  // o poste: grosso, de tinta, até a trave
  b.cyl(T.pole, T.pole * 0.8, T.barY + 0.2, 8, x, y - 0.3, z, INK);
  // a trave larga e, CRUZADA com ela no mesmo nível, uma segunda de 4 m: quem chega de ponta pra primeira (como no print do
  // oeste, olhando ao longo do eixo dela) vê a segunda de frente. Com uma só era "uma vara fina, sem travessa nem chifre"
  const Q = (w: number, h: number): [number, number, number] => [x - uz * w, y + h, z + ux * w]; // w ao longo da trave cruzada
  const bar = P(0, T.barY - T.barThick / 2);
  b.box(T.barLen, T.barThick, T.barThick, bar[0], bar[1], bar[2], INK, { ry });
  b.box(T.crossLen, T.barThick, T.barThick, bar[0], bar[1], bar[2], INK, { ry: ry + Math.PI / 2 });
  // os chifres: o galho sobe e abre das quatro pontas, com uma ponta lateral (bifurcação) cada
  const tipH = T.barY + T.barThick / 2;
  for (const sg of [-1, 1]) {
    const e = T.barLen / 2 - 0.25;
    b.bar(P(sg * e, tipH - 0.1), P(sg * (e + 0.6), T.top), 0.7, INK);
    b.bar(P(sg * (e + 0.2), tipH + 1.3), P(sg * (e - 1.0), T.top - 0.4), 0.55, INK);
    const c = T.crossLen / 2 - 0.25;
    b.bar(Q(sg * c, tipH - 0.1), Q(sg * (c + 0.6), T.top - 0.6), 0.65, INK);
    b.bar(Q(sg * (c + 0.2), tipH + 1.0), Q(sg * (c - 0.9), T.top - 1.0), 0.5, INK);
  }
  // três crânios pendurados: corda curta e um bloco cheio com a mandíbula
  const hang = T.barY - T.barThick / 2;
  T.skull.forEach((size, k) => {
    const u = (k - 1) * 1.45;
    const lo = hang - 0.35 - size; // base do crânio
    b.bar(P(u, hang), P(u, hang - 0.4), 0.22, INK);
    const c = P(u, lo + 0.3);
    b.prism(size, size * 0.9, size * 0.75, size * 0.75, size * 0.75, c[0], c[1], c[2], INK, { ry });
    const j = P(u, lo);
    b.box(size * 0.7, 0.3, size * 0.7, j[0], j[1], j[2], INK, { ry });
  });
  // a brasa no centro da trave, entre os chifres
  const basket = P(0, T.barY + T.barThick / 2);
  b.cyl(0.65, 0.5, 0.55, 8, basket[0], basket[1], basket[2], INK);
  glows.push({ at: [x, y + T.barY + T.barThick / 2 + 0.55, z], scale: 0.6 });
  return y + T.top;
}

/** Tripé de varas com cesto de brasa no alto. Devolve o topo e o ponto do fogo. */
function fire(b: Builder, x: number, z: number): { top: number; at: V3 } {
  const y = groundAt(x, z);
  const a0 = jit(x, z) * Math.PI;
  for (let k = 0; k < 3; k++) {
    const a = a0 + (k * 2 * Math.PI) / 3;
    b.bar([x + Math.cos(a) * 2.6, y - 0.3, z + Math.sin(a) * 2.6], [x + Math.cos(a) * 0.35, y + 16, z + Math.sin(a) * 0.35], 0.3, WOOD, ENDS);
  }
  // o cesto: aro de varas e lenha empilhada; o fogo mesmo é acento (`update`)
  b.cyl(1.2, 0.9, 0.7, 8, x, y + 14.7, z, WOOD);
  for (let k = 0; k < 5; k++) {
    const a = k * 1.3 + a0;
    b.bar([x + Math.cos(a) * 0.9, y + 15.4, z + Math.sin(a) * 0.9], [x - Math.cos(a) * 0.9, y + 15.7, z - Math.sin(a) * 0.9], 0.2, ASH, ENDS);
  }
  // pedras do fogo no chão, em círculo
  for (let k = 0; k < 6; k++) {
    const a = k * 1.05;
    const px = x + Math.cos(a) * 3.4;
    const pz = z + Math.sin(a) * 3.4;
    b.prism(0.7, 0.6, 0.5, 0.45, 0.45, px, groundAt(px, pz) - 0.05, pz, 0.5);
  }
  return { top: y + 16, at: [x, y + FIRE_HEIGHT + 0.6, z] };
}

/** Os faróis de mata: malha fixa, brasa e fumaça. Ligue o `group` à cena e chame `update` a cada quadro. */
export class Beacons {
  readonly group = new THREE.Group();
  /** o que se mexe (nunca projeta sombra) */
  readonly animated: THREE.Mesh[] = [];
  readonly info: BeaconInfo[] = [];
  /** onde cada fogo solta fumaça (a base da coluna) */
  private fires: V3[] = [];
  /** onde cada farol acende a brasa (todos têm uma) */
  private glows: Glow[] = [];
  private embers: THREE.InstancedMesh | null = null;
  private smoke: THREE.InstancedMesh | null = null;
  private smokeMat = new THREE.MeshBasicMaterial({ fog: false });
  private dummy = new THREE.Object3D();

  constructor(marks: readonly { x: number; z: number; beacon?: BeaconKind }[]) {
    this.group.name = "beacons";
    const solid = new Builder();
    for (const m of marks) {
      if (!m.beacon) continue;
      let top: number;
      if (m.beacon === "arvore") top = dead(solid, m.x, m.z, this.glows);
      else if (m.beacon === "totem") top = totem(solid, m.x, m.z, this.glows);
      else {
        const f = fire(solid, m.x, m.z);
        top = f.top;
        this.fires.push(f.at);
        this.glows.push({ at: f.at, scale: 0.55 });
      }
      this.info.push({ x: m.x, z: m.z, kind: m.beacon, top: top - groundAt(m.x, m.z) });
    }
    if (solid.triCount > 0) {
      const mesh = new THREE.Mesh(solid.build(), new THREE.MeshBasicMaterial({ vertexColors: true }));
      mesh.name = "beacons:solid";
      mesh.castShadow = false;
      mesh.userData.geoMaterial = CUT_GEO_MATERIAL;
      this.group.add(mesh);
    }
    if (this.fires.length > 0) {
      const smoke = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), this.smokeMat, this.fires.length * COLUMN_PUFFS);
      smoke.frustumCulled = false;
      smoke.name = "beacons:smoke";
      this.smoke = smoke;
      this.group.add(smoke);
      this.animated.push(smoke);
    }
    // brasa: losangos em acento (o mesmo vocabulário das lanternas dos mastros), duas pedras empilhadas por farol
    const embers = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1), new THREE.MeshBasicMaterial({ color: GLOW_COLOR, fog: false }), this.glows.length * 2);
    embers.layers.set(NO_OUTLINE_LAYER);
    embers.frustumCulled = false;
    embers.name = "beacons:embers";
    this.embers = embers;
    this.group.add(embers);
    this.animated.push(embers);
    this.update(0, 1);
  }

  /** `t` em segundos, `day` de 0 (noite) a 1 (dia): a fumaça é tinta de dia e clareia de noite, como a dos outros sinais. */
  update(t: number, day: number): void {
    this.smokeMat.color.setScalar(SMOKE_NIGHT + (SMOKE_DAY - SMOKE_NIGHT) * day);
    const d = this.dummy;
    const wx = Math.cos(WIND_YAW);
    const wz = Math.sin(WIND_YAW);
    if (this.smoke) {
      let n = 0;
      for (let s = 0; s < this.fires.length; s++) {
        const [bx, by, bz] = this.fires[s];
        for (let k = 0; k < COLUMN_PUFFS; k++) {
          const u = (t * SMOKE_RATE + k / COLUMN_PUFFS + s * 0.37) % 1;
          // raio que só diminui com a altura (`columnRadius`), com um fio na boca e no fim pra não pipocar
          const r = columnRadius(u) * Math.min(1, u * 10) * Math.min(1, (1 - u) * 8);
          const drift = plumeDrift(u) * PLUME_SCALE * COLUMN_DRIFT;
          const sway = Math.sin(t * 0.8 + k * 1.9 + s) * 0.35 * u;
          d.position.set(bx + wx * drift - wz * sway, by + plumeRise(u) * PLUME_SCALE, bz + wz * drift + wx * sway);
          d.rotation.set(k * 2.3 + s, k * 1.3 + t * 0.1, k * 0.9);
          d.scale.set(r, r * 1.1, r);
          d.updateMatrix();
          this.smoke.setMatrixAt(n++, d.matrix);
        }
      }
      this.smoke.instanceMatrix.needsUpdate = true;
    }
    if (this.embers) {
      let n = 0;
      const night = 1 - day;
      for (let s = 0; s < this.glows.length; s++) {
        const { at: [x, y, z], scale } = this.glows[s];
        for (let k = 0; k < 2; k++) {
          // de noite a brasa cresce (como a lanterna); de dia fica do tamanho que é
          const flick = 1 + 0.18 * Math.sin(t * 7 + s * 2 + k * 3);
          d.position.set(x, y + (0.2 + k * 0.45) * (scale / 0.55), z);
          d.rotation.set(0, t * 0.8 + k, 0);
          d.scale.setScalar((scale - k * scale * 0.27) * flick * (1 + night * 1.2));
          d.updateMatrix();
          this.embers.setMatrixAt(n++, d.matrix);
        }
      }
      this.embers.instanceMatrix.needsUpdate = true;
    }
  }
}

/** Topo mínimo (m) que cada farol tem de ter na malha fixa: o de `BEACON` menos a pluma, que o fogo põe por cima. */
export const BEACON_MESH_MIN: Readonly<Record<BeaconKind, number>> = { arvore: BEACON.arvore.top - 0.5, totem: BEACON.totem.top - 0.5, fogo: 15 };
