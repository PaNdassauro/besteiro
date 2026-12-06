import * as THREE from "three";
import { WOLF_DRAW, wolfDrawScale } from "../lib/rpg/actors";
import { accentRadius } from "./dragonModel";
import { FIGURE_GEO_MATERIAL, NO_OUTLINE_LAYER } from "./obra";
import { farGlowMaterial } from "./world/siteMeshes";

/**
 * Gente e bichos do mundo aberto. Cada figura é uma hierarquia pequena de juntas (grupos) com uma malha por peça
 * rígida; a geometria é sombreada chapada (uma normal por face, cinza por vértice), montada uma vez por aparência
 * e compartilhada entre as instâncias. `pose` só mexe em transformações. A frente é -z; gire o grupo em y.
 */

export type ActorLook =
  // gente
  | "ancia"
  | "ferreiro"
  | "taverneira"
  | "cacador"
  | "pescadora"
  | "vigia"
  | "mineiro"
  | "aldea"
  | "aldeao"
  | "guarda"
  // inimigos
  | "lobo"
  | "bandido"
  | "arqueiro"
  | "chefe"
  | "morto"
  | "guardiao";

export const ACTOR_LOOKS: readonly ActorLook[] = [
  "ancia",
  "ferreiro",
  "taverneira",
  "cacador",
  "pescadora",
  "vigia",
  "mineiro",
  "aldea",
  "aldeao",
  "guarda",
  "lobo",
  "bandido",
  "arqueiro",
  "chefe",
  "morto",
  "guardiao",
];

export type Pose = {
  /** Metros andados: fase do ciclo de passo. */
  stride: number;
  /** 0 parado … 1 andando/correndo. */
  moving: number;
  /** 0 repouso … 1 o instante do golpe. */
  attack: number;
  /** 0..1 tranco de dor. */
  hurt: number;
  /** 0 vivo … 1 caído no chão. */
  dead: number;
  /** 0..1 enquanto fala. */
  talk: number;
  /** Segundos, pra respiração e balanço. */
  time: number;
  /** Metros até a câmera (0 = não se sabe: tamanho real). Os olhos em acento crescem com ela. */
  dist: number;
  /** Rad: pra onde o bicho olha, em relação ao corpo, quando encara alguém (o lobo vira só a cabeça). */
  look: number;
  /** Rad: giro extra do corpo todo em y (o lobo que espreita mostra o flanco). */
  flank: number;
  /** Rad: giro dos olhos em acento do lobo em relação à cabeça. De longe eles encaram a câmera (o lobo de costas a 30 m é uma moita; o par de brasas é o que diz "bicho"); de perto é 0 e a cabeça os esconde. */
  eyeTurn: number;
  /** Escala lateral extra do CORPO (1 = nenhuma): só o lobo usa, de longe (ver `WOLF_WIDE`). A cabeça não alarga. */
  wide: number;
  /** 1 enquanto arma ou solta um golpe (preparo, bote, mira): acende o aviso em acento (ver `TELL`). */
  armed: number;
};

export const REST: Pose = { stride: 0, moving: 0, attack: 0, hurt: 0, dead: 0, talk: 0, time: 0, dist: 0, look: 0, flank: 0, eyeTurn: 0, wide: 1, armed: 0 };

/** Cor das partes que brilham (olhos dos mortos, brasa). */
export const ACTOR_GLOW = 0xff6a18;

// ---- números e tons -----------------------------------------------------------

const TAU = Math.PI * 2;
const SKIN = 0.75;
const PALE = 0.8;
const WOOL = 0.3;
const LEATHER = 0.4;
const IRON = 0.15;
const FUR = 0.5;
const FUR_D = 0.25;
const BONE = 0.9;

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const ss = (x: number): number => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

type V = readonly [number, number, number];

// ---- sopa de triângulos --------------------------------------------------------

type BoxOpts = { tx?: number; tz?: number; r?: V; sx?: number; sz?: number };
type BarOpts = { end?: number; n?: number; ref?: V; /** false: só os lados, sem tampas (um tubo aberto). */ caps?: boolean };

/** Acumula triângulos (posição, normal da face, cinza) já na escala da aparência. */
class Soup {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly col: number[] = [];
  private readonly scv: THREE.Vector3;

  constructor(sc: V) {
    this.scv = new THREE.Vector3(sc[0], sc[1], sc[2]);
  }

  get triangles(): number {
    return this.pos.length / 9;
  }

  private emit(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, shade: number, inside: THREE.Vector3): void {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    if (n.lengthSq() < 1e-14) return; // degenerado (ponta de pirâmide)
    const f = new THREE.Vector3().add(a).add(b).add(c).divideScalar(3).sub(inside);
    let q = b;
    let r = c;
    if (n.dot(f) < 0) {
      q = c;
      r = b;
      n.negate();
    }
    n.normalize();
    const g = clamp01(shade);
    for (const p of [a, q, r]) {
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(n.x, n.y, n.z);
      this.col.push(g, g, g);
    }
  }

  /** Prisma/tronco de n lados, de y0 a y1 no espaço local de `m`. n = 4 vira caixa de w × d. */
  prism(
    m: THREE.Matrix4,
    n: number,
    wB: number,
    dB: number,
    wT: number,
    dT: number,
    y0: number,
    y1: number,
    shade: number,
    shift: readonly [number, number] = [0, 0],
    caps = true,
  ): void {
    const k = n === 4 ? Math.SQRT2 : 1;
    const ring = (w: number, d: number, y: number, ox: number, oz: number): THREE.Vector3[] =>
      Array.from({ length: n }, (_, i) => {
        const a = ((i + 0.5) / n) * TAU;
        return new THREE.Vector3(Math.cos(a) * (w / 2) * k + ox, y, Math.sin(a) * (d / 2) * k + oz)
          .applyMatrix4(m)
          .multiply(this.scv);
      });
    const bo = ring(wB, dB, y0, 0, 0);
    const to = ring(wT, dT, y1, shift[0], shift[1]);
    const inside = new THREE.Vector3();
    for (const p of [...bo, ...to]) inside.add(p);
    inside.divideScalar(2 * n);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.emit(bo[i], bo[j], to[j], shade, inside);
      this.emit(bo[i], to[j], to[i], shade, inside);
    }
    if (!caps) return;
    for (let i = 1; i < n - 1; i++) {
      this.emit(bo[0], bo[i], bo[i + 1], shade, inside);
      this.emit(to[0], to[i], to[i + 1], shade, inside);
    }
  }

  /** Caixa centrada em c. `tx`/`tz` afunilam o topo (relativo à base). */
  box(c: V, s: V, shade: number, o: BoxOpts = {}): void {
    const m = composeAt(c, o.r);
    this.prism(m, 4, s[0], s[2], s[0] * (o.tx ?? 1), s[2] * (o.tz ?? 1), -s[1] / 2, s[1] / 2, shade, [o.sx ?? 0, o.sz ?? 0]);
  }

  /** Tronco de n lados centrado em c, eixo y. */
  /** Cone aberto (sem tampa) da ponta `apex` à base de raio `r` em `base`: de face única, por trás da base não existe. */
  cone(apex: V, base: V, r: number, shade: number, n = 8): void {
    const ax = new THREE.Vector3(base[0] - apex[0], base[1] - apex[1], base[2] - apex[2]).normalize();
    const u = new THREE.Vector3().crossVectors(ax, Math.abs(ax.y) > 0.7 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
    const w = new THREE.Vector3().crossVectors(ax, u);
    const tip = new THREE.Vector3(...apex).multiply(this.scv);
    const inside = new THREE.Vector3(...base).multiply(this.scv);
    const ring = Array.from({ length: n }, (_, i) => {
      const a = (i / n) * TAU;
      return new THREE.Vector3(...base).addScaledVector(u, Math.cos(a) * r).addScaledVector(w, Math.sin(a) * r).multiply(this.scv);
    });
    for (let i = 0; i < n; i++) this.emit(tip, ring[i], ring[(i + 1) % n], shade, inside);
  }

  cyl(c: V, wB: number, dB: number, wT: number, dT: number, h: number, shade: number, n = 8, r?: V): void {
    this.prism(composeAt(c, r), n, wB, dB, wT, dT, -h / 2, h / 2, shade);
  }

  /** Barra de a até b, base em a (w × d), ponta em b (escalada por `end`; 0 = pirâmide). */
  bar(a: V, b: V, w: number, d: number, shade: number, o: BarOpts = {}): void {
    const y = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = y.length();
    if (len < 1e-6) return;
    y.normalize();
    const ref = o.ref ? new THREE.Vector3(...o.ref) : Math.abs(y.y) > 0.7 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    const x = new THREE.Vector3().crossVectors(y, ref);
    if (x.lengthSq() < 1e-8) x.set(1, 0, 0);
    x.normalize();
    const z = new THREE.Vector3().crossVectors(x, y);
    const m = new THREE.Matrix4().makeBasis(x, y, z).setPosition(a[0], a[1], a[2]);
    const end = o.end ?? 1;
    this.prism(m, o.n ?? 4, w, d, w * end, d * end, 0, len, shade, [0, 0], o.caps ?? true);
  }

  /** Disco (escudo, tampa) com o eixo em z, espessura t. */
  disc(c: V, r: number, t: number, shade: number, n = 8): void {
    this.prism(composeAt(c, [Math.PI / 2, 0, 0]), n, r * 2, r * 2, r * 2, r * 2, -t / 2, t / 2, shade);
  }

  /** Polígono convexo no plano xy, extrudado ±t/2 em z (lâmina, fatia de escudo). */
  poly(c: V, pts: readonly (readonly [number, number])[], t: number, shade: number, r?: V): void {
    const m = composeAt(c, r);
    const mk = (z: number): THREE.Vector3[] =>
      pts.map(([x, y]) => new THREE.Vector3(x, y, z).applyMatrix4(m).multiply(this.scv));
    const f = mk(t / 2);
    const bk = mk(-t / 2);
    const inside = new THREE.Vector3();
    for (const p of [...f, ...bk]) inside.add(p);
    inside.divideScalar(f.length * 2);
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.emit(f[i], f[j], bk[j], shade, inside);
      this.emit(f[i], bk[j], bk[i], shade, inside);
    }
    for (let i = 1; i < n - 1; i++) {
      this.emit(f[0], f[i], f[i + 1], shade, inside);
      this.emit(bk[0], bk[i], bk[i + 1], shade, inside);
    }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

function composeAt(c: V, r?: V): THREE.Matrix4 {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(r?.[0] ?? 0, r?.[1] ?? 0, r?.[2] ?? 0, "XYZ"));
  return new THREE.Matrix4().compose(new THREE.Vector3(c[0], c[1], c[2]), q, new THREE.Vector3(1, 1, 1));
}

// ---- materiais e cache ---------------------------------------------------------

const SOLID = new THREE.MeshLambertMaterial({ vertexColors: true });
const GLOW = new THREE.MeshBasicMaterial({ color: ACTOR_GLOW, fog: false });
// olho de bicho: brasa com alcance (de dia some além de onde o corpo ainda se lê; ver GLOW_FAR.eye)
const EYE_GLOW = farGlowMaterial("eye");

const geoCache = new Map<string, THREE.BufferGeometry>();

/**
 * Aviso do golpe armado (preparo, bote, mira). Em gente é a ARMA INTEIRA em brasa: uma barra comprida e fina colada ao
 * eixo da arma (do cabo à ponta), de ~1 célula de espessura (`k`, em metros por metro de distância, entre `min` e `max`
 * de meia-largura). Fogo é mancha baixa e parada, de no máximo 2 × 2 células; o aviso é um TRAÇO de 4 células ou mais, que
 * o filtro não pinta em bloco (`ACCENT_RUN`): lê-se pela forma, sem olhar o corpo (rodada 17; na 16 era um losango
 * do tamanho de um braseiro na ponta da arma). No lobo o aviso são os olhos, que crescem `eye`.
 * `long` estica a barra além da arma (1 = o comprimento dela) e `back` puxa a ponta pra dentro da peça (`farTip`).
 */
export const TELL = { min: 0.055, k: 0.0095, max: 0.4, eye: 0.5, back: 0.94, long: 1.35 } as const;

