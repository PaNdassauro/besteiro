import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { isHolding, SPINE_N, type Dragon, type DragonMode } from "../lib/dragon";
import { kindFor } from "../lib/kinds";
import type { V3 } from "../lib/vec";
import { NO_OUTLINE_LAYER } from "./ascii";
import { FIGURE_GEO_MATERIAL, HOSTILE_GEO_MATERIAL } from "./obra";
import { scaleTexture } from "./textures";
import { GLOW_COLOR } from "./world/siteMeshes";

/** Modos em que o golpe está armado (aviso ou golpe): só neles o aro do dragão é acento. */
const ARMED: ReadonlySet<DragonMode> = new Set<DragonMode>(["breathTell", "breath", "swoopTell", "swoop", "slamDive"]);
/**
 * A segunda deixa, em 1 bit: enquanto ele segura a pose depois do aviso, a brasa da garganta pulsa depressa (`hold`,
 * rad/s, com esta amplitude); no instante em que solta o golpe, olhos e brasa estouram `gain` vezes por `seconds`.
 * Sem isto a espera variável seria só um evento: quem reage e quem esquiva por contagem veriam a mesma coisa.
 */
export const SNAP_FLASH = { seconds: 0.18, gain: 1.9, hold: 18, holdAmp: 0.3 } as const;
/** Fator de tamanho do acento `left` segundos depois da soltura (1 fora do estouro). */
export function snapGain(left: number): number {
  return 1 + (SNAP_FLASH.gain - 1) * Math.min(1, Math.max(0, left / SNAP_FLASH.seconds));
}
const RINGS = 40; // anéis do corpo, amostrados sobre a curva da espinha
const RING_FROM = 0.7; // o corpo começa logo atrás do crânio
const WING_T = 4.8; // onde as asas prendem, em unidades de vértebra (no peito)
const FRONT_LEGS = 11; // índice do anel das pernas da frente
const HIND_LEGS = 21;
const HEAD_S = 1.2; // a cabeça é maior que o pescoço: é o que a silhueta precisa pra se ler

// ---- perfil do corpo ---------------------------------------------------------------
/**
 * Raio DESENHADO do corpo (t em unidades de vértebra). Não é o raio de colisão da simulação
 * (`spineRadius`): aqui o pescoço é fino, o tronco é cheio e a cauda afina até uma ponta, pra silhueta
 * separar cabeça, pescoço, tronco e cauda.
 */
const PROFILE: readonly (readonly [number, number])[] = [
  [0, 0.62],
  [2.2, 0.56],
  [3.4, 0.72],
  [4.3, 1.15],
  [5.2, 1.5],
  [7.5, 1.55],
  [9.3, 1.3],
  [10.6, 1.05],
  [12, 0.78],
  [14, 0.48],
  [16, 0.22],
  [SPINE_N - 1, 0.08],
];

export function bodyRadius(t: number): number {
  const c = Math.min(SPINE_N - 1, Math.max(0, t));
  for (let i = 1; i < PROFILE.length; i++) {
    const [t1, r1] = PROFILE[i];
    if (c <= t1) {
      const [t0, r0] = PROFILE[i - 1];
      return r0 + ((r1 - r0) * (c - t0)) / (t1 - t0);
    }
  }
  return PROFILE[PROFILE.length - 1][1];
}

/**
 * Raio (em metros) de uma mancha de acento: cresce com a distância à câmera pra cobrir sempre
 * pelo menos ~1 célula de caractere, sem passar de `max` (senão vira um dragão laranja).
 */
export function accentRadius(dist: number, base: number, k: number, max: number): number {
  return Math.min(max, Math.max(base, dist * k));
}

const EYE_K = 0.022; // ~ 1,7 célula de largura a qualquer distância (campo de visão 72°, célula ~13 px)
const EYE_MAX = 0.9;
const EYE_BASE = 0.28;
const EMBER_K = 0.02;
const EMBER_MAX = 0.85;
const EMBER_BASE = 0.34;
const DEFAULT_DIST = 40; // até a primeira câmera aparecer

// ---- espinha sem alocar --------------------------------------------------------------
const catmull = (a: number, b: number, c: number, d: number, u: number): number =>
  0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u * u * u);

/** Igual a `spineAt` de `lib/dragon`, escrevendo em `out` (nada de objeto novo por quadro). */
export function spineInto(out: THREE.Vector3, spine: readonly V3[], t: number): THREE.Vector3 {
  const last = spine.length - 1;
  const c = Math.min(last, Math.max(0, t));
  const i = Math.min(last - 1, Math.floor(c));
  const u = c - i;
  const p0 = spine[Math.max(0, i - 1)];
  const p1 = spine[i];
  const p2 = spine[i + 1];
  const p3 = spine[Math.min(last, i + 2)];
  return out.set(catmull(p0.x, p1.x, p2.x, p3.x, u), catmull(p0.y, p1.y, p2.y, p3.y, u), catmull(p0.z, p1.z, p2.z, p3.z, u));
}

// ---- asa ---------------------------------------------------------------------
const SHOULDER = new THREE.Vector3(0.75, 0.45, 0.3);
const BODY_REAR = new THREE.Vector3(0.4, 0.0, -4.4); // onde a membrana volta pro corpo
const HUMERUS = new THREE.Vector3(0.8, 0.15, 0.55).normalize();
const FOREARM = new THREE.Vector3(0.86, 0.0, -0.5).normalize();
const L_HUMERUS = 2.7;
const L_FOREARM = 3.1;
const FINGERS = [
  { len: 6.7, angle: -0.12 },
  { len: 6.4, angle: 0.36 },
  { len: 5.4, angle: 0.86 },
  { len: 4.0, angle: 1.38 },
];
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);
const FINGER_OVER = 0.9; // a vareta passa da ponta da membrana: dedo que sai da asa
const SCALLOP_FINGERS = 0.4; // quanto a borda de trás entre dois dedos recua em direção ao pulso
const SCALLOP_REAR = 0.35;

export type WingPose = {
  shoulder: THREE.Vector3;
  elbow: THREE.Vector3;
  wrist: THREE.Vector3;
  tips: THREE.Vector3[];
  rear: THREE.Vector3;
};

const newWingPose = (): WingPose => ({
  shoulder: new THREE.Vector3(),
  elbow: new THREE.Vector3(),
  wrist: new THREE.Vector3(),
  tips: FINGERS.map(() => new THREE.Vector3()),
  rear: new THREE.Vector3(),
});

/** `wingPose` escrevendo numa pose já alocada. */
export function wingPoseInto(p: WingPose, flap: number, fold: number): WingPose {
  const f = Math.min(1, Math.max(0, fold));
  p.elbow
    .copy(HUMERUS)
    .applyAxisAngle(AXIS_Y, f * 0.5)
    .applyAxisAngle(AXIS_Z, flap)
    .multiplyScalar(L_HUMERUS)
    .add(SHOULDER);
  p.wrist
    .copy(FOREARM)
    .applyAxisAngle(AXIS_Y, f * 1.0)
    .applyAxisAngle(AXIS_Z, flap * 1.25)
    .multiplyScalar(L_FOREARM)
    .add(p.elbow);
  const spread = 1 - 0.55 * f;
  for (let i = 0; i < FINGERS.length; i++) {
    p.tips[i]
      .copy(AXIS_X)
      .applyAxisAngle(AXIS_Y, FINGERS[i].angle * spread + f * 1.5)
      .applyAxisAngle(AXIS_Z, flap * 1.45)
      .multiplyScalar(FINGERS[i].len)
      .add(p.wrist);
  }
  p.shoulder.copy(SHOULDER);
  p.rear.copy(BODY_REAR);
  return p;
}

/**
 * Esqueleto da asa direita (+X pra fora, +Z pra cabeça) no espaço do ombro.
 * `flap`: ângulo de batida (rad, positivo sobe). `fold`: 0 aberta … 1 recolhida.
 * A ponta bate mais que o braço, e recolher fecha os dedos como um leque.
 */
export function wingPose(flap: number, fold: number): WingPose {
  return wingPoseInto(newWingPose(), flap, fold);
}

const MEMBRANE_VERTS = 33;
const _mid = new THREE.Vector3();

function put(arr: Float32Array, at: number, v: THREE.Vector3): number {
  arr[at] = v.x;
  arr[at + 1] = v.y;
  arr[at + 2] = v.z;
  return at + 3;
}

function scallop(out: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, wrist: THREE.Vector3, pull: number): THREE.Vector3 {
  return out.copy(a).add(b).multiplyScalar(0.5).lerp(wrist, pull);
}

/** Triângulos da membrana (33 vértices) direto no buffer, com a borda de trás recortada fundo entre os dedos. */
function writeMembrane(p: WingPose, out: Float32Array): void {
  let k = 0;
  k = put(out, k, p.shoulder); // borda da frente
  k = put(out, k, p.elbow);
  k = put(out, k, p.wrist);
  k = put(out, k, p.shoulder);
  k = put(out, k, p.rear);
  k = put(out, k, p.elbow);
  k = put(out, k, p.elbow);
  k = put(out, k, p.rear);
  k = put(out, k, p.wrist);
  const last = p.tips[p.tips.length - 1];
  scallop(_mid, last, p.rear, p.wrist, SCALLOP_REAR);
  k = put(out, k, p.wrist);
  k = put(out, k, p.rear);
  k = put(out, k, _mid);
  k = put(out, k, p.wrist);
  k = put(out, k, _mid);
  k = put(out, k, last);
  for (let i = 0; i + 1 < p.tips.length; i++) {
    scallop(_mid, p.tips[i], p.tips[i + 1], p.wrist, SCALLOP_FINGERS);
    k = put(out, k, p.wrist);
    k = put(out, k, p.tips[i + 1]);
    k = put(out, k, _mid);
    k = put(out, k, p.wrist);
    k = put(out, k, _mid);
    k = put(out, k, p.tips[i]);
  }
}