/** O vértice mais longe da origem da junta (a ponta da arma na mão), puxado um pouco pra dentro da peça. */
export function farTip(g: THREE.BufferGeometry | null): V {
  if (!g) return [0, 0, 0];
  const p = g.getAttribute("position");
  let best = -1;
  let out: V = [0, 0, 0];
  for (let i = 0; i < p.count; i++) {
    const d = p.getX(i) ** 2 + p.getY(i) ** 2 + p.getZ(i) ** 2;
    if (d > best) {
      best = d;
      out = [p.getX(i) * TELL.back, p.getY(i) * TELL.back, p.getZ(i) * TELL.back];
    }
  }
  return out;
}

/** O eixo comprido de uma peça: do vértice mais longe da origem (a ponta) ao vértice mais longe dele (o cabo). */
export function weaponAxis(g: THREE.BufferGeometry | null): { mid: V; dir: V; len: number } {
  // sem arma (punho): um toco curto pra baixo da mão
  if (!g) return { mid: [0, -0.15, 0], dir: [0, 1, 0], len: 0.3 };
  const p = g.getAttribute("position");
  const at = (i: number): THREE.Vector3 => new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i));
  let tip = at(0);
  for (let i = 1; i < p.count; i++) {
    const v = at(i);
    if (v.lengthSq() > tip.lengthSq()) tip = v;
  }
  let butt = tip;
  for (let i = 0; i < p.count; i++) {
    const v = at(i);
    if (v.distanceToSquared(tip) > butt.distanceToSquared(tip)) butt = v;
  }
  const d = tip.clone().sub(butt);
  const len = d.length();
  if (len < 1e-6) return { mid: [tip.x, tip.y, tip.z], dir: [0, 1, 0], len: 0.1 };
  d.divideScalar(len);
  const mid = tip.clone().add(butt).multiplyScalar(0.5);
  return { mid: [mid.x, mid.y, mid.z], dir: [d.x, d.y, d.z], len };
}

function cachedGeo(key: string, scale: V, build: (s: Soup) => void): THREE.BufferGeometry {
  let g = geoCache.get(key);
  if (!g) {
    const s = new Soup(scale);
    build(s);
    g = s.geometry();
    geoCache.set(key, g);
  }
  return g;
}

/** Solta as geometrias compartilhadas (recarga a quente, fim de jogo). Modelos vivos precisam ser refeitos. */
export function disposeActorModelCache(): void {
  for (const g of geoCache.values()) g.dispose();
  geoCache.clear();
  blueprints.clear();
}

// ---- esqueleto comum das pessoas ------------------------------------------------

type Side = 1 | -1; // 1 = direita (+x), -1 = esquerda
type Body = {
  shirt: number;
  arm: number;
  fore: number;
  hand: number;
  pants: number;
  boot: number;
  belt: number;
  skin: number;
  w: number; // largura dos ombros
  waist: number;
  thick: number; // espessura dos membros
};
type Part = (s: Soup, b: Body, side: Side) => void;
type PartName =
  | "pelvis"
  | "torso"
  | "head"
  | "armU"
  | "armL"
  | "legU"
  | "legL"
  | "itemR"
  | "itemL"
  | "glowHead"
  | "glowTorso"
  | "glowHips";

type ArmPose = { x: number; z: number; e: number }; // ombro pra frente, ombro pra fora, cotovelo dobrado
const arm = (x: number, z: number, e: number): ArmPose => ({ x, z, e });

type Rig = {
  stride: number; // metros por ciclo
  lean: number; // inclinação do tronco pra frente em repouso (rad)
  leanMove: number; // inclinação extra andando
  amp: number; // balanço das pernas (rad)
  armSwing: number;
  restR: ArmPose;
  restL: ArmPose;
  swingR: number; // 0..1: quanto o braço acompanha o passo
  swingL: number;
  handR?: readonly [number, number]; // inclinação absoluta da mão (repouso, ataque): mantém a arma firme
  handL?: readonly [number, number];
  attack: "one" | "two" | "bow";
  gesture: Side; // braço que gesticula ao falar
  heavy: number; // 0..1 balanço lento e pesado
  headUp?: number; // compensação da cabeça quando o tronco se inclina
};

const RIG: Rig = {
  stride: 1.5,
  lean: 0.03,
  leanMove: 0.05,
  amp: 0.62,
  armSwing: 0.6,
  restR: arm(0.1, 0.08, 0.2),
  restL: arm(0.1, 0.08, 0.2),
  swingR: 0.9,
  swingL: 0.9,
  attack: "one",
  gesture: -1,
  heavy: 0,
};

type HumanSpec = {
  height: number;
  scale: V;
  body: Body;
  rig: Rig;
  override?: Partial<Record<PartName, Part>>;
  extra?: Partial<Record<PartName, Part>>;
};

const B = (o: Partial<Body>): Body => ({
  shirt: 0.6,
  arm: 0.6,
  fore: 0.6,
  hand: SKIN,
  pants: 0.3,
  boot: 0.2,
  belt: 0.2,
  skin: SKIN,
  w: 0.5,
  waist: 0.38,
  thick: 1,
  ...o,
});

// Medidas nominais (m), antes da escala da aparência.
const HIP_Y = 0.9;
const HIP_X = 0.115;
const HIP_DY = -0.02;
const THIGH = 0.44;
const TORSO_Y = 0.52; // altura dos ombros na junta do tronco
const NECK_Y = 0.58;
const UPPER = 0.29;
const FORE = 0.29;
const shoulderX = (b: Body): number => b.w / 2 + 0.055;

const baseParts: Record<Exclude<PartName, "itemR" | "itemL" | "glowHead" | "glowTorso" | "glowHips">, Part> = {
  pelvis: (s, b) => {
    s.box([0, -0.02, 0], [0.4, 0.2, 0.24], b.pants);
  },
  torso: (s, b) => {
    s.box([0, 0.3, 0], [b.waist, 0.52, 0.25], b.shirt, { tx: b.w / b.waist, tz: 1.04 });
    s.box([0, 0.06, 0], [b.waist + 0.02, 0.06, 0.27], b.belt);
  },
  head: (s, b) => {
    s.box([0, 0.04, 0], [0.09, 0.09, 0.09], b.skin * 0.9); // pescoço
    s.box([0, 0.17, 0], [0.17, 0.22, 0.23], b.skin, { tx: 1.18 });
    s.box([0, 0.15, -0.13], [0.045, 0.075, 0.06], b.skin * 0.8); // nariz
    s.box([0, 0.215, -0.12], [0.19, 0.03, 0.04], 0.18); // sombra da sobrancelha
  },
  armU: (s, b) => {
    const t = 0.13 * b.thick;
    s.box([0, -0.12, 0], [t, 0.26, t], b.arm, { tx: 1.12 });
    s.box([0, 0.02, 0], [t + 0.03, 0.1, t + 0.03], b.arm);
  },
  armL: (s, b) => {
    const t = 0.11 * b.thick;
    s.box([0, -0.12, 0], [t, 0.26, t + 0.005], b.fore, { tx: 1.1 });
    s.box([0, -0.3, 0], [0.125 * b.thick, 0.12, 0.13 * b.thick], b.hand); // mão grande
  },
  legU: (s, b) => {
    const t = 0.14 * b.thick;
    s.box([0, -0.21, 0], [t, 0.44, t + 0.03], b.pants, { tx: 1.25, tz: 1.1 });
  },
  legL: (s, b) => {
    const t = 0.13 * b.thick;
    s.box([0, -0.17, 0], [t, 0.34, t + 0.01], b.pants, { tx: 1.1 });
    s.box([0, -0.36, 0], [0.155 * b.thick, 0.16, 0.17], b.boot);
    s.box([0, -0.4, -0.07], [0.15 * b.thick, 0.09, 0.26], b.boot);
  },
};

// ---- peças comuns de mão -------------------------------------------------------

const spear = (shaft: number, tip: number): Part => (s) => {
  s.bar([0, -0.86, 0], [0, shaft, 0], 0.04, 0.04, 0.28);
  s.box([0, shaft + 0.02, 0], [0.055, 0.09, 0.055], IRON);
  s.bar([0, shaft + 0.04, 0], [0, tip, 0], 0.1, 0.02, 0.72, { end: 0 });
  s.bar([0, shaft - 0.14, 0], [0, shaft - 0.04, 0], 0.07, 0.015, PALE); // flâmula
};

/** Quadrilátero no formato de nariz/capuz: peça de cabeça comum a vários. */
const hoodBox = (shade: number, back = 0.05): Part => (s) => {
  s.box([0, 0.2, back], [0.26, 0.3, 0.29], shade);
  s.bar([0, 0.32, back], [0, 0.42, back + 0.12], 0.15, 0.15, shade, { end: 0 });
};

const HUMANS: Record<Exclude<ActorLook, "lobo">, HumanSpec> = {
  // ---- gente -------------------------------------------------------------------
  ancia: {
    height: 1.55,
    scale: [0.95, 0.9, 0.95],
    // manto claro: a anciã precisa se destacar das casas escuras atrás dela
    body: B({ shirt: 0.66, arm: 0.66, fore: 0.6, pants: WOOL, w: 0.46, waist: 0.36 }),
    rig: {
      ...RIG,
      lean: 0.34,
      leanMove: 0.05,
      amp: 0.42,
      armSwing: 0.3,
      restR: arm(0.3, 0.04, 0.25),
      restL: arm(0.06, 0.08, 0.12),
      swingR: 0,
      swingL: 0.6,
      handR: [0, 0],
      gesture: -1,
    },
    extra: {
      torso: (s) => {
        s.box([0, 0.46, 0.1], [0.34, 0.2, 0.2], 0.66); // corcunda
        s.box([0, 0.57, 0], [0.3, 0.1, 0.28], 0.2); // cachecol escuro sobre o manto claro
        s.box([-0.12, 0.38, -0.14], [0.07, 0.3, 0.03], 0.2);
      },
      pelvis: (s) => {
        s.cyl([0, -0.36, 0], 0.74, 0.62, 0.44, 0.34, 0.92, 0.28);
        s.cyl([0, -0.77, 0], 0.76, 0.64, 0.75, 0.63, 0.1, 0.14);
      },
      head: hoodBox(WOOL, 0.07),
      itemR: (s) => {
        s.bar([0, -0.86, 0], [0, 1.3, 0], 0.045, 0.045, 0.25);
        s.bar([0, 1.2, 0], [0.08, 1.4, 0], 0.045, 0.045, 0.25, { end: 0.7 });
        s.bar([0, 1.2, 0], [-0.08, 1.42, 0], 0.045, 0.045, 0.25, { end: 0.7 });
        s.box([0, 1.1, 0], [0.065, 0.06, 0.065], 0.85);
        s.box([0, 1.16, 0], [0.1, 0.1, 0.1], 0.2, { r: [0.6, 0.6, 0] });
        s.bar([0.07, 1.1, 0], [0.07, 0.93, 0], 0.025, 0.025, 0.4); // fitas com os amuletos
        s.bar([-0.07, 1.1, 0], [-0.07, 0.9, 0], 0.025, 0.025, 0.4);
        s.box([0.07, 0.92, 0], [0.07, 0.07, 0.035], BONE);
        s.box([-0.07, 0.88, 0], [0.06, 0.08, 0.035], IRON);
        s.box([0, 0.95, 0], [0.04, 0.07, 0.04], PALE);
      },
    },
  },
  ferreiro: {
    height: 1.8,
    scale: [1.18, 1.02, 1.1],
    body: B({ shirt: 0.7, arm: 0.7, fore: SKIN, hand: SKIN, pants: 0.28, w: 0.56, waist: 0.44, thick: 1.1 }),
    rig: {
      ...RIG,
      lean: 0.08,
      armSwing: 0.6,
      restR: arm(0.25, 0.08, 0.3),
      restL: arm(0.05, 0.08, 0.1),
      swingR: 0.35,
      swingL: 0.9,
      handR: [-0.75, 0.3],
    },
    extra: {
      torso: (s) => {
        s.box([0, 0.3, -0.14], [0.36, 0.52, 0.03], LEATHER, { tx: 0.95 }); // avental de couro
        for (const x of [-0.13, 0.13]) s.bar([x, 0.56, -0.1], [x * 0.6, 0.5, -0.145], 0.05, 0.02, IRON);
        s.box([0, 0.56, 0], [0.34, 0.04, 0.27], 0.2);
      },
      pelvis: (s) => {
        s.box([0, -0.27, -0.13], [0.34, 0.5, 0.03], LEATHER, { tx: 0.9 });
        s.box([0, -0.5, -0.13], [0.35, 0.05, 0.035], 0.22);
      },
      head: (s) => {
        s.box([0, 0.215, 0], [0.205, 0.04, 0.235], IRON); // faixa na testa
        s.box([0, 0.07, -0.09], [0.16, 0.1, 0.07], 0.25); // barba
      },
      itemR: (s) => {
        s.bar([0, -0.12, 0], [0, 0.5, 0], 0.036, 0.036, 0.25);
        s.box([0, 0.52, 0], [0.26, 0.12, 0.12], IRON);
        for (const x of [-0.14, 0.14]) s.box([x, 0.52, 0], [0.02, 0.14, 0.14], 0.4);
      },
    },
  },
  taverneira: {
    height: 1.7,
    scale: [0.93, 0.97, 0.93],
    body: B({ shirt: 0.35, arm: PALE, fore: SKIN, hand: SKIN, pants: 0.35, w: 0.44, waist: 0.34, boot: 0.25 }),
    rig: {
      ...RIG,
      amp: 0.55,
      restR: arm(0.55, 0.2, 0.8),
      restL: arm(0.05, 0.1, 0.1),
      swingR: 0.2,
      swingL: 0.9,
      handR: [0, 0],
      gesture: -1,
    },
    extra: {
      torso: (s) => {
        s.box([0, 0.36, -0.135], [0.26, 0.32, 0.03], 0.85); // peitilho do avental
        s.box([0, 0.55, -0.1], [0.28, 0.05, 0.2], 0.85); // gola
        s.bar([0, 0.55, 0.15], [0, 0.38, 0.18], 0.075, 0.075, 0.28); // trança
        s.bar([0, 0.38, 0.18], [0, 0.2, 0.17], 0.07, 0.07, 0.28);
        s.bar([0, 0.2, 0.17], [0, 0.07, 0.18], 0.06, 0.06, 0.28, { end: 0.7 });
        s.box([0, 0.19, 0.18], [0.07, 0.04, 0.07], PALE);
      },
      pelvis: (s) => {
        s.cyl([0, -0.33, 0], 0.62, 0.56, 0.38, 0.3, 0.85, 0.38);
        s.box([0, -0.3, -0.14], [0.38, 0.55, 0.03], 0.85, { tx: 0.8 });
      },
      head: (s) => {
        s.box([0, 0.245, 0.02], [0.21, 0.1, 0.25], 0.28);
        s.box([0, 0.15, 0.1], [0.2, 0.2, 0.07], 0.28);
      },
      itemR: (s) => {
        s.box([0, -0.08, 0], [0.15, 0.2, 0.15], 0.55, { tx: 0.9 });
        s.box([0, 0.06, 0], [0.07, 0.07, 0.07], 0.5);
        s.box([0, 0.1, 0], [0.065, 0.02, 0.065], 0.08);
        s.box([0.1, -0.02, 0], [0.03, 0.12, 0.05], 0.3);
      },
    },
  },
  cacador: {
    height: 1.8,
    scale: [1.05, 1.02, 1.0],
    body: B({ shirt: LEATHER, arm: 0.45, fore: 0.35, hand: SKIN, pants: 0.3, w: 0.52, waist: 0.4 }),
    rig: { ...RIG, lean: 0.06, restR: arm(0.12, 0.08, 0.2), restL: arm(0.12, 0.08, 0.2), armSwing: 0.7, gesture: 1 },
    extra: {
      torso: (s) => {
        s.cyl([0, 0.52, 0], 0.64, 0.5, 0.4, 0.34, 0.14, FUR); // manto de pele
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * TAU;
          const x = Math.cos(a) * 0.3;
          const z = Math.sin(a) * 0.24;
          s.bar([x, 0.47, z], [x * 1.05, 0.33 - (i % 2) * 0.06, z * 1.05], 0.1, 0.08, i % 2 ? FUR_D : FUR, { end: 0 });
        }
        s.box([0.2, 0.575, -0.1], [0.12, 0.05, 0.08], FUR_D);
        s.box([-0.18, 0.575, 0.06], [0.1, 0.05, 0.1], FUR_D);
        // aljava
        s.bar([0.1, 0.06, 0.17], [0.24, 0.6, 0.2], 0.13, 0.12, 0.3);
        for (const [x, z] of [[0.2, 0.2], [0.25, 0.17], [0.22, 0.23]] as const) {
          s.bar([x, 0.6, z], [x + 0.03, 0.8, z], 0.02, 0.02, 0.6);
          s.box([x + 0.03, 0.78, z], [0.05, 0.08, 0.02], BONE);
        }
        // arco longo atravessado nas costas
        const a: V = [0.3, -0.15, 0.19];
        const e: V = [-0.3, 0.78, 0.2];
        const pt = (t: number): V => [lerp(a[0], e[0], t), lerp(a[1], e[1], t), lerp(a[2], e[2], t) + 0.09 * Math.sin(Math.PI * t)];
        for (let i = 0; i < 4; i++) s.bar(pt(i / 4), pt((i + 1) / 4), 0.04, 0.035, 0.25, { end: 0.9 });
        s.bar(a, e, 0.012, 0.012, 0.85);
      },
      pelvis: (s) => {
        s.box([0.22, -0.03, -0.05], [0.04, 0.2, 0.06], 0.28); // bainha
        s.bar([0.22, 0.0, -0.05], [0.22, -0.2, -0.05], 0.035, 0.015, 0.85, { end: 0.3 });
        s.box([0.22, 0.09, -0.05], [0.04, 0.06, 0.05], 0.15);
      },
      head: (s) => {
        s.box([0, 0.2, 0.05], [0.25, 0.28, 0.28], 0.28);
        s.bar([0, 0.3, 0.04], [0, 0.42, 0.17], 0.14, 0.14, 0.28, { end: 0 });
        s.box([0, 0.07, -0.1], [0.15, 0.09, 0.05], 0.28);
      },
    },
  },
  pescadora: {
    height: 1.7,
    scale: [0.97, 0.98, 0.97],
    body: B({ shirt: 0.65, arm: 0.65, fore: 0.65, pants: 0.3, boot: 0.15, w: 0.5, waist: 0.42 }),
    rig: {
      ...RIG,
      restR: arm(0.3, 0.12, 0.45),
      restL: arm(0.1, 0.1, 0.15),
      swingR: 0.15,
      swingL: 0.8,
      handR: [-0.49, -0.49],
      gesture: -1,
    },
    extra: {
      torso: (s) => {
        s.box([0, 0.55, 0], [0.32, 0.06, 0.27], PALE); // gola
        for (const y of [0.45, 0.32, 0.19]) s.box([0, y, -0.138], [0.035, 0.035, 0.015], IRON);
      },
      pelvis: (s) => {
        s.cyl([0, -0.25, 0], 0.58, 0.42, 0.42, 0.3, 0.62, 0.65);
        s.cyl([0, -0.54, 0], 0.59, 0.43, 0.58, 0.42, 0.05, 0.38);
      },
      itemR: (s) => {
        // vara apoiada no ombro: a mão a segura inclinada pra frente (handR), o cabo vai atrás e embaixo
        const at = (t: number): V => [0, t, 0];
        s.bar(at(-0.85), at(1.28), 0.032, 0.032, 0.25, { end: 0.6 });
        s.bar(at(1.28), at(1.42), 0.016, 0.016, 0.25, { end: 0.5 });
        s.box(at(0.1), [0.05, 0.08, 0.08], IRON);
      },
      head: (s) => {
        s.cyl([0, 0.27, 0], 0.66, 0.66, 0.64, 0.64, 0.03, 0.22); // aba larga
        s.cyl([0, 0.34, 0], 0.24, 0.26, 0.18, 0.2, 0.14, 0.22);
        s.cyl([0, 0.3, 0], 0.245, 0.265, 0.245, 0.265, 0.03, PALE);
        s.box([0, 0.15, 0.1], [0.2, 0.2, 0.07], 0.3);
      },
    },
  },
  vigia: {
    height: 1.78,
    scale: [1, 1, 1],
    body: B({ shirt: 0.35, arm: 0.35, fore: 0.3, hand: LEATHER, pants: 0.25, boot: 0.15, w: 0.52, waist: 0.44 }),
    rig: {
      ...RIG,
      restR: arm(0.25, 0.1, 0.3),
      restL: arm(0.05, 0.08, 0.1),
      swingR: 0,
      swingL: 0.9,
      handR: [0, 0],
      gesture: -1,
    },
    extra: {
      torso: (s) => {
        s.bar([-0.22, 0.55, -0.14], [0.2, 0.08, -0.14], 0.07, 0.02, PALE);
        s.box([0, 0.06, -0.14], [0.06, 0.05, 0.02], 0.6);
        s.box([0, 0.57, 0], [0.3, 0.07, 0.26], 0.25);
      },
      pelvis: (s) => {
        s.cyl([0, -0.3, 0], 0.56, 0.38, 0.42, 0.28, 0.66, 0.35); // casaco longo
        s.cyl([0, -0.6, 0], 0.57, 0.39, 0.56, 0.38, 0.06, 0.62);
        // corneta de osso no cinto
        const p: V[] = [[-0.2, 0, -0.1], [-0.29, -0.1, -0.12], [-0.32, -0.23, -0.08], [-0.28, -0.33, -0.02]];
        for (let i = 0; i < 3; i++) s.bar(p[i], p[i + 1], 0.08 - i * 0.012, 0.08 - i * 0.012, BONE);
        s.box([-0.28, -0.34, -0.02], [0.05, 0.04, 0.05], IRON);
        s.bar([-0.12, 0.08, -0.1], [-0.2, -0.02, -0.1], 0.025, 0.02, 0.18);
      },
      head: (s) => {
        s.cyl([0, 0.25, 0], 0.24, 0.26, 0.2, 0.22, 0.14, IRON);
        s.cyl([0, 0.39, 0], 0.2, 0.22, 0.02, 0.02, 0.14, IRON);
        s.bar([0, 0.28, -0.125], [0, 0.1, -0.14], 0.025, 0.02, IRON);
        s.box([0, 0.14, 0.1], [0.2, 0.14, 0.04], IRON);
      },
      itemR: spear(1.1, 1.36),
    },
  },
  mineiro: {
    height: 1.5,
    scale: [1.22, 0.86, 1.12],
    body: B({ shirt: 0.55, arm: 0.55, fore: 0.5, pants: 0.28, boot: 0.15, w: 0.54, waist: 0.46, thick: 1.1 }),
    rig: {
      ...RIG,
      lean: 0.1,
      restR: arm(0.3, 0.1, 1.8),
      restL: arm(0.1, 0.12, 0.2),
      swingR: 0,
      swingL: 0.8,
      handR: [0.75, 0.75],
    },
    extra: {
      torso: (s) => {
        for (const x of [-0.1, 0.1]) s.bar([x, 0.56, -0.13], [x, 0.05, -0.13], 0.05, 0.02, 0.15);
      },
      pelvis: (s) => {
        s.bar([-0.23, 0.06, -0.1], [-0.26, -0.1, -0.12], 0.02, 0.02, 0.2);
        const c: V = [-0.27, -0.2, -0.12];
        for (const [dx, dz] of [[-0.045, -0.045], [0.045, -0.045], [-0.045, 0.045], [0.045, 0.045]] as const)
          s.box([c[0] + dx, c[1], c[2] + dz], [0.02, 0.14, 0.02], IRON);
        s.box([c[0], c[1] + 0.085, c[2]], [0.12, 0.03, 0.12], IRON);
        s.box([c[0], c[1] - 0.085, c[2]], [0.12, 0.03, 0.12], IRON);
        s.box([c[0], c[1] + 0.12, c[2]], [0.05, 0.03, 0.05], IRON);
      },
      glowHips: (s) => {
        s.box([-0.27, -0.2, -0.12], [0.06, 0.1, 0.06], 1, { r: [0, 0.8, 0] });
      },
      head: (s) => {
        s.cyl([0, 0.26, 0], 0.24, 0.26, 0.2, 0.22, 0.1, 0.33);
        s.box([0, 0.225, -0.14], [0.18, 0.025, 0.1], 0.3);
        s.box([0, 0.06, -0.08], [0.19, 0.14, 0.1], 0.28);
        s.box([0, 0.285, -0.12], [0.05, 0.05, 0.04], 0.65);
      },
      itemR: (s) => {
        s.bar([0, -0.2, 0], [0, 0.85, 0], 0.045, 0.045, 0.28);
        s.box([0, 0.83, 0], [0.1, 0.09, 0.07], IRON);
        s.bar([0.04, 0.83, 0], [0.3, 0.76, 0], 0.055, 0.055, IRON, { end: 0, ref: [0, 0, 1] });
        s.bar([-0.04, 0.83, 0], [-0.3, 0.76, 0], 0.055, 0.055, IRON, { end: 0, ref: [0, 0, 1] });
      },
    },
  },
  aldea: {
    height: 1.7,
    scale: [0.92, 0.97, 0.92],
    body: B({ shirt: PALE, arm: PALE, fore: PALE, pants: 0.35, boot: 0.25, w: 0.46, waist: 0.34 }),
    rig: {
      ...RIG,
      restL: arm(0.45, 0.2, 0.85),
      restR: arm(0.1, 0.1, 0.15),
      swingL: 0.1,
      swingR: 0.9,
      handL: [0, 0],
      gesture: 1,
    },
    extra: {
      torso: (s) => {
        s.cyl([0, 0.5, 0], 0.6, 0.46, 0.46, 0.34, 0.16, WOOL); // xale
        s.bar([0, 0.52, 0.1], [0, 0.15, 0.2], 0.3, 0.03, WOOL, { end: 0.2 });
        s.box([0, 0.08, 0], [0.4, 0.07, 0.27], WOOL);
      },
      pelvis: (s) => {
        s.cyl([0, -0.36, 0], 0.66, 0.58, 0.38, 0.3, 0.9, PALE);
        s.cyl([0, -0.79, 0], 0.68, 0.6, 0.67, 0.59, 0.1, 0.35);
      },
      head: (s) => {
        s.box([0, 0.25, 0.02], [0.21, 0.09, 0.25], 0.28);
        s.box([0, 0.2, 0.13], [0.1, 0.1, 0.09], 0.28);
      },
      itemL: (s) => {
        s.cyl([0, -0.1, 0], 0.26, 0.22, 0.32, 0.26, 0.17, 0.55);
        s.box([0, 0.0, 0], [0.26, 0.04, 0.2], BONE);
        s.bar([-0.13, -0.02, 0], [0, 0.12, 0], 0.03, 0.03, 0.4);
        s.bar([0.13, -0.02, 0], [0, 0.12, 0], 0.03, 0.03, 0.4);
      },
    },
  },
  aldeao: {
    height: 1.75,
    scale: [1, 1, 1],
    body: B({ shirt: 0.5, arm: 0.5, fore: 0.5, pants: 0.3, boot: 0.25, w: 0.52, waist: 0.44 }),
    rig: {
      ...RIG,
      lean: 0.08,
      restR: arm(0.12, 0.1, 0.2),
      restL: arm(0.3, 0.1, 2.0),
      swingL: 0,
      gesture: 1,
    },
    extra: {
      torso: (s) => {
        s.box([0, 0.06, 0], [0.42, 0.07, 0.28], 0.15);
        // saco no ombro esquerdo
        s.box([-0.2, 0.52, 0.15], [0.34, 0.4, 0.28], 0.72, { tx: 0.75, tz: 0.8 });
        s.box([-0.2, 0.74, 0.15], [0.1, 0.08, 0.1], 0.3);
        s.box([-0.28, 0.44, 0.12], [0.12, 0.12, 0.2], 0.6);
      },
      pelvis: (s) => {
        s.cyl([0, -0.12, 0], 0.5, 0.32, 0.4, 0.27, 0.3, 0.5);
        s.cyl([0, -0.26, 0], 0.51, 0.33, 0.5, 0.32, 0.04, 0.3);
      },
      head: (s) => {
        s.cyl([0, 0.27, 0], 0.26, 0.27, 0.22, 0.23, 0.08, 0.22);
        s.box([0, 0.24, -0.14], [0.2, 0.02, 0.1], 0.2);
      },
    },
  },
  guarda: {
    height: 1.8,
    scale: [1.08, 1.02, 1.05],
    body: B({ shirt: 0.5, arm: 0.5, fore: 0.4, hand: LEATHER, pants: 0.25, boot: 0.15, w: 0.54, waist: 0.46 }),
    rig: {
      ...RIG,
      restR: arm(0.25, 0.1, 0.3),
      restL: arm(0.6, 0.15, 1.0),
      swingR: 0,
      swingL: 0.1,
      handR: [0, 0],
      handL: [0, 0],
      gesture: -1,
    },
    extra: {
      torso: (s) => {
        s.box([0, 0.3, -0.135], [0.22, 0.46, 0.02], PALE, { tx: 1.05 }); // sobreveste clara
        s.box([0, 0.3, -0.147], [0.02, 0.46, 0.01], 0.25);
        s.box([0, 0.06, 0], [0.48, 0.06, 0.29], IRON);
      },
      pelvis: (s) => {
        s.cyl([0, -0.08, 0], 0.52, 0.34, 0.44, 0.28, 0.24, 0.5);
        s.cyl([0, -0.2, 0], 0.53, 0.35, 0.52, 0.34, 0.06, 0.22);
      },
      head: (s) => {
        s.cyl([0, 0.25, 0], 0.24, 0.26, 0.2, 0.22, 0.14, IRON);
        s.cyl([0, 0.34, 0], 0.2, 0.22, 0.08, 0.09, 0.08, IRON);
        s.bar([0, 0.28, -0.125], [0, 0.1, -0.14], 0.03, 0.02, IRON);
        s.box([0, 0.1, 0.04], [0.21, 0.14, 0.2], 0.45);
        for (const x of [-0.105, 0.105]) s.box([x, 0.1, -0.02], [0.03, 0.15, 0.18], 0.45);
      },
      itemR: spear(1.0, 1.24),
      itemL: (s) => {
        s.disc([0, 0.06, -0.1], 0.36, 0.035, IRON, 8); // aro
        s.disc([0, 0.06, -0.112], 0.32, 0.04, 0.45, 8); // tábua
        s.box([0, 0.06, -0.135], [0.62, 0.09, 0.02], PALE);
        s.disc([0, 0.06, -0.14], 0.08, 0.04, IRON, 6); // umbo
      },
    },
  },
  // ---- inimigos ------------------------------------------------------------------
  bandido: {
    height: 1.75,
    scale: [1, 1, 1],
    body: B({ shirt: WOOL, arm: WOOL, fore: 0.25, hand: WOOL, pants: 0.25, w: 0.5, waist: 0.4 }),
    rig: {
      ...RIG,
      lean: 0.12,
      amp: 0.75,
      restR: arm(0.35, 0.1, 0.55),
      restL: arm(0.2, 0.1, 0.4),
      swingR: 0.35,
      swingL: 0.8,
      handR: [-0.5, 0.25],
      gesture: -1,
    },
    extra: {
      torso: (s) => {
        s.cyl([0, 0.5, 0.02], 0.62, 0.5, 0.44, 0.34, 0.2, 0.28);
        s.box([0, 0.15, 0.15], [0.44, 0.8, 0.04], 0.25, { tx: 0.8 });
        s.bar([-0.22, 0.52, -0.14], [0.2, 0.07, -0.14], 0.05, 0.02, 0.75);
      },
      pelvis: (s) => {
        const n = 8;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU + 0.2;
          const x = Math.cos(a) * 0.17;
          const z = Math.sin(a) * 0.15;
          const L = 0.34 + ((i * 5) % 4) * 0.1;
          s.bar([x, -0.05, z], [x * 1.12, -0.05 - L, z * 1.12], 0.13, 0.04, i % 2 ? 0.2 : 0.28, { end: 0 });
        }
      },
      head: (s) => {
        s.box([0, 0.2, 0.05], [0.27, 0.31, 0.3], 0.28);
        s.bar([0, 0.32, 0.05], [0, 0.43, 0.17], 0.15, 0.15, 0.28, { end: 0 });
        s.box([0, 0.115, -0.01], [0.185, 0.09, 0.235], 0.12); // pano no rosto
      },
      itemR: (s) => {
        s.bar([0, -0.12, 0], [0, 0.04, 0], 0.035, 0.035, 0.25);
        s.box([0, -0.14, 0], [0.06, 0.06, 0.06], IRON);
        s.box([0, 0.05, 0], [0.2, 0.03, 0.04], IRON);
        s.bar([0, 0.06, 0], [0, 0.88, 0], 0.07, 0.02, 0.78, { end: 0.35 });
        s.box([0, 0.45, -0.012], [0.012, 0.7, 0.006], 0.35);
      },
    },
  },
  arqueiro: {
    height: 1.72,
    scale: [0.93, 0.98, 0.93],
    body: B({ shirt: 0.55, arm: 0.55, fore: 0.5, pants: 0.3, boot: 0.25, w: 0.48, waist: 0.38 }),
    rig: {
      ...RIG,
      restR: arm(0.1, 0.1, 0.2),
      restL: arm(0.12, 0.1, 0.2),
      swingR: 0.9,
      swingL: 0.15,
      handL: [0, 0],
      attack: "bow",
      gesture: 1,
    },
    extra: {
      armL: (s, _b, side) => {
        if (side === -1) s.box([0, -0.14, 0], [0.125, 0.14, 0.13], 0.2); // braçal de couro
      },
      torso: (s) => {
        s.bar([0.1, 0.05, 0.17], [0.24, 0.6, 0.19], 0.13, 0.12, 0.25);
        for (const [x, z] of [[0.2, 0.19], [0.26, 0.17], [0.23, 0.22]] as const) {
          s.bar([x, 0.6, z], [x + 0.03, 0.78, z], 0.02, 0.02, 0.6);
          s.box([x + 0.03, 0.76, z], [0.05, 0.08, 0.02], BONE);
        }
        s.bar([-0.22, 0.52, -0.13], [0.2, 0.08, -0.13], 0.05, 0.02, 0.2);
        s.cyl([0, 0.55, 0], 0.34, 0.3, 0.26, 0.24, 0.1, 0.42);
      },
      pelvis: (s) => {
        s.cyl([0, -0.12, 0], 0.46, 0.3, 0.38, 0.26, 0.28, 0.55);
        s.cyl([0, -0.25, 0], 0.47, 0.31, 0.46, 0.3, 0.04, 0.3);
      },
      head: hoodBox(0.42),
      itemL: (s) => {
        const pt = (i: number): V => {
          const y = -0.55 + (i / 8) * 1.1;
          return [0, y, 0.14 * (y / 0.55) ** 2];
        };
        for (let i = 0; i < 8; i++) s.bar(pt(i), pt(i + 1), 0.04, 0.035, 0.28, { end: 0.95 });
        s.bar([0, -0.55, 0.14], [0, 0.55, 0.14], 0.012, 0.012, 0.9);
        s.box([0, 0, 0], [0.055, 0.14, 0.055], PALE);
      },
    },
  },
  chefe: {
    height: 2.05,
    scale: [1.38, 1.16, 1.3],
    body: B({ shirt: WOOL, arm: SKIN, fore: SKIN, hand: SKIN, pants: 0.25, boot: 0.15, w: 0.58, waist: 0.5, thick: 1.15 }),
    rig: {
      ...RIG,
      lean: 0.1,
      amp: 0.65,
      armSwing: 0.2,
      restR: arm(0.85, -0.5, 0.8),
      restL: arm(0.85, -0.5, 0.8),
      swingR: 0.1,
      swingL: 0.1,
      handR: [-0.35, 0.3],
      handL: [-0.35, 0.3],
      attack: "two",
      gesture: -1,
    },
    extra: {
      armU: (s, _b, side) => {
        s.box([side * 0.03, 0.05, 0], [0.28, 0.07, 0.24], 0.18, { r: [0, 0, -0.25 * side] }); // ombreira
        s.bar([side * 0.06, 0.08, 0], [side * 0.08, 0.17, 0], 0.05, 0.05, 0.55, { end: 0 });
      },
      torso: (s) => {
        s.cyl([0, 0.55, 0], 0.8, 0.64, 0.5, 0.4, 0.2, FUR);
        s.box([0, 0.1, 0.18], [0.62, 0.9, 0.07], FUR, { tx: 0.85 });
        s.box([0.12, 0.3, 0.225], [0.16, 0.2, 0.02], FUR_D);
        s.box([-0.15, 0.0, 0.225], [0.18, 0.22, 0.02], FUR_D);
        s.box([0, 0.38, -0.14], [0.34, 0.3, 0.03], 0.2);
        s.bar([-0.22, 0.54, -0.15], [0.2, 0.08, -0.15], 0.05, 0.02, 0.75);
      },
      pelvis: (s) => {
        s.cyl([0, -0.1, 0], 0.6, 0.4, 0.46, 0.3, 0.26, WOOL);
        s.cyl([0, -0.24, 0], 0.62, 0.42, 0.6, 0.4, 0.08, FUR);
      },
      head: (s) => {
        s.cyl([0, 0.25, 0], 0.26, 0.28, 0.22, 0.24, 0.16, IRON);
        s.cyl([0, 0.36, 0], 0.22, 0.24, 0.1, 0.11, 0.08, IRON);
        s.bar([0, 0.2, -0.125], [0, 0.06, -0.135], 0.035, 0.02, IRON);
        for (const x of [-0.11, 0.11]) s.box([x, 0.12, -0.03], [0.03, 0.16, 0.14], IRON);
        s.box([0, 0.04, -0.09], [0.19, 0.14, 0.07], 0.28); // barba
        for (const sd of [-1, 1] as const) {
          const p: V[] = [[sd * 0.11, 0.27, 0], [sd * 0.21, 0.31, 0], [sd * 0.27, 0.41, 0], [sd * 0.26, 0.52, 0]];
          for (let i = 0; i < 3; i++) s.bar(p[i], p[i + 1], 0.075 - i * 0.015, 0.075 - i * 0.015, BONE, { end: i === 2 ? 0.1 : 0.85 });
        }
      },
      itemR: (s) => {
        s.bar([0, -0.35, 0], [0, 1.05, 0], 0.045, 0.045, 0.28);
        s.poly([0, 0, 0], [[0.03, 1.0], [0.03, 0.68], [0.3, 0.57], [0.38, 0.84], [0.26, 1.1]], 0.04, 0.45, [0, 0.6, 0]);
        s.bar([-0.03, 0.95, 0], [-0.22, 0.97, -0.05], 0.05, 0.04, IRON, { end: 0 });
        s.box([0, 1.07, 0], [0.06, 0.06, 0.06], IRON);
      },
    },
  },
  morto: {
    height: 1.75,
    scale: [0.95, 1, 0.95],
    body: B({ shirt: BONE, arm: BONE, fore: BONE, hand: BONE, pants: BONE, boot: BONE, w: 0.4, waist: 0.3 }),
    rig: {
      ...RIG,
      lean: 0.35,
      leanMove: 0.1,
      amp: 0.45,
      armSwing: 0.25,
      restR: arm(0.95, 0.1, 0.35),
      restL: arm(0.85, 0.12, 0.7),
      swingR: 0.2,
      swingL: 0.2,
      handR: [-0.5, 0.3],
      handL: [0, 0],
      gesture: -1,
      headUp: 0.25,
    },
    override: {
      pelvis: (s) => {
        s.box([0, -0.02, 0], [0.26, 0.12, 0.14], BONE);
        s.box([0, 0.06, 0.03], [0.1, 0.1, 0.06], 0.3);
        s.box([0, 0.08, 0], [0.26, 0.04, 0.16], IRON);
        // pano rasgado pendurado do quadril
        const strips: [number, number, number][] = [[-0.1, -0.1, 0.4], [0.02, -0.11, 0.3], [0.11, -0.1, 0.45], [-0.06, 0.1, 0.35], [0.07, 0.1, 0.28], [-0.16, 0, 0.32]];
        for (const [x, z, L] of strips) s.bar([x, -0.05, z], [x, -0.05 - L, z], 0.1, 0.015, 0.22, { end: 0.45 });
      },
      torso: (s) => {
        s.bar([0, 0.04, 0.04], [0, 0.55, 0.06], 0.05, 0.05, 0.85);
        s.box([0, 0.3, 0], [0.22, 0.46, 0.14], 0.08); // miolo escuro: as costelas aparecem
        const ribs: [number, number][] = [[0.15, 0.24], [0.23, 0.28], [0.31, 0.3], [0.39, 0.3], [0.47, 0.26]];
        for (const [y, w] of ribs) {
          s.box([0, y, -0.085], [w, 0.035, 0.025], 0.92);
          for (const x of [-w / 2, w / 2]) s.box([x, y, -0.01], [0.025, 0.032, 0.16], 0.92);
        }
        s.bar([0, 0.12, -0.1], [0, 0.5, -0.1], 0.035, 0.02, 0.85);
        s.bar([0, 0.55, 0], [0.24, 0.55, 0], 0.035, 0.035, BONE);
        s.bar([0, 0.55, 0], [-0.24, 0.55, 0], 0.035, 0.035, BONE);
      },
      head: (s) => {
        s.bar([0, 0, 0], [0, 0.08, 0], 0.04, 0.05, 0.85);
        s.box([0, 0.17, 0], [0.16, 0.2, 0.2], BONE, { tx: 1.1 });
        s.box([0, 0.075, -0.03], [0.12, 0.05, 0.16], 0.82);
        for (const x of [-0.045, 0.045]) s.box([x, 0.18, -0.1], [0.055, 0.06, 0.03], 0.05); // órbitas
        s.box([0, 0.13, -0.105], [0.03, 0.05, 0.02], 0.05);
        s.box([0, 0.225, -0.1], [0.17, 0.025, 0.04], 0.1);
        s.box([0, 0.075, -0.11], [0.008, 0.04, 0.01], 0.1);
      },
      armU: (s) => {
        s.box([0, 0.0, 0], [0.075, 0.075, 0.075], 0.88);
        s.bar([0, 0, 0], [0, -0.28, 0], 0.05, 0.05, 0.88, { end: 0.85 });
      },
      armL: (s) => {
        s.box([0, 0, 0], [0.065, 0.065, 0.065], 0.88);
        s.bar([0, 0, 0], [0, -0.24, 0], 0.045, 0.045, 0.88);
        s.box([0, -0.3, 0], [0.085, 0.1, 0.06], BONE);
      },
      legU: (s) => {
        s.box([0, 0, 0], [0.08, 0.08, 0.08], 0.88);
        s.bar([0, 0, 0], [0, -0.43, 0], 0.06, 0.06, 0.88, { end: 0.85 });
      },
      legL: (s) => {
        s.box([0, 0, 0], [0.075, 0.075, 0.075], 0.88);
        s.bar([0, 0, 0], [0, -0.4, 0], 0.05, 0.05, 0.88, { end: 0.9 });
        s.box([0, -0.41, -0.05], [0.075, 0.04, 0.2], 0.85);
      },
    },
    extra: {
      glowHead: (s) => {
        for (const x of [-0.045, 0.045]) s.box([x, 0.18, -0.113], [0.025, 0.025, 0.012], 1);
      },
      itemR: (s) => {
        s.bar([0, -0.12, 0], [0, 0.04, 0], 0.035, 0.035, 0.2);
        s.box([0, 0.05, 0], [0.17, 0.03, 0.04], 0.3, { r: [0, 0, 0.12] });
        s.bar([0, 0.06, 0], [0, 0.78, 0], 0.06, 0.02, 0.5, { end: 0.5 });
        for (const [x, y] of [[0.035, 0.3], [-0.035, 0.5], [0.035, 0.66]] as const) s.box([x, y, 0], [0.025, 0.05, 0.03], 0.12);
      },
      itemL: (s) => {
        const r = 0.31;
        for (let k = 0; k < 8; k++) {
          if (k === 2 || k === 3) continue; // pedaço quebrado
          const a0 = (k / 8) * TAU;
          const a1 = ((k + 1) / 8) * TAU;
          s.poly([0, 0.05, -0.1], [[0, 0], [Math.cos(a0) * r, Math.sin(a0) * r], [Math.cos(a1) * r, Math.sin(a1) * r]], 0.035, k % 2 ? 0.35 : 0.28);
        }
        s.disc([0, 0.05, -0.125], 0.07, 0.04, IRON, 6);
      },
    },
  },
  guardiao: {
    height: 2.9,
    scale: [1.75, 1.6, 1.6],
    body: B({ shirt: 0.22, arm: 0.2, fore: 0.3, hand: 0.2, pants: 0.18, boot: 0.12, belt: 0.45, w: 0.62, waist: 0.5, thick: 1.1 }),
    rig: {
      ...RIG,
      lean: 0.12,
      leanMove: 0.12,
      amp: 0.5,
      armSwing: 0.15,
      restR: arm(0.8, -0.45, 0.75),
      restL: arm(0.8, -0.45, 0.75),
      swingR: 0.1,
      swingL: 0.1,
      handR: [-1.15, 0.2],
      handL: [-1.15, 0.2],
      attack: "two",
      heavy: 1,
    },
    extra: {
      armU: (s, _b, side) => {
        s.box([side * 0.03, 0.06, 0], [0.3, 0.12, 0.28], 0.22, { r: [0, 0, -0.2 * side] });
        s.box([side * 0.03, 0.12, 0], [0.31, 0.025, 0.29], 0.55, { r: [0, 0, -0.2 * side] });
        s.bar([side * 0.08, 0.13, 0], [side * 0.1, 0.26, 0], 0.07, 0.07, 0.5, { end: 0 });
      },
      armL: (s) => {
        s.box([0, -0.1, 0], [0.16, 0.16, 0.16], 0.3, { tx: 1.15 });
        s.box([0, -0.3, 0], [0.15, 0.14, 0.15], 0.2);
      },
      torso: (s) => {
        s.box([0, 0.34, -0.14], [0.36, 0.34, 0.05], 0.32); // peitoral
        s.bar([0, 0.5, -0.17], [0, 0.18, -0.17], 0.04, 0.03, 0.55);
        for (const y of [0.1, 0.18, 0.26]) s.box([0, y, -0.135], [0.4, 0.04, 0.03], 0.42);
        // capa rasgada
        s.box([0, 0.5, 0.15], [0.6, 0.1, 0.06], 0.25);
        for (let i = 0; i < 7; i++) {
          const x = -0.27 + i * 0.09;
          const L = 0.6 + ((i * 3) % 4) * 0.12;
          s.bar([x, 0.46, 0.16], [x * 1.1, 0.46 - L, 0.2 + L * 0.1], 0.09, 0.02, i % 2 ? 0.3 : 0.22, { end: 0.4 });
        }
      },
      glowTorso: (s) => {
        const z = -0.172;
        const p: V[] = [[0.02, 0.5, z], [-0.04, 0.4, z], [0.04, 0.3, z], [-0.01, 0.2, z]];
        for (let i = 0; i < 3; i++) s.bar(p[i], p[i + 1], 0.03, 0.01, 1);
        s.bar([-0.04, 0.4, z], [-0.14, 0.36, z], 0.02, 0.01, 1);
        s.bar([0.04, 0.3, z], [0.13, 0.33, z], 0.02, 0.01, 1);
      },
      pelvis: (s) => {
        for (const x of [-0.16, 0.16]) s.box([x, -0.15, -0.1], [0.16, 0.3, 0.04], 0.3);
        s.bar([0, -0.1, -0.13], [0, -0.52, -0.14], 0.2, 0.02, 0.25, { end: 0.5 });
        s.bar([0, -0.1, 0.13], [0, -0.6, 0.14], 0.22, 0.02, 0.22, { end: 0.5 });
      },
      head: (s) => {
        s.box([0, 0.17, 0], [0.22, 0.26, 0.26], 0.2);
        s.box([0, 0.19, -0.132], [0.17, 0.05, 0.02], 0.03);
        s.bar([0, 0.3, -0.135], [0, 0.06, -0.135], 0.035, 0.02, 0.45);
        s.box([0, 0.31, 0], [0.25, 0.05, 0.27], 0.5); // aro da coroa
        const sp: [number, number, number][] = [[0, -0.1, 0.15], [-0.1, -0.05, 0.19], [0.1, -0.05, 0.19], [-0.09, 0.08, 0.15], [0.09, 0.08, 0.15], [0, 0.11, 0.13]];
        for (const [x, z, h] of sp) s.bar([x, 0.32, z], [x * 1.15, 0.32 + h, z * 1.15], 0.05, 0.05, 0.5, { end: 0 });
      },
      glowHead: (s) => {
        for (const x of [-0.045, 0.045]) s.box([x, 0.19, -0.139], [0.05, 0.025, 0.012], 1);
      },
      itemR: (s) => {
        s.bar([0, -0.2, 0], [0, 0.18, 0], 0.045, 0.045, 0.2);
        s.box([0, -0.24, 0], [0.1, 0.1, 0.1], 0.5);
        s.box([0, 0.2, 0], [0.4, 0.06, 0.07], 0.5);
        s.bar([0, 0.22, 0], [0, 1.1, 0], 0.13, 0.025, 0.7, { end: 0.8 });
        s.bar([0, 1.1, 0], [0, 1.28, 0], 0.104, 0.02, 0.7, { end: 0 });
        s.box([0, 0.65, -0.014], [0.03, 0.8, 0.005], 0.3);
      },
    },
  },
};