// tom por vértice, na ordem de `writeMembrane`: osso claro → borda escura,
// pra membrana ter desenho em ASCII
const MEMBRANE_TONES = [
  ...[1, 1, 1, 1, 0.55, 1, 1, 0.55, 1],
  ...[1, 0.55, 0.4, 1, 0.4, 0.75],
  ...FINGERS.slice(1).flatMap(() => [1, 0.75, 0.4, 1, 0.4, 0.75]),
];
const CLAW_DIR = new THREE.Vector3(0.3, 0.2, 1).normalize();

// ---- peças e fusão de geometria ------------------------------------------------------
type Part = { geo: THREE.BufferGeometry; m: THREE.Matrix4 };
const _o = new THREE.Object3D();
const BOX = new THREE.BoxGeometry(1, 1, 1);
const CONE5 = new THREE.ConeGeometry(1, 1, 5);
const CONE4 = new THREE.ConeGeometry(1, 1, 4);
const ICO0 = new THREE.IcosahedronGeometry(1, 0);

function part(geo: THREE.BufferGeometry, pos: readonly [number, number, number], rot: readonly [number, number, number], scl: readonly [number, number, number]): Part {
  _o.position.set(pos[0], pos[1], pos[2]);
  _o.rotation.set(rot[0], rot[1], rot[2]);
  _o.scale.set(scl[0], scl[1], scl[2]);
  _o.updateMatrix();
  return { geo, m: _o.matrix.clone() };
}
const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): Part => part(BOX, [x, y, z], [rx, ry, rz], [w, h, d]);
const cone5 = (r: number, len: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): Part => part(CONE5, [x, y, z], [rx, ry, rz], [r, len, r]);
const cone4 = (r: number, len: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): Part => part(CONE4, [x, y, z], [rx, ry, rz], [r, len, r]);

/** Funde as peças numa geometria só (posição, normal e uv): uma chamada de desenho no lugar de dezenas. */
function merged(parts: readonly Part[]): THREE.BufferGeometry {
  const list = parts.map(({ geo, m }) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(m);
    for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal" && k !== "uv") g.deleteAttribute(k);
    return g;
  });
  const out = mergeGeometries(list);
  if (!out) throw new Error("dragonModel: geometrias incompatíveis na fusão");
  for (const g of list) g.dispose();
  return out;
}

/** Matriz de uma barra de `a` a `b` (comprimento em z, espessura em x e y), igual a `setBar` de crossbow. */
function barInto(out: THREE.Matrix4, a: THREE.Vector3, b: THREE.Vector3, thick: number, d: THREE.Vector3, pos: THREE.Vector3, q: THREE.Quaternion, s: THREE.Vector3): THREE.Matrix4 {
  d.subVectors(b, a);
  const l = d.length();
  pos.copy(a).addScaledVector(d, 0.5);
  if (l > 1e-6) q.setFromUnitVectors(AXIS_Z, d.multiplyScalar(1 / l));
  else q.identity();
  s.set(thick, thick, l);
  return out.compose(pos, q, s);
}

type Slot = { ring: number; local: THREE.Matrix4 };
type Leg = { thigh: THREE.Group; knee: THREE.Group };

/**
 * O dragão desenhado: só lê o estado da simulação (espinha, rosto, boca, modo) e posa
 * o modelo. Nenhuma regra de jogo mora aqui.
 *
 * Desenho: o corpo (anéis) é feito de três `InstancedMesh` (tronco, placas do ventre, espinhos), a
 * cabeça e a mandíbula são geometrias fundidas por material, e só pernas e asas ficam em grupos.
 * Nada aqui aloca por quadro.
 */