// ---- lobo ---------------------------------------------------------------------
// Lobo grande: ~1,05 m na cernelha, ~2,2 m do focinho à ponta da cauda. Lê-se de frente: cabeça baixa à
// frente do peito, orelhas grandes e separadas, pernas afastadas com vão, cauda erguida, olhos em acento.
// O desenho passa da caixa de colisão (raio 0,45) de propósito: o ASCII só enxerga o que tem ≥ 1 célula.

const BODY_Y = 0.78;
const W_UP = 0.32; // coxa
const W_LOW_PAW = 0.38; // do joelho até o fundo da pata
const HIND_REST: readonly [number, number] = [0.5, -0.75]; // coxa, jarrete
const FRONT_REST: readonly [number, number] = [0.04, -0.04];
const FRONT_X = 0.17; // afastamento das patas (o vão entre elas lê-se de frente)
const HIND_X = 0.16;
const FRONT_Z = -0.32; // posição z das patas no corpo
const HIND_Z = 0.4;
const NECK_BASE_Y = 0.1;
/** Quanto a pata inteira alcança abaixo do quadril (a altura que o corpo sobe quando ela cresce). */
const LEG_REACH = 0.675;

// crânio e orelhas, no espaço da junta do pescoço (o teste lê estes números e a malha)
const SKULL_Y = -0.07;
const SKULL_H = 0.2;
/** Topo do crânio (y local da junta `neck`). */
export const WOLF_SKULL_TOP = SKULL_Y + SKULL_H / 2;
/** Ponta das orelhas (y local da junta `neck`). */
export const WOLF_EAR_TIP = WOLF_SKULL_TOP + 0.3;
/** Meia-distância entre as orelhas no topo do crânio. */
export const WOLF_EAR_GAP = 0.035;
const EAR_X = 0.1;

// olhos em acento: crescem com a distância pra nunca ficarem menores que ~1 célula (ver `accentRadius`)
const EYE_BASE = 0.03; // raio real (quando não se sabe a distância)
// de perto o olho encolhe com a distância: o raio real a 1 m eram 4 x 2 células de acento, mancha grande demais pra
// sair em bloco (ver ACCENT_RUN no filtro), e virava uma gaiola de marcas vermelhas em volta do olho
const EYE_MIN = 0.012;
// `WOLF_DRAW` e `wolfDrawScale` (o lobo desenhado maior e crescendo com a distância) vivem em `lib/rpg/actors.ts`,
// pra caixa de acerto do virote usar a mesma escala; aqui só se reexportam.
export { WOLF_DRAW, wolfDrawScale };
// Um olho, uma célula: o filtro só pinta bloco de acento quando metade das amostras da célula brilha, e uma mancha
// pequena que não enche nenhuma célula vira "pico" (ACCENT_PEAK: a célula mais acesa da vizinhança, uma só). Pelas contas
// do filtro (célula de 6,6 × 11 px, 24 amostras) o disco do olho tem que ficar entre ~7,4 px (pior fase da grade:
// dividido em quatro células ainda dá 15% da célula a uma delas, senão o olho some) e ~8,6 px (acima de ~9,6 px
// duas células passam de 50% e saem as duas: o bloco em L de 2 × 2). Medido projetando o modelo, com a cabeça mais
// perto da câmera que a origem do lobo (de 3 a 30 m o disco fica entre 7 e 9 px). Era 0,0087, que dava 10 px de 8 a
// 20 m: o L de 2 × 2 da galeria 16 (07). Armado, o olho cresce `TELL.eye` (~12 px: duas células, como pede o bote)
const EYE_K = 0.0066;
const EYE_MAX = 0.5;
/**
 * Olhos ao longe: o raio acima é da junta, e o lobo inteiro já é desenhado maior com a distância (`wolfDrawScale`,
 * ×2 a 24 m). Sem descontar isso cada olho a 30 m tinha 3 células, o par 9 células de largura, e tapava o corpo:
 * dois blocos vermelhos soltos na orla. De `from` a `to` metros o raio da junta cai pra `k` (o olho na tela segue
 * com ~2 células de altura, o mínimo que sai em bloco em qualquer fase da grade) e os dois olhos se juntam
 * (`spread`, em raios): um bloco só, preso à cabeça.
 */