export class DragonModel {
  readonly group = new THREE.Group();
  private skin = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, map: scaleTexture() });
  private bone = new THREE.MeshLambertMaterial({ color: 0xf4e4b8, flatShading: true });
  private belly = new THREE.MeshLambertMaterial({ color: 0xe8c890, flatShading: true });
  private membrane = new THREE.MeshLambertMaterial({
    color: 0x8a2a58,
    flatShading: true,
    side: THREE.DoubleSide,
    vertexColors: true,
  });
  /** O acento: olhos, brasa da garganta e do sopro. Saturado, sem névoa, fora do contorno: o filtro lê como acento. */
  private accent = new THREE.MeshBasicMaterial({ color: GLOW_COLOR, fog: false });
  private head = new THREE.Group();
  private jaw = new THREE.Group();
  private glow = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 1), this.accent);
  private eyes: THREE.Mesh[] = [];
  private ember = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), this.accent);
  private tongue = new THREE.Group();
  private wingRoot = new THREE.Group();
  private membraneGeo = new THREE.BufferGeometry();
  private membraneArr = new Float32Array(MEMBRANE_VERTS * 3);
  private wingBars: THREE.InstancedMesh;
  private wingClaws: THREE.InstancedMesh;
  private legs: Leg[] = [];
  private legRings: { ring: number; group: THREE.Group }[] = [];
  private bodyMesh: THREE.InstancedMesh;
  /** Malhas com marca de figura no passe de geometria, e se o aro delas está em acento agora. */
  private figure: THREE.Mesh[] = [];
  private armed = false;
  private lastMode: DragonMode | null = null;
  /** segundos que restam do estouro da segunda deixa */
  private snapLeft = 0;
  private plateMesh: THREE.InstancedMesh;
  private spikeMesh: THREE.InstancedMesh;
  private bodySlots: Slot[] = [];
  private plateSlots: Slot[] = [];
  private spikeSlots: Slot[] = [];
  private ringMats: THREE.Matrix4[] = Array.from({ length: RINGS }, () => new THREE.Matrix4());
  private flapPhase = 0;
  private landK = 0;
  // rascunhos: nenhum vetor, matriz ou pose nasce dentro de `update`
  private pose = newWingPose();
  private va = new THREE.Vector3();
  private vb = new THREE.Vector3();
  private vc = new THREE.Vector3();
  private vd = new THREE.Vector3();
  private qa = new THREE.Quaternion();
  private vs = new THREE.Vector3();
  private ma = new THREE.Matrix4();
  private cam = new THREE.Vector3();
  private hasCam = false;
  private barScratch = {
    a: new THREE.Vector3(),
    b: new THREE.Vector3(),
    d: new THREE.Vector3(),
    p: new THREE.Vector3(),
    s: new THREE.Vector3(),
    q: new THREE.Quaternion(),
    m: new THREE.Matrix4(),
  };

  constructor() {
    const { body, plate, spike } = this.buildBody();
    this.bodyMesh = body;
    this.plateMesh = plate;
    this.spikeMesh = spike;
    this.buildHead();
    const { bars, claws } = this.buildWings();
    this.wingBars = bars;
    this.wingClaws = claws;
    this.group.add(this.head, this.wingRoot);
    // no mundo aberto o dragão é figura: o filtro abre um aro de papel que o separa da serra e das nuvens
    // (a arena antiga, com o outro filtro, ignora isso). O aro só vira acento com o golpe armado: ver `update`
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.layers.mask !== 1) return;
      m.userData.geoMaterial = FIGURE_GEO_MATERIAL;
      this.figure.push(m);
    });
  }

  private mesh(geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }

  private instanced(geo: THREE.BufferGeometry, mat: THREE.Material, count: number, parent: THREE.Object3D): THREE.InstancedMesh {
    const m = new THREE.InstancedMesh(geo, mat, count);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false; // as matrizes mudam todo quadro e a esfera de contorno não acompanha
    parent.add(m);
    return m;
  }

  private buildBody(): { body: THREE.InstancedMesh; plate: THREE.InstancedMesh; spike: THREE.InstancedMesh } {
    const step = ((SPINE_N - 1 - RING_FROM) / (RINGS - 1)) * 1.5; // metros entre anéis
    const slot = (list: Slot[], ring: number, pos: readonly [number, number, number], rot: readonly [number, number, number], scl: readonly [number, number, number]): void => {
      list.push({ ring, local: part(BOX, pos, rot, scl).m });
    };
    for (let j = 0; j < RINGS; j++) {
      const r = bodyRadius(this.ringT(j));
      slot(this.bodySlots, j, [0, 0, 0], [0, 0, 0], [r, r * 0.92, Math.max(step * 1.5, r * 0.55)]);
      // ventre: placas claras, uma por anel
      slot(this.plateSlots, j, [0, -r * 0.72, 0], [0, 0, 0], [r * 1.15, r * 0.4, step * 0.82]);
      // crista dorsal: espinho alto e baixo alternados, maiores no dorso
      const tall = j % 2 === 0;
      slot(this.spikeSlots, j, [0, r * 0.8, 0], [-0.35, 0, 0], [r * 0.42, r * (tall ? 1 : 0.45) + 0.1, r * 0.5]); // inclinado pra trás
      // espinhos laterais a cada três anéis
      if (j % 3 === 1) {
        for (const sx of [-1, 1]) slot(this.spikeSlots, j, [sx * r * 0.85, r * 0.15, 0], [0, 0, -sx * 1.25], [r * 0.25, r * 0.6, r * 0.3]);
      }
      if (j === FRONT_LEGS || j === HIND_LEGS) this.buildLegs(j, r, j === HIND_LEGS ? 1.15 : 1);
    }
    // cauda: lança fina com dois ganchos pequenos (a cauda afina até uma ponta, não termina em espada larga)
    const tail = RINGS - 1;
    slot(this.spikeSlots, tail, [0, 0, -1.3], [-Math.PI / 2, 0, 0], [0.7, 2.8, 0.22]);
    for (const sx of [-1, 1]) slot(this.spikeSlots, tail, [sx * 0.16, 0, -0.3], [0, 0, -sx * 1.9], [0.25, 1.0, 0.25]);

    // espinho: cone de 4 lados com a base na origem (cresce pra +y)
    const spikeGeo = new THREE.ConeGeometry(0.5, 1, 4).translate(0, 0.5, 0);
    // o corpo é um icosaedro; as placas são caixas (cada lista de `slot` carrega a escala; a geometria é a do tipo)
    const body = this.instanced(new THREE.IcosahedronGeometry(1, 1), this.skin, this.bodySlots.length, this.group);
    const plate = this.instanced(BOX, this.belly, this.plateSlots.length, this.group);
    const spike = this.instanced(spikeGeo, this.bone, this.spikeSlots.length, this.group);
    return { body, plate, spike };
  }

  private buildLegs(ring: number, r: number, size: number): void {
    const thighGeo = merged([part(ICO0, [0, 0, 0], [0, 0, 0], [0.54, 0.66, 0.72]), box(0.5, 1.6, 0.65, 0, -0.8, 0)]); // quadril + coxa
    const kneeSkin = merged([box(0.34, 1.5, 0.4, 0, -0.75, 0)]);
    const kneeBone = merged([cone4(0.16, 0.5, 0, 0.1, -0.25, -2.2)]); // esporão
    const footSkin = merged([box(0.5, 0.22, 0.6, 0, 0, 0.15)]);
    const footBone = merged([-0.2, 0, 0.2].map((cx) => cone4(0.09, 0.6, cx, -0.1, 0.6, 1.9, 0, -cx * 1.2))); // garras
    for (const sx of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(sx * r * 0.78, -r * 0.3, 0);
      hip.rotation.z = sx * 0.3;
      hip.scale.setScalar(size);
      const thigh = new THREE.Group();
      this.mesh(thighGeo, this.skin, thigh);
      const knee = new THREE.Group();
      knee.position.y = -1.6;
      this.mesh(kneeSkin, this.skin, knee);
      this.mesh(kneeBone, this.bone, knee);
      const foot = new THREE.Group();
      foot.position.y = -1.5;
      this.mesh(footSkin, this.skin, foot);
      this.mesh(footBone, this.bone, foot);
      knee.add(foot);
      thigh.add(knee);
      hip.add(thigh);
      let holder = this.legRings.find((l) => l.ring === ring)?.group;
      if (!holder) {
        holder = new THREE.Group();
        this.legRings.push({ ring, group: holder });
        this.group.add(holder);
      }
      holder.add(hip);
      this.legs.push({ thigh, knee });
    }
  }

  private buildHead(): void {
    const h = this.head;
    h.scale.setScalar(HEAD_S);
    const skin: Part[] = [];
    const bone: Part[] = [];
    const dark: Part[] = [];
    const frills: THREE.BufferGeometry[] = [];

    // crânio, focinho em dois degraus (afunila), ponta do nariz
    skin.push(box(1.9, 1.3, 1.9, 0, 0, 0), box(1.45, 0.95, 1.5, 0, -0.05, 1.6), box(1.05, 0.72, 1.3, 0, -0.12, 2.9));
    bone.push(cone5(0.22, 0.8, 0, 0.42, 3.25, 0.5)); // chifre do nariz
    for (const sx of [-1, 1]) {
      dark.push(box(0.16, 0.12, 0.2, sx * 0.3, 0.2, 3.5)); // narinas
      // sobrancelha óssea e placa da bochecha
      bone.push(box(0.95, 0.26, 1.3, sx * 0.62, 0.72, 0.55, 0, sx * 0.12, -sx * 0.28));
      skin.push(box(0.3, 0.95, 1.4, sx * 1.0, -0.2, 0.1));
      // chifre principal em duas peças (curva pra cima) e chifre menor de lado
      bone.push(cone5(0.32, 2.0, sx * 0.72, 1.0, -0.9, -1.15, 0, -sx * 0.2));
      bone.push(cone5(0.22, 1.9, sx * 0.84, 2.1, -2.15, -0.45, 0, -sx * 0.15));
      bone.push(cone5(0.2, 1.3, sx * 1.15, 0.35, -0.95, -1.4, 0, -sx * 0.7));
      // crista lateral: leque de membrana com três raios
      const root = new THREE.Vector3(sx * 1.05, 0.1, -0.5);
      const rays = [new THREE.Vector3(sx * 2.7, 1.0, -1.7), new THREE.Vector3(sx * 2.9, 0.0, -2.1), new THREE.Vector3(sx * 2.2, -1.0, -1.7)];
      const frill = new THREE.BufferGeometry().setFromPoints([root, rays[0], rays[1], root, rays[1], rays[2]]);
      frill.setAttribute("color", new THREE.Float32BufferAttribute([1, 1, 1, 0.5, 0.5, 0.5, 0.7, 0.7, 0.7, 1, 1, 1, 0.7, 0.7, 0.7, 0.5, 0.5, 0.5], 3));
      frill.computeVertexNormals();
      frills.push(frill);
      for (const ray of rays) {
        const m = barInto(new THREE.Matrix4(), root, ray, 0.1, new THREE.Vector3(), new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3());
        bone.push({ geo: BOX, m });
      }
    }
    // crista de espinhos no topo, da testa pra nuca
    for (let k = 0; k < 6; k++) bone.push(cone5(0.15, 0.6 + k * 0.16, 0, 0.75 + k * 0.03, 0.6 - k * 0.32, -0.5 - k * 0.08));
    // presas de cima: duas grandes na frente, fileira atrás
    for (const sx of [-1, 1]) {
      for (let k = 0; k < 7; k++) {
        const big = k >= 5;
        bone.push(cone5(big ? 0.11 : 0.075, big ? 0.7 : 0.38, sx * (big ? 0.42 : 0.6 - k * 0.02), big ? -0.72 : -0.6, 1.1 + k * 0.36, Math.PI));
      }
    }
    this.mesh(merged(skin), this.skin, h);
    this.mesh(merged(bone), this.bone, h);
    this.mesh(merged(dark), new THREE.MeshBasicMaterial({ color: 0x050505 }), h);
    const frillGeo = mergeGeometries(frills);
    if (!frillGeo) throw new Error("dragonModel: crista lateral incompatível");
    this.mesh(frillGeo, this.membrane, h);

    // olhos em brasa: no acento, fora do contorno, e crescem com a distância (ver `update`)
    const eyeGeo = new THREE.IcosahedronGeometry(1, 1);
    for (const sx of [-1, 1]) {
      const eye = this.mesh(eyeGeo, this.accent, h, sx * 0.86, 0.38, 0.8);
      eye.layers.set(NO_OUTLINE_LAYER);
      this.eyes.push(eye);
    }
    // a câmera que desenha é a que mede a distância (quem chama não precisa passar nada)
    this.eyes[0].onBeforeRender = (_r, _s, camera) => {
      this.cam.setFromMatrixPosition(camera.matrixWorld);
      this.hasCam = true;
    };
    // lume na garganta, sempre aceso; a brasa do sopro fica na boca
    this.ember.position.set(0, -0.95, -0.35);
    this.ember.layers.set(NO_OUTLINE_LAYER);
    h.add(this.ember);

    // mandíbula: articula atrás; dentes, barbela de espinhos e língua bifurcada
    this.jaw.position.set(0, -0.55, 0.0);
    const jawSkin: Part[] = [box(1.3, 0.34, 1.6, 0, 0, 0.9), box(0.95, 0.28, 1.5, 0, 0, 2.35)];
    const jawBone: Part[] = [];
    for (const sx of [-1, 1]) {
      for (let k = 0; k < 6; k++) jawBone.push(cone5(0.07, 0.34, sx * (0.52 - k * 0.02), 0.3, 0.7 + k * 0.4));
      jawSkin.push(box(0.22, 0.5, 0.9, sx * 0.72, 0.1, 0.2)); // músculo do queixo
    }
    for (let k = 0; k < 4; k++) jawBone.push(cone5(0.11, 0.7 - k * 0.1, 0, -0.4, 0.5 + k * 0.5, Math.PI - 0.5));
    this.mesh(merged(jawSkin), this.skin, this.jaw);
    this.mesh(merged(jawBone), this.bone, this.jaw);
    const tongueParts: Part[] = [box(0.34, 0.07, 2.2, 0, 0, 1.1)];
    for (const sx of [-1, 1]) tongueParts.push(box(0.14, 0.06, 0.6, sx * 0.14, 0, 2.4, 0, sx * 0.35, 0));
    this.mesh(merged(tongueParts), new THREE.MeshLambertMaterial({ color: 0xff5a80, flatShading: true }), this.tongue);
    this.tongue.position.set(0, 0.2, 0.3);
    this.jaw.add(this.tongue);
    // brasa na garganta, acesa no sopro
    this.glow.position.set(0, -0.3, 1.9);
    this.glow.layers.set(NO_OUTLINE_LAYER);
    h.add(this.glow);
    h.add(this.jaw);
  }

  private buildWings(): { bars: THREE.InstancedMesh; claws: THREE.InstancedMesh } {
    wingPoseInto(this.pose, 0, 0);
    writeMembrane(this.pose, this.membraneArr);
    this.membraneGeo.setAttribute("position", new THREE.BufferAttribute(this.membraneArr, 3));
    this.membraneGeo.setAttribute("color", new THREE.Float32BufferAttribute(MEMBRANE_TONES.flatMap((t) => [t, t, t]), 3));
    this.membraneGeo.computeVertexNormals();
    for (const side of [1, -1]) {
      const wing = new THREE.Group();
      wing.scale.x = side; // a esquerda é a direita espelhada
      const sheet = new THREE.Mesh(this.membraneGeo, this.membrane);
      sheet.frustumCulled = false; // a geometria muda todo quadro
      wing.add(sheet);
      this.wingRoot.add(wing);
    }
    // ossos e garras: instanciados no espaço do ombro, com os pontos da esquerda espelhados à mão
    // (uma matriz espelhada viraria as faces do avesso)
    const bars = this.instanced(BOX, this.bone, 2 * (2 + FINGERS.length), this.wingRoot);
    const clawGeo = new THREE.ConeGeometry(0.2, 1.1, 4).rotateX(Math.PI / 2);
    const claws = this.instanced(clawGeo, this.bone, 2, this.wingRoot);
    // massa dos ombros, onde a asa prende
    this.mesh(
      merged([-1, 1].map((sx) => part(ICO0, [sx * 0.7, 0.4, 0.3], [0, 0, 0], [0.75, 0.675, 1.05]))),
      this.skin,
      this.wingRoot,
    );
    return { bars, claws };
  }

  private ringT(j: number): number {
    return RING_FROM + (j / (RINGS - 1)) * (SPINE_N - 1 - RING_FROM);
  }

  /**
   * `cam`: posição da câmera, se quem chama a tiver (opcional). Sem ela o modelo usa a última câmera
   * que o desenhou. Serve pra os olhos e a brasa da garganta crescerem com a distância.
   */
  update(d: Dragon, clock: number, dt: number, cam?: THREE.Vector3): void {
    const dead = d.mode === "dead";
    // o acento é do golpe armado: o aviso (paira de boca aberta, empina) e o golpe em si
    const armed = ARMED.has(d.mode);
    if (armed !== this.armed) {
      this.armed = armed;
      const geo = armed ? HOSTILE_GEO_MATERIAL : FIGURE_GEO_MATERIAL;
      for (const m of this.figure) m.userData.geoMaterial = geo;
    }
    const kind = kindFor(d.level);
    this.skin.color.set(dead ? 0x5a5a5a : d.enraged ? kind.fury : kind.color);
    this.skin.emissive.setScalar(Math.min(0.4, d.flash * 4));
    this.membrane.color.set(dead ? 0x3a3a3a : kind.wing);
    this.accent.color.set(dead ? 0x222222 : GLOW_COLOR);
    if (cam) {
      this.cam.copy(cam);
      this.hasCam = true;
    }

    // cabeça
    const h = d.spine[0];
    this.head.position.set(h.x, h.y, h.z);
    this.head.lookAt(h.x + d.face.x, h.y + d.face.y, h.z + d.face.z);
    const open = dead ? 0.45 : d.mouth;
    this.jaw.rotation.x = open * 0.75;
    this.tongue.rotation.x = -open * 0.35;
    this.tongue.rotation.y = dead ? 0.5 : Math.sin(clock * 9) * 0.15 * open;
    this.glow.visible = d.mode === "breath" || d.mode === "breathTell";
    this.glow.scale.setScalar(d.mouth * (0.8 + 0.4 * Math.sin(clock * 40)));

    // acento: olhos e garganta, sempre visíveis; crescem com a distância pra cobrir ~1 célula
    const dist = this.hasCam ? this.va.set(h.x, h.y, h.z).applyMatrix4(this.group.matrixWorld).distanceTo(this.cam) : DEFAULT_DIST;
    const rage = d.enraged ? 1.25 : 1;
    // segunda deixa: soltou o sopro ou o rasante neste quadro (ver SNAP_FLASH)
    if ((this.lastMode === "breathTell" && d.mode === "breath") || (this.lastMode === "swoopTell" && d.mode === "swoop")) this.snapLeft = SNAP_FLASH.seconds;
    else this.snapLeft = Math.max(0, this.snapLeft - dt);
    this.lastMode = d.mode;
    const snap = dead ? 1 : snapGain(this.snapLeft);
    const eyeS = (accentRadius(dist, EYE_BASE, EYE_K, EYE_MAX) * rage * snap) / HEAD_S;
    for (let i = 0; i < this.eyes.length; i++) this.eyes[i].scale.setScalar(eyeS);
    const throb = isHolding(d) ? 1 + SNAP_FLASH.holdAmp * Math.sin(clock * SNAP_FLASH.hold) : 1 + 0.12 * Math.sin(clock * 2.2);
    const emberS = (accentRadius(dist, EMBER_BASE, EMBER_K, EMBER_MAX) * throb * snap) / HEAD_S;
    this.ember.scale.set(emberS, emberS * 0.85, emberS);
    this.ember.visible = !dead;

    // corpo: anéis sobre a curva, cada um olhando pro anterior
    spineInto(this.vb, d.spine, this.ringT(0) - 0.3);
    for (let j = 0; j < RINGS; j++) {
      spineInto(this.vc, d.spine, this.ringT(j));
      this.ringMats[j].lookAt(this.vb, this.vc, AXIS_Y).setPosition(this.vc);
      this.vb.copy(this.vc);
    }
    this.poseSlots(this.bodyMesh, this.bodySlots);
    this.poseSlots(this.plateMesh, this.plateSlots);
    this.poseSlots(this.spikeMesh, this.spikeSlots);
    for (let i = 0; i < this.legRings.length; i++) {
      const { ring, group } = this.legRings[i];
      group.position.setFromMatrixPosition(this.ringMats[ring]);
      group.quaternion.setFromRotationMatrix(this.ringMats[ring]);
    }

    // pernas: recolhidas no voo, estendidas no pouso
    const landing = d.mode === "slamLanded" || d.mode === "slamDive" || dead;
    this.landK += ((landing ? 1 : 0) - this.landK) * (1 - Math.exp(-6 * dt));
    const paddle = Math.sin(clock * 3) * 0.08 * (1 - this.landK);
    for (let i = 0; i < this.legs.length; i++) {
      const leg = this.legs[i];
      leg.thigh.rotation.x = 1.1 + (0.35 - 1.1) * this.landK + paddle;
      leg.knee.rotation.x = -2.0 + (-0.9 + 2.0) * this.landK;
    }

    // asas
    spineInto(this.va, d.spine, WING_T);
    spineInto(this.vb, d.spine, WING_T - 1);
    this.wingRoot.position.copy(this.va);
    this.wingRoot.lookAt(this.vb.x, this.vb.y, this.vb.z);
    const diving = d.mode === "swoop" || d.mode === "slamDive";
    const landed = d.mode === "slamLanded";
    this.flapPhase += dt * (diving ? 0 : landed ? 2.5 : d.mode === "circle" ? 6 : 8);
    const beat = Math.sin(this.flapPhase);
    const rising = Math.max(0, Math.cos(this.flapPhase)); // subindo, a asa recolhe um pouco
    const flap = dead ? -0.25 : diving ? 0.3 : landed ? 0.85 + beat * 0.12 : beat * 0.6 + 0.12;
    const fold = dead ? 0.9 : diving ? 0.62 : landed ? 0.55 : 0.08 + rising * 0.3;
    this.poseWings(wingPoseInto(this.pose, flap, fold));
  }

  /** Cada instância = matriz do anel × matriz local da peça. */
  private poseSlots(mesh: THREE.InstancedMesh, slots: readonly Slot[]): void {
    for (let i = 0; i < slots.length; i++) {
      this.ma.multiplyMatrices(this.ringMats[slots[i].ring], slots[i].local);
      mesh.setMatrixAt(i, this.ma);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  private poseWings(p: WingPose): void {
    writeMembrane(p, this.membraneArr);
    const pos = this.membraneGeo.getAttribute("position") as THREE.BufferAttribute;
    pos.needsUpdate = true;
    this.membraneGeo.computeVertexNormals();
    const { va, vb, vc, vd, qa, vs, ma } = this;
    const fingers = p.tips.length;
    for (let s = 0; s < 2; s++) {
      const sx = s === 0 ? 1 : -1; // a esquerda é a direita espelhada em x
      const base = s * (2 + fingers);
      this.bar(base, p.shoulder, p.elbow, 0.46, sx);
      this.bar(base + 1, p.elbow, p.wrist, 0.38, sx);
      for (let i = 0; i < fingers; i++) {
        // a vareta passa um pouco da ponta da membrana
        vd.subVectors(p.tips[i], p.wrist).normalize();
        vc.copy(p.tips[i]).addScaledVector(vd, FINGER_OVER);
        this.bar(base + 2 + i, p.wrist, vc, 0.34, sx);
      }
      va.copy(p.wrist).addScaledVector(CLAW_DIR, 0.4);
      va.x *= sx;
      vb.copy(CLAW_DIR);
      vb.x *= sx;
      qa.setFromUnitVectors(AXIS_Z, vb);
      vs.set(1, 1, 1);
      ma.compose(va, qa, vs);
      this.wingClaws.setMatrixAt(s, ma);
    }
    this.wingBars.instanceMatrix.needsUpdate = true;
    this.wingClaws.instanceMatrix.needsUpdate = true;
  }

  /** Barra `i` do `wingBars` de `a` a `b` (espelhada em x quando `sx` é −1). */
  private bar(i: number, a: THREE.Vector3, b: THREE.Vector3, thick: number, sx: number): void {
    const k = this.barScratch;
    k.a.copy(a);
    k.b.copy(b);
    k.a.x *= sx;
    k.b.x *= sx;
    barInto(k.m, k.a, k.b, thick, k.d, k.p, k.q, k.s);
    this.wingBars.setMatrixAt(i, k.m);
  }
}