export const EYE_FAR = { from: 8, to: 24, k: 0.0071, spread: 0.35 } as const;
/**
 * Lobo ao longe mais largo (só o desenho, só no eixo lateral): de frente ele tinha ~1,5 célula de largura a 30 m,
 * menos que o próprio olho. De lado nada muda (o comprimento é o eixo z). O peito e a garupa desenhados (~1,3 m a
 * 30 m, com ×2,4) seguem dentro da largura da cápsula de acerto (1,44 m, `WOLF_HIT_MAX`); só a base das patas passa.
 * Era ×2: com o lobo correndo, de frente, a 30 m eram 4 × 3 células, na beira do que o filtro mantém.
 */
export const WOLF_WIDE = { from: 12, to: 24, k: 2.4 } as const;
/**
 * Cabeça maior ao longe (a mesma rampa do alargamento do corpo; só o desenho): de frente a cabeça fica baixa, na frente
 * do peito, e a 30 m (1 célula e meia) sumia no bloco do corpo. Com `HEAD_FAR` a mais de escala uniforme na junta do
 * pescoço (sem cisalhar: só rotação e escala uniforme dali pra frente) ela passa do alto da cernelha e se lê como
 * cabeça. Os olhos descontam, pra não crescerem junto (ver `EYE_K`).
 */
export const HEAD_FAR = 0.6;
/**
 * Silhueta do lobo ao longe (rodada 18; todos de 0 a 1 pela mesma rampa do alargamento, só do desenho): a 30 m a célula
 * tem ~0,4 × 0,67 m e o lobo de lado era uma laje de 12 × 3 sem cabeça nem patas. Em vez de esticar tudo num eixo só,
 * exagera-se o que nomeia o bicho: cabeça erguida acima do dorso com o focinho pra baixo (`lift`, `drop`), patas mais
 * altas (`leg`, escala em y E z juntas: o joelho gira em x e escala desigual no pai cisalharia) e mais grossas só de lado
 * (`lowerZ`, no joelho, que não tem filho) e mais afastadas (`spread`: o vão de barriga), cauda grossa e comprida (`tail`).
 */
export const WOLF_FAR = { lift: 0.3, drop: 0.45, leg: 1.3, spread: 0.12, lowerZ: 1.6, tail: 1.5 } as const;
const ramp = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** Escala lateral extra do lobo desenhado a `dist` m (1 de perto, `WOLF_WIDE.k` de longe). */
export const wolfWide = (dist: number): number => 1 + (WOLF_WIDE.k - 1) * ramp(WOLF_WIDE.from, WOLF_WIDE.to, dist);
/** Giro máximo da cabeça sobre o pescoço (rad). */
export const WOLF_HEAD_TURN = 1.1;
/** Quanto o cone do olho avança pra frente, em raios: é o que sobra dele pra quem vê o lobo de lado. */
export const EYE_LONG = 1.5;
const EYE_SPREAD = 2; // meia-distância entre os olhos de perto, em raios (o vão cresce junto, senão viram uma mancha só)

type WolfPart = "body" | "neck" | "jaw" | "tail" | "frontU" | "frontL" | "hindU" | "hindL" | "eye";

const WOLF: Record<WolfPart, (s: Soup, side: Side) => void> = {
  body: (s) => {
    s.box([0, 0.02, -0.3], [0.22, 0.5, 0.46], FUR, { tx: 1.3 }); // peito fundo, ombro largo
    s.box([0, 0.22, -0.3], [0.2, 0.1, 0.4], FUR_D, { tx: 1.1 }); // cernelha: o ponto mais alto do dorso
    s.box([0, 0.0, 0.1], [0.2, 0.38, 0.36], FUR); // cintura fina
    s.box([0, 0.0, 0.42], [0.27, 0.44, 0.34], FUR); // garupa
    s.box([0, 0.2, 0.2], [0.15, 0.05, 0.6], 0.22); // sela escura no lombo
    s.box([0, -0.235, -0.15], [0.2, 0.04, 0.5], 0.7); // barriga clara
  },
  neck: (s) => {
    s.bar([0, 0.0, 0.14], [0, SKULL_Y, -0.2], 0.24, 0.26, FUR, { end: 0.8 }); // pescoço grosso, descendo
    // gola eriçada: espinhos em arco atrás e embaixo da cabeça (nenhum sobe acima do crânio: as orelhas ficam sozinhas)
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) / 8) * TAU;
      const cx = Math.cos(a);
      const cy = Math.sin(a);
      if (cy > 0.5) continue;
      s.bar([cx * 0.1, -0.1 + cy * 0.1, -0.06], [cx * 0.22, -0.1 + cy * 0.22, 0.12], 0.1, 0.06, i % 2 ? FUR_D : FUR, { end: 0 });
    }
    s.box([0, SKULL_Y, -0.3], [0.24, SKULL_H, 0.26], FUR); // crânio
    for (const x of [-1, 1]) s.bar([x * 0.1, -0.1, -0.28], [x * 0.22, -0.16, -0.19], 0.08, 0.05, FUR_D, { end: 0 }); // bochecha
    s.bar([0, -0.09, -0.42], [0, -0.14, -0.74], 0.13, 0.11, FUR, { end: 0.6, ref: [0, 1, 0] }); // focinho comprido
    s.box([0, -0.135, -0.74], [0.055, 0.05, 0.04], 0.08); // nariz
    s.box([0, -0.16, -0.58], [0.1, 0.02, 0.3], 0.08); // boca por dentro
    for (const x of [-1, 1]) {
      // orelha grande e pontuda, inclinada pra fora; dentro escuro
      s.bar([x * EAR_X, WOLF_SKULL_TOP - 0.03, -0.2], [x * (EAR_X + 0.04), WOLF_EAR_TIP, -0.17], 0.12, 0.05, FUR_D, { end: 0, ref: [0, 0, 1] });
      s.bar([x * EAR_X, WOLF_SKULL_TOP - 0.02, -0.22], [x * (EAR_X + 0.035), WOLF_EAR_TIP - 0.05, -0.2], 0.06, 0.02, 0.1, { end: 0, ref: [0, 0, 1] });
      for (const z of [-0.56, -0.66]) s.bar([x * 0.04, -0.165, z], [x * 0.04, -0.215, z], 0.025, 0.025, 0.95, { end: 0 }); // presa
    }
  },
  jaw: (s) => {
    s.bar([0, 0, 0], [0, -0.02, -0.27], 0.08, 0.045, 0.7, { end: 0.6, ref: [0, 1, 0] });
    for (const x of [-0.03, 0.03]) for (const z of [-0.14, -0.23]) s.bar([x, -0.01, z], [x, 0.04, z], 0.022, 0.022, 0.95, { end: 0 });
  },
  tail: (s) => {
    // cauda grossa, aponta pra trás (a pose a ergue): raiz, escova larga e ponta escura
    s.bar([0, 0, 0], [0, 0, 0.28], 0.13, 0.13, FUR, { end: 1.7, ref: [0, 1, 0] });
    s.bar([0, 0, 0.28], [0, -0.03, 0.6], 0.22, 0.22, FUR_D, { end: 0.3, ref: [0, 1, 0] });
    s.box([0, 0.1, 0.2], [0.05, 0.04, 0.3], 0.7);
  },
  frontU: (s) => {
    s.box([0, -0.04, 0], [0.15, 0.16, 0.24], FUR);
    s.bar([0, -0.02, 0], [0, -W_UP, 0], 0.14, 0.17, FUR, { end: 0.7 });
  },
  frontL: (s) => {
    s.bar([0, 0, 0], [0, -(W_LOW_PAW - 0.035), 0], 0.1, 0.11, 0.4, { end: 0.85 });
    s.box([0, -(W_LOW_PAW - 0.025), -0.04], [0.12, 0.05, 0.19], FUR_D);
  },
  hindU: (s) => {
    s.box([0, -0.06, 0], [0.18, 0.24, 0.3], FUR);
    s.bar([0, -0.02, 0], [0, -W_UP, 0], 0.16, 0.22, FUR, { end: 0.5 });
  },
  hindL: (s) => {
    s.bar([0, 0, 0], [0, -(W_LOW_PAW - 0.035), 0], 0.09, 0.1, 0.4, { end: 0.8 });
    s.box([0, -(W_LOW_PAW - 0.025), -0.04], [0.11, 0.05, 0.18], FUR_D);
  },
  eye: (s) => {
    // cone aberto de raio 1, de ponta pra frente (a junta `eyes` é escalada pela distância, e cada olho fica numa
    // junta filha a ±spread): de frente é um disco, de lado um triângulo, e por trás não existe (face única, sem
    // tampa). Lobo de costas não mostra olho; a lentilha fechada mostrava
    s.cone([0, 0, -EYE_LONG], [0, 0, 0.3], 1, 1, 8);
  },
};

// ---- montagem ----------------------------------------------------------------

type JointDef = { name: string; parent: string; pos: V; /** Giro fixo da junta (quaternião x, y, z, w): o aviso da arma deitado no eixo dela. */ quat?: readonly [number, number, number, number] };
type MeshDef = { joint: string; geo: THREE.BufferGeometry; glow: boolean; held: boolean; layer?: number; eye?: boolean };
type Joints = Record<string, THREE.Group>;

type Blueprint = {
  height: number;
  joints: JointDef[];
  meshes: MeshDef[];
  poser: (j: Joints, p: Pose) => void;
  lift?: number;
  /** false: as malhas sólidas não entram no mapa de sombra (o lobo). */
  castsShadow?: boolean;
};

const blueprints = new Map<ActorLook, Blueprint>();

const sc = (pos: V, s: V): V => [pos[0] * s[0], pos[1] * s[1], pos[2] * s[2]];

function humanBlueprint(look: Exclude<ActorLook, "lobo">): Blueprint {
  const spec = HUMANS[look];
  const { scale, body: b } = spec;
  const part = (name: PartName, side: Side = 1): ((s: Soup) => void) | null => {
    const base = (spec.override?.[name] ?? (baseParts as Partial<Record<PartName, Part>>)[name]) as Part | undefined;
    const extra = spec.extra?.[name];
    if (!base && !extra) return null;
    return (s) => {
      base?.(s, b, side);
      extra?.(s, b, side);
    };
  };
  const geo = (name: PartName, side: Side = 1): THREE.BufferGeometry | null => {
    const build = part(name, side);
    return build ? cachedGeo(`${look}.${name}.${side}`, scale, build) : null;
  };
  const sh = shoulderX(b);
  const raw: JointDef[] = [
    { name: "hips", parent: "root", pos: [0, HIP_Y, 0] },
    { name: "torso", parent: "hips", pos: [0, 0, 0] },
    { name: "head", parent: "torso", pos: [0, NECK_Y, 0] },
    { name: "shoulderR", parent: "torso", pos: [sh, TORSO_Y, 0] },
    { name: "shoulderL", parent: "torso", pos: [-sh, TORSO_Y, 0] },
    { name: "elbowR", parent: "shoulderR", pos: [0, -UPPER, 0] },
    { name: "elbowL", parent: "shoulderL", pos: [0, -UPPER, 0] },
    { name: "handR", parent: "elbowR", pos: [0, -FORE, 0] },
    { name: "handL", parent: "elbowL", pos: [0, -FORE, 0] },
    { name: "hipR", parent: "hips", pos: [HIP_X, HIP_DY, 0] },
    { name: "hipL", parent: "hips", pos: [-HIP_X, HIP_DY, 0] },
    { name: "kneeR", parent: "hipR", pos: [0, -THIGH, 0] },
    { name: "kneeL", parent: "hipL", pos: [0, -THIGH, 0] },
  ];
  const joints = raw.map((j) => ({ ...j, pos: sc(j.pos, scale) }));
  const meshes: MeshDef[] = [];
  const add = (joint: string, g: THREE.BufferGeometry | null, glow = false, held = false): void => {
    if (g) meshes.push({ joint, geo: g, glow, held });
  };
  add("hips", geo("pelvis"));
  add("torso", geo("torso"));
  add("head", geo("head"));
  for (const side of [1, -1] as const) {
    const c = side === 1 ? "R" : "L";
    add(`shoulder${c}`, geo("armU", side));
    add(`elbow${c}`, geo("armL", side));
    add(`hip${c}`, geo("legU", side));
    add(`knee${c}`, geo("legL", side));
  }
  add("handR", geo("itemR"), false, true);
  add("handL", geo("itemL"), false, true);
  add("head", geo("glowHead"), true);
  add("torso", geo("glowTorso"), true);
  add("hips", geo("glowHips"), true);
  // o aviso do golpe armado é a arma inteira em brasa: uma barra deitada no eixo da arma (do cabo à ponta, esticada
  // por TELL.long). Sem arma, um toco na mão
  const right = geo("itemR");
  const weapon = right ?? geo("itemL");
  const axis = weaponAxis(weapon);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...axis.dir));
  joints.push({ name: "tell", parent: right || !weapon ? "handR" : "handL", pos: axis.mid, quat: [q.x, q.y, q.z, q.w] });
  // prisma de seção 2 × 2 (a junta escala x e z pela distância: ver `TELL`) e comprimento da arma. Só os 4 lados (8
  // triângulos, os do losango que ele substitui) e fora do quadro quando não há golpe (`visible = false`: nem chamada de desenho)
  const tellLen = axis.len * TELL.long;
  const tellGeo = cachedGeo(`tell.${look}`, [1, 1, 1], (s) => {
    s.bar([0, -tellLen / 2, 0], [0, tellLen / 2, 0], 2, 2, 1, { end: 1, caps: false });
  });
  meshes.push({ joint: "tell", geo: tellGeo, glow: true, held: true, layer: NO_OUTLINE_LAYER });
  const rig = spec.rig;
  return { height: spec.height, joints, meshes, poser: (j, p) => poseHuman(rig, j, p, scale) };
}

function wolfBlueprint(): Blueprint {
  const scale: V = [1, 1, 1];
  const g = (name: WolfPart, side: Side = 1): THREE.BufferGeometry => cachedGeo(`lobo.${name}.${side}`, scale, (s) => WOLF[name](s, side));
  const frontY = W_UP * Math.cos(FRONT_REST[0]) + W_LOW_PAW * Math.cos(FRONT_REST[0] + FRONT_REST[1]) - BODY_Y;
  const hindY = W_UP * Math.cos(HIND_REST[0]) + W_LOW_PAW * Math.cos(HIND_REST[0] + HIND_REST[1]) - BODY_Y;
  const joints: JointDef[] = [
    { name: "body", parent: "root", pos: [0, BODY_Y, 0] },
    // (a base do pescoço desfaz o alargamento lateral do corpo: daqui pra frente só há rotação, sem cisalhamento)
    { name: "neckBase", parent: "body", pos: [0, NECK_BASE_Y, -0.48] },
    { name: "neck", parent: "neckBase", pos: [0, 0, 0] },
    { name: "jaw", parent: "neck", pos: [0, -0.17, -0.42] },
    { name: "eyes", parent: "neck", pos: [0, -0.05, -0.44] },
    { name: "eyeL", parent: "eyes", pos: [-EYE_SPREAD, 0, 0] },
    { name: "eyeR", parent: "eyes", pos: [EYE_SPREAD, 0, 0] },
    // (a base da cauda também desfaz o alargamento do corpo: a cauda gira em x e em y, e escala não uniforme no pai com
    // rotação nos dois eixos no filho é cisalhamento; rodada 17)
    { name: "tailBase", parent: "body", pos: [0, 0.14, 0.56] },
    { name: "tail", parent: "tailBase", pos: [0, 0, 0] },
    { name: "legFL", parent: "body", pos: [-FRONT_X, frontY, FRONT_Z] },
    { name: "legFR", parent: "body", pos: [FRONT_X, frontY, FRONT_Z] },
    { name: "legHL", parent: "body", pos: [-HIND_X, hindY, HIND_Z] },
    { name: "legHR", parent: "body", pos: [HIND_X, hindY, HIND_Z] },
    { name: "kneeFL", parent: "legFL", pos: [0, -W_UP, 0] },
    { name: "kneeFR", parent: "legFR", pos: [0, -W_UP, 0] },
    { name: "kneeHL", parent: "legHL", pos: [0, -W_UP, 0] },
    { name: "kneeHR", parent: "legHR", pos: [0, -W_UP, 0] },
  ];
  const meshes: MeshDef[] = [
    { joint: "body", geo: g("body"), glow: false, held: false },
    { joint: "neck", geo: g("neck"), glow: false, held: false },
    { joint: "jaw", geo: g("jaw"), glow: false, held: false },
    { joint: "tail", geo: g("tail"), glow: false, held: false },
    // olhos em acento: fora do contorno, na camada do que brilha
    { joint: "eyeL", geo: g("eye"), glow: true, held: false, layer: NO_OUTLINE_LAYER, eye: true },
    { joint: "eyeR", geo: g("eye"), glow: true, held: false, layer: NO_OUTLINE_LAYER, eye: true },
  ];
  for (const leg of ["FL", "FR", "HL", "HR"]) {
    meshes.push({ joint: `leg${leg}`, geo: g(leg[0] === "F" ? "frontU" : "hindU"), glow: false, held: false });
    meshes.push({ joint: `knee${leg}`, geo: g(leg[0] === "F" ? "frontL" : "hindL"), glow: false, held: false });
  }
  return { height: 1.1, joints, meshes, poser: poseWolf, castsShadow: false };
}

function blueprint(look: ActorLook): Blueprint {
  let bp = blueprints.get(look);
  if (!bp) {
    bp = look === "lobo" ? wolfBlueprint() : humanBlueprint(look);
    blueprints.set(look, bp);
  }
  return bp;
}

// ---- pose das pessoas ---------------------------------------------------------

/** Peso do dobrar do corpo ao cair: suaviza o `dead` do jogo. */
const fall = (dead: number): number => ss(dead);

function poseHuman(rig: Rig, j: Joints, p: Pose, scale: V): void {
  // fora do golpe o aviso fica `visible = false` (o renderer pula a junta inteira: nenhuma chamada de desenho em
  // nenhum passe) e a escala 0 tira a barra da medida da caixa do corpo caído
  const tell = p.armed > 0.5 && p.dead < 0.5;
  j.tell.visible = tell;
  if (tell) {
    const r = accentRadius(p.dist, TELL.min, TELL.k, TELL.max);
    j.tell.scale.set(r, 1, r);
  } else j.tell.scale.setScalar(0);
  const d = fall(p.dead);
  const k = 1 - d;
  const mv = clamp01(p.moving) * k;
  const a = ss(clamp01(p.attack) * k);
  const talk = clamp01(p.talk) * k;
  const hurt = clamp01(p.hurt) * k;
  const phase = (p.stride / rig.stride) * TAU;
  const sn = Math.sin(phase);
  const cs = Math.cos(phase);
  const breath = Math.sin(p.time * 1.7);
  const heavy = rig.heavy;
  const sy = scale[1];
  const sx = scale[0];

  // o arqueiro fica firme (o arco acompanha o tronco); os outros recuam e investem
  const melee = rig.attack === "bow" ? 0 : 1;
  const wind = ss(a / 0.6) * melee;
  const lunge = ss((a - 0.6) / 0.4) * melee;

  // quadril: balanço vertical do passo, agachada no golpe, balanço lento dos pesados
  // com as pernas abertas o quadril desce, senão os pés saem do chão
  const drop = (THIGH + 0.44) * 0.62 * (1 - Math.cos(rig.amp * sn)) * mv;
  const bob = mv * (0.012 + 0.02 * heavy) * Math.cos(2 * phase);
  j.hips.position.y = (HIP_Y - drop + bob - 0.05 * a - 0.015 * hurt) * sy;
  j.hips.position.x = (mv * sn * 0.03 * heavy + Math.sin(p.time * 0.7) * 0.015 * heavy * k) * sx;
  j.hips.rotation.y = -0.06 * sn * mv;
  j.hips.position.z = -0.12 * lunge * scale[2];

  // tronco
  const lean = (rig.lean + rig.leanMove * mv) * k;
  j.torso.rotation.x = -lean + 0.012 * breath + hurt * 0.32 + 0.12 * wind - 0.4 * lunge;
  j.torso.rotation.y = 0.12 * sn * mv;
  j.torso.rotation.z = Math.sin(p.time * 0.9) * 0.03 * heavy * k - 0.04 * sn * heavy * mv;

  // cabeça
  const headTalk = talk * 0.06 * Math.sin(p.time * 8);
  j.head.rotation.x = (rig.headUp ?? rig.lean * 0.5) * k + 0.2 * hurt + headTalk + 0.03 * breath;
  j.head.rotation.y = 0.05 * Math.sin(p.time * 0.5 + 1) * (1 - mv) + talk * 0.08 * Math.sin(p.time * 3.3);
  j.head.rotation.z = 0;

  // pernas: pares alternados; o joelho dobra quando a perna vai pra frente
  const A = rig.amp * mv;
  const kneeFwd = (c: number): number => -(0.1 + 1.1 * rig.amp * Math.max(0, c)) * mv;
  j.hipR.rotation.set(A * sn + 0.25 * a, 0, 0.12 * d);
  j.hipL.rotation.set(-A * sn - 0.2 * a, 0, -0.12 * d);
  j.kneeR.rotation.set(kneeFwd(cs) - 0.3 * d - 0.3 * a, 0, 0);
  j.kneeL.rotation.set(kneeFwd(-cs) - 0.3 * d, 0, 0);

  // braços: repouso + passo (opostos às pernas) → ataque → fala → dor → caído
  const S = rig.armSwing * mv;
  const swingE = 0.3 * S;
  const R: ArmPose = { x: rig.restR.x - sn * S * rig.swingR, z: rig.restR.z, e: rig.restR.e + swingE * rig.swingR };
  const L: ArmPose = { x: rig.restL.x + sn * S * rig.swingL, z: rig.restL.z, e: rig.restL.e + swingE * rig.swingL };
  const blend = (arm_: ArmPose, tx: number, tz: number, te: number, t: number): void => {
    arm_.x = lerp(arm_.x, tx, t);
    arm_.z = lerp(arm_.z, tz, t);
    arm_.e = lerp(arm_.e, te, t);
  };
  if (rig.attack === "one") {
    blend(R, 2.5, 0.12, 0.5, a);
    blend(L, L.x - 0.4, L.z, L.e, a);
  } else if (rig.attack === "two") {
    blend(R, 2.35, rig.restR.z, 0.55, a);
    blend(L, 2.35, rig.restL.z, 0.55, a);
  } else {
    blend(L, 1.55, 0.05, 0.08, a);
    blend(R, 1.3, 0.45, 2.4, a);
  }
  if (talk > 0) {
    const g = rig.gesture === 1 ? R : L;
    const w = ss(talk);
    blend(g, 1.0 + 0.25 * Math.sin(p.time * 7), 0.25, 1.1 + 0.3 * Math.sin(p.time * 7 + 1.2), w);
  }
  for (const arm_ of [R, L]) {
    arm_.x -= 0.35 * hurt;
    blend(arm_, 0.15, arm_.z + 0.5, 0.15, d); // caído: braços soltos ao longo do corpo
  }
  j.shoulderR.rotation.set(R.x, 0, R.z);
  j.shoulderL.rotation.set(L.x, 0, -L.z);
  j.elbowR.rotation.set(R.e, 0, 0);
  j.elbowL.rotation.set(L.e, 0, 0);
  const handFrame = (h: readonly [number, number] | undefined, arm_: ArmPose): number =>
    h ? lerp(h[0], h[1], a) * k - (arm_.x + arm_.e) : 0;
  j.handR.rotation.x = handFrame(rig.handR, R);
  j.handL.rotation.x = handFrame(rig.handL, L);

  // corpo todo: cai de costas sobre os pés
  j.root.rotation.set(Math.PI / 2 * d, 0, 0);
}

// ---- pose do lobo -------------------------------------------------------------

function poseWolf(j: Joints, p: Pose): void {
  const d = fall(p.dead);
  const k = 1 - d;
  const mv = clamp01(p.moving) * k;
  const a = clamp01(p.attack) * k;
  const hurt = clamp01(p.hurt) * k;
  const phase = (p.stride / 1.2) * TAU;
  const sn = Math.sin(phase);
  const cs = Math.cos(phase);
  const breath = Math.sin(p.time * 2.2);
  const c = ss(a / 0.6); // agacha
  const l = ss((a - 0.6) / 0.4); // bote
  const open = ss((a - 0.55) / 0.45);

  // ao longe (rampa do alargamento do corpo) o desenho exagera cabeça, patas e cauda: ver `WOLF_FAR`
  const far = Math.min(1, Math.max(0, (Math.max(1, p.wide) - 1) / (WOLF_WIDE.k - 1)));
  const legK = 1 + (WOLF_FAR.leg - 1) * far;
  j.body.position.set(0, BODY_Y + LEG_REACH * (legK - 1) + 0.03 * mv * Math.cos(2 * phase) + 0.006 * breath * k - 0.25 * c * (1 - l) - 0.03 * l, -0.45 * l - 0.05 * hurt);
  j.body.rotation.set(-0.03 * Math.sin(2 * phase) * mv - 0.12 * c + 0.3 * l + 0.25 * hurt, 0.06 * sn * mv, 0);

  // espreitando, o corpo gira de lado (`flank`) e só a cabeça segue o alvo (`look` em relação ao corpo antes do giro)
  const head = Math.min(WOLF_HEAD_TURN, Math.max(-WOLF_HEAD_TURN, p.look - p.flank)) * k;
  j.neck.rotation.set(
    -0.05 * Math.sin(2 * phase) * mv - 0.1 * c + 0.25 * l + 0.3 * hurt + 0.03 * Math.sin(p.time * 1.1) * k - WOLF_FAR.drop * far * k,
    0.12 * Math.sin(p.time * 0.6) * (1 - mv) * (1 - a) * k - 0.06 * sn * mv + head,
    0,
  );
  j.jaw.rotation.set(-0.65 * open - 0.5 * hurt - 0.25 * d, 0, 0);
  // cauda erguida (aparece de frente, acima do dorso): sobe um pouco mais correndo, cai no bote e na morte
  j.neckBase.position.y = NECK_BASE_Y + WOLF_FAR.lift * far * k;
  j.tail.scale.setScalar(1 + (WOLF_FAR.tail - 1) * far);
  j.tail.rotation.set(-0.35 + 0.4 * l - 0.1 * mv + 0.9 * d, 0.2 * Math.sin(p.time * 1.3) * (1 - 0.5 * mv) + 0.15 * sn * mv, 0);

  // olhos em acento: crescem com a distância à câmera; apagam no corpo caído
  const eyeFar = p.dist > 0 ? ramp(EYE_FAR.from, EYE_FAR.to, p.dist) : 0;
  const eyeR = (p.dist > 0 ? accentRadius(p.dist, EYE_MIN, EYE_K + (EYE_FAR.k - EYE_K) * eyeFar, EYE_MAX) : EYE_BASE) * (1 + 0.25 * a + TELL.eye * (p.armed > 0.5 ? 1 : 0));
  // o corpo alarga de longe NO EIXO DELE (escala na junta do corpo, que não gira em y com o flanco: a escala no
  // grupo, com a raiz girando lá dentro, cisalhava o lobo que espreita de lado). Pescoço, cabeça e olhos não
  // alargam: a base do pescoço desfaz a escala, e dali pra frente as juntas só giram
  const wide = Math.max(1, p.wide);
  j.body.scale.set(wide, 1, 1);
  j.neckBase.scale.set(1 / wide, 1, 1);
  j.tailBase.scale.set(1 / wide, 1, 1);
  const headK = 1 + HEAD_FAR * Math.min(1, (wide - 1) / (WOLF_WIDE.k - 1));
  j.neck.scale.setScalar(headK);
  j.eyes.scale.setScalar(eyeR / headK);
  const eyeGap = EYE_SPREAD + (EYE_FAR.spread - EYE_SPREAD) * eyeFar;
  j.eyeL.position.x = -eyeGap;
  j.eyeR.position.x = eyeGap;
  j.eyes.visible = p.dead < 0.5;
  // de longe o par de olhos é um signo, não anatomia: vira pra quem olha (ver `eyeTurn`)
  j.eyes.rotation.set(0, p.eyeTurn, 0);

  const f = 0.55 * mv;
  const h = 0.5 * mv;
  const crouch = c * (1 - l);
  const frontU = (s: number): number => FRONT_REST[0] + s * f + 1.1 * crouch + 1.4 * l + 0.25 * d;
  const frontL = (cc: number): number => FRONT_REST[1] - 0.6 * mv * Math.max(0, cc) - 1.6 * crouch - 0.25 * l;
  const hindU = (s: number): number => HIND_REST[0] + s * h + 0.85 * crouch - 1.3 * l;
  const hindL = (cc: number): number => HIND_REST[1] - 0.5 * mv * Math.max(0, cc) - 0.9 * crouch + 0.55 * l;
  // pares diagonais: dianteira esquerda com traseira direita
  // caído, as patas se juntam ao corpo (o bicho deitado não pode ficar mais alto que 45% da altura)
  const sq = 1 - 0.5 * d;
  const spread = WOLF_FAR.spread * far;
  const lowZ = 1 + (WOLF_FAR.lowerZ - 1) * far;
  for (const leg of ["FL", "FR", "HL", "HR"]) {
    j[`leg${leg}`].scale.set(1, legK, legK);
    j[`knee${leg}`].scale.set(1, 1, lowZ);
  }
  j.legFL.position.z = j.legFR.position.z = FRONT_Z - spread;
  j.legHL.position.z = j.legHR.position.z = HIND_Z + spread;
  j.legFL.position.x = -FRONT_X * sq;
  j.legFR.position.x = FRONT_X * sq;
  j.legHL.position.x = -HIND_X * sq;
  j.legHR.position.x = HIND_X * sq;
  j.legFL.rotation.x = frontU(sn);
  j.kneeFL.rotation.x = frontL(cs);
  j.legHR.rotation.x = hindU(sn);
  j.kneeHR.rotation.x = hindL(cs);
  j.legFR.rotation.x = frontU(-sn);
  j.kneeFR.rotation.x = frontL(-cs);
  j.legHL.rotation.x = hindU(-sn);
  j.kneeHL.rotation.x = hindL(-cs);

  // rola de lado
  j.root.rotation.set(0, p.flank * k, (Math.PI / 2) * d);
}

// ---- o modelo ------------------------------------------------------------------

export class ActorModel {
  readonly group = new THREE.Group();
  readonly look: ActorLook;
  readonly height: number;
  /** Juntas por nome (hips, torso, head, handR… / body, neck, jaw, tail…). Só pra ler transformações. */
  readonly joints: Readonly<Record<string, THREE.Group>>;
  private readonly bp: Blueprint;
  private readonly root: THREE.Group;
  private readonly all: Joints;

  constructor(look: ActorLook) {
    this.look = look;
    const bp = blueprint(look);
    this.bp = bp;
    this.height = bp.height;
    const root = new THREE.Group();
    root.name = "root";
    this.root = root;
    this.group.name = `actor:${look}`;
    this.group.add(root);
    const all: Joints = { root };
    for (const jd of bp.joints) {
      const g = new THREE.Group();
      g.name = jd.name;
      g.position.set(jd.pos[0], jd.pos[1], jd.pos[2]);
      if (jd.quat) g.quaternion.set(jd.quat[0], jd.quat[1], jd.quat[2], jd.quat[3]);
      all[jd.parent].add(g);
      all[jd.name] = g;
    }
    this.all = all;
    for (const md of bp.meshes) {
      const m = new THREE.Mesh(md.geo, md.eye ? EYE_GLOW : md.glow ? GLOW : SOLID);
      m.castShadow = !md.glow && bp.castsShadow !== false;
      m.receiveShadow = !md.glow;
      if (md.layer !== undefined) m.layers.set(md.layer);
      m.userData.held = md.held;
      // marca de figura no passe de geometria: o filtro abre um aro de papel em volta dela
      m.userData.geoMaterial = FIGURE_GEO_MATERIAL;
      all[md.joint].add(m);
    }
    this.joints = all;
    if (bp.lift === undefined) bp.lift = this.measureLift();
    this.pose(REST);
  }

  /** Só mexe nas transformações das juntas: sem alocar geometria. */
  pose(p: Pose): void {
    this.bp.poser(this.all, p);
    this.root.position.y = (this.bp.lift ?? 0) * fall(p.dead);
  }

  /** Quanto levantar o corpo caído pra nada afundar no chão. */
  private measureLift(): number {
    this.pose({ ...REST, dead: 1 });
    this.group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.group, true);
    this.root.position.y = 0;
    return Math.max(0, -box.min.y);
  }

  /** Tira o modelo da cena. A geometria é compartilhada (cache), então não é descartada aqui. */
  dispose(): void {
    this.group.removeFromParent();
    this.group.clear();
  }
}
