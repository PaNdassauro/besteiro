import * as THREE from "three";
import type { Structure, StructureKind } from "../lib/world/types";

/** Peças de uma construção: o sólido (cinza por vértice) e, às vezes, o que brilha (fogo, brasa, vela). */
export type ModelParts = { solid: THREE.BufferGeometry; glow: THREE.BufferGeometry | null };

/** Tamanho padrão (w, d, h) de cada tipo, pra quem monta o mapa. */
export const STRUCTURE_SIZE: Record<StructureKind, { w: number; d: number; h: number }> = {
  house: { w: 7, d: 9, h: 6 },
  longhouse: { w: 10, d: 18, h: 8 },
  forge: { w: 8, d: 8, h: 5 },
  mill: { w: 8, d: 8, h: 10 },
  palisade: { w: 8, d: 1, h: 4 },
  gate: { w: 8, d: 3, h: 6 },
  tower: { w: 7, d: 7, h: 18 },
  ruinWall: { w: 10, d: 2, h: 5 },
  ruinTower: { w: 8, d: 8, h: 12 },
  standingStone: { w: 1.6, d: 1, h: 4.5 },
  barrow: { w: 14, d: 18, h: 6 },
  mineEntrance: { w: 6, d: 4, h: 5 },
  tent: { w: 4, d: 5, h: 2.6 },
  campfire: { w: 1.6, d: 1.6, h: 0.8 },
  rack: { w: 3, d: 1, h: 2 },
  well: { w: 2.5, d: 2.5, h: 3 },
  cart: { w: 2, d: 3.5, h: 1.6 },
  signpost: { w: 1, d: 1, h: 2.6 },
  bridge: { w: 5, d: 16, h: 1.5 },
  dock: { w: 4, d: 10, h: 1 },
  fence: { w: 6, d: 0.3, h: 1.3 },
  shrine: { w: 2.5, d: 2.5, h: 3.2 },
  pillar: { w: 3, d: 3, h: 10 },
  brazier: { w: 1, d: 1, h: 1.6 },
  crates: { w: 2, d: 2, h: 1.6 },
  grave: { w: 2.4, d: 3.4, h: 1.6 },
  cairn: { w: 2.2, d: 2.2, h: 2.5 },
  hut: { w: 4.5, d: 4.5, h: 3.8 },
  wreck: { w: 3.6, d: 4.2, h: 1.8 },
  gallows: { w: 3.2, d: 2, h: 5 },
  runestone: { w: 2, d: 1.2, h: 4.6 },
  boat: { w: 2.2, d: 5, h: 1.3 },
  slag: { w: 6, d: 5, h: 2.8 },
  rails: { w: 2.4, d: 10, h: 1.2 },
  hides: { w: 4.5, d: 1.6, h: 2.4 },
  beacon: { w: 2.2, d: 2.2, h: 12 },
  chest: { w: 1.2, d: 0.8, h: 0.8 },
  banner: { w: 2.4, d: 1.2, h: 6 },
  statue: { w: 1.6, d: 1.6, h: 4 },
  herb: { w: 1, d: 1, h: 0.6 },
  bones: { w: 1.3, d: 2.6, h: 0.4 },
  den: { w: 2.2, d: 2.2, h: 0.9 },
};

// ---- aleatório e tons ----------------------------------------------------------------------

type Range = readonly [number, number];
export type V3 = readonly [number, number, number];

type Rng = {
  f: () => number;
  r: (a: number, b: number) => number;
  i: (a: number, b: number) => number;
  t: (range: Range) => number;
  chance: (p: number) => boolean;
};

/** mulberry32: determinístico, sem Math.random. */
function makeRng(seed: number): Rng {
  let a = (Math.floor(seed) | 0) ^ 0x9e3779b9;
  const f = (): number => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const r = (lo: number, hi: number): number => lo + (hi - lo) * f();
  return {
    f,
    r,
    i: (lo, hi) => Math.floor(r(lo, hi + 1 - 1e-9)),
    t: (range) => r(range[0], range[1]),
    chance: (p) => f() < p,
  };
}

const STONE: Range = [0.55, 0.7];
const STONE_DARK: Range = [0.4, 0.55];
const TIMBER: Range = [0.22, 0.3];
const PLANK: Range = [0.45, 0.55];
const DAUB: Range = [0.82, 0.89];
const THATCH: Range = [0.6, 0.7];
const IRON: Range = [0.13, 0.18];
const HOLE = 0.05;
const PI = Math.PI;

// ---- construtor de triângulos ---------------------------------------------------------------

/** Faces que uma caixa/cilindro não precisa desenhar (escondidas ou nunca vistas). */
export const BOT = 1;
export const TOP = 2;
export const BACK = 4; // -z local
export const FRONT = 8; // +z local
const LEFT = 16; // -x local
const RIGHT = 32; // +x local

type Opts = { rx?: number; ry?: number; rz?: number; skip?: number };

function mat(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, "YXZ"));
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1));
}

const AXIS_Z = new THREE.Vector3(0, 0, 1);

/**
 * Acumula triângulos coloridos (cinza por vértice) num espaço local com pilha de transformações.
 * Âncora das primitivas: (x, y, z) é o centro da base; giros (rx, ry, rz) são em torno do centro da peça.
 */
export class Builder {
  readonly pos: number[] = [];
  readonly col: number[] = [];
  private cur = new THREE.Matrix4();
  private readonly va = new THREE.Vector3();
  private readonly vb = new THREE.Vector3();
  private readonly vc = new THREE.Vector3();
  private readonly vn = new THREE.Vector3();
  private readonly vt = new THREE.Vector3();
  private readonly vo = new THREE.Vector3();

  get triCount(): number {
    return this.pos.length / 9;
  }

  private run(m: THREE.Matrix4, fn: () => void): void {
    const prev = this.cur;
    this.cur = prev.clone().multiply(m);
    fn();
    this.cur = prev;
  }

  /** Executa `fn` num sub-espaço transladado e girado em y (frente local = +z). */
  at(x: number, y: number, z: number, ry: number, fn: () => void): void {
    this.run(mat(x, y, z, 0, ry, 0), fn);
  }

  /** Sub-espaço com giro completo (inclinar um conjunto em torno da base). */
  frame(x: number, y: number, z: number, rx: number, ry: number, rz: number, fn: () => void): void {
    this.run(mat(x, y, z, rx, ry, rz), fn);
  }

  /** Triângulo; `out` (direção aproximada pra fora) corrige o sentido do enrolamento. */
  tri(a: V3, b: V3, c: V3, tone: number, out?: V3): void {
    this.va.set(a[0], a[1], a[2]).applyMatrix4(this.cur);
    this.vb.set(b[0], b[1], b[2]).applyMatrix4(this.cur);
    this.vc.set(c[0], c[1], c[2]).applyMatrix4(this.cur);
    this.vn.subVectors(this.vb, this.va).cross(this.vt.subVectors(this.vc, this.va));
    if (this.vn.lengthSq() < 1e-12) return;
    let { vb, vc } = this;
    if (out) {
      this.vo.set(out[0], out[1], out[2]).transformDirection(this.cur);
      if (this.vn.dot(this.vo) < 0) [vb, vc] = [vc, vb];
    }
    for (const v of [this.va, vb, vc]) {
      this.pos.push(v.x, v.y, v.z);
      this.col.push(tone, tone, tone);
    }
  }

  quad(a: V3, b: V3, c: V3, d: V3, tone: number, out?: V3): void {
    this.tri(a, b, c, tone, out);
    this.tri(a, c, d, tone, out);
  }

  /** Quadrilátero fino visto dos dois lados (couro, tecido). */
  quad2(a: V3, b: V3, c: V3, d: V3, tone: number): void {
    this.quad(a, b, c, d, tone);
    this.quad(a, d, c, b, tone);
  }

  private solid(wb: number, db: number, wt: number, dt: number, h: number, tone: number, skip: number): void {
    const y0 = -h / 2;
    const y1 = h / 2;
    const b = (sx: number, sz: number): V3 => [(sx * wb) / 2, y0, (sz * db) / 2];
    const t = (sx: number, sz: number): V3 => [(sx * wt) / 2, y1, (sz * dt) / 2];
    if (!(skip & FRONT)) this.quad(b(-1, 1), b(1, 1), t(1, 1), t(-1, 1), tone);
    if (!(skip & BACK)) this.quad(b(1, -1), b(-1, -1), t(-1, -1), t(1, -1), tone);
    if (!(skip & RIGHT)) this.quad(b(1, 1), b(1, -1), t(1, -1), t(1, 1), tone);
    if (!(skip & LEFT)) this.quad(b(-1, -1), b(-1, 1), t(-1, 1), t(-1, -1), tone);
    if (!(skip & TOP)) this.quad(t(-1, 1), t(1, 1), t(1, -1), t(-1, -1), tone);
    if (!(skip & BOT)) this.quad(b(-1, -1), b(1, -1), b(1, 1), b(-1, 1), tone);
  }

  /** Tronco de pirâmide: base wb×db embaixo, wt×dt em cima, altura h. */
  prism(wb: number, db: number, wt: number, dt: number, h: number, x: number, y: number, z: number, tone: number, o: Opts = {}): void {
    this.run(mat(x, y + h / 2, z, o.rx, o.ry, o.rz), () => this.solid(wb, db, wt, dt, h, tone, o.skip ?? 0));
  }

  box(w: number, h: number, d: number, x: number, y: number, z: number, tone: number, o: Opts = {}): void {
    this.prism(w, d, w, d, h, x, y, z, tone, o);
  }

  /** Barra de seção quadrada entre dois pontos. */
  bar(a: V3, b: V3, thick: number, tone: number, skip = 0): void {
    const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = dir.length();
    if (len < 1e-6) return;
    const q = new THREE.Quaternion().setFromUnitVectors(AXIS_Z, dir.normalize());
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2),
      q,
      new THREE.Vector3(1, 1, 1),
    );
    this.run(m, () => this.solid(thick, len, thick, len, thick, tone, skip));
  }

  /** Cilindro / cone (rt = 0) / tronco de cone, com `seg` lados. */
  cyl(rb: number, rt: number, h: number, seg: number, x: number, y: number, z: number, tone: number, o: Opts = {}): void {
    const skip = o.skip ?? 0;
    this.run(mat(x, y + h / 2, z, o.rx, o.ry, o.rz), () => {
      const y0 = -h / 2;
      const y1 = h / 2;
      const ring = (rad: number, yy: number, k: number): V3 => {
        const an = (2 * PI * k) / seg;
        return [rad * Math.cos(an), yy, rad * Math.sin(an)];
      };
      for (let k = 0; k < seg; k++) {
        const b0 = ring(rb, y0, k);
        const b1 = ring(rb, y0, k + 1);
        if (rt > 1e-4) {
          const t0 = ring(rt, y1, k);
          const t1 = ring(rt, y1, k + 1);
          this.quad(b1, b0, t0, t1, tone);
          if (!(skip & TOP)) this.tri([0, y1, 0], t1, t0, tone);
        } else {
          this.tri(b1, b0, [0, y1, 0], tone);
        }
        if (!(skip & BOT) && rb > 1e-4) this.tri([0, y0, 0], b0, b1, tone);
      }
    });
  }

  /** Pedra bruta: tronco irregular com giro aleatório. */
  chunk(r: Rng, size: number, x: number, y: number, z: number, tone: number, tilt = 0.35): void {
    const wb = size * r.r(0.8, 1.25);
    const db = size * r.r(0.8, 1.25);
    this.prism(wb, db, wb * r.r(0.5, 0.85), db * r.r(0.5, 0.85), size * r.r(0.55, 0.95), x, y, z, tone, {
      rx: r.r(-tilt, tilt),
      ry: r.r(0, PI),
      rz: r.r(-tilt, tilt),
    });
  }

  build(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    geo.computeVertexNormals();
    return geo;
  }
}

// ---- alvenaria -----------------------------------------------------------------------------

type Hole = readonly [number, number, number, number]; // x0, x1, y0, y1

type CourseOpts = {
  len: number;
  y0: number;
  rows: number;
  rowH: number;
  thick: number;
  minL: number;
  maxL: number;
  tone: Range;
  jit: number;
  both?: boolean; // relevo nas duas faces (muro que se vê dos dois lados)
  holes?: readonly Hole[];
  top?: (x: number) => number; // altura máxima do muro em x (ruínas)
};

function cutSeg(a: number, b: number, x0: number, x1: number): [number, number][] {
  if (x1 <= a || x0 >= b) return [[a, b]];
  const out: [number, number][] = [];
  if (x0 > a) out.push([a, x0]);
  if (x1 < b) out.push([x1, b]);
  return out;
}

/**
 * Fiadas de pedra num muro ao longo de x (centrado), frente em z = 0 e espessura pra -z.
 * Blocos de tamanho variado, juntas deslocadas, relevo na frente.
 */
function courses(m: Builder, r: Rng, o: CourseOpts): void {
  for (let k = 0; k < o.rows; k++) {
    const ya = o.y0 + k * o.rowH;
    const yb = ya + o.rowH;
    let segs: [number, number][] = [[-o.len / 2, o.len / 2]];
    for (const [x0, x1, y0, y1] of o.holes ?? []) {
      if (y0 < yb - 1e-6 && y1 > ya + 1e-6) segs = segs.flatMap(([a, b]) => cutSeg(a, b, x0, x1));
    }
    for (const [a, b] of segs) {
      let x = a;
      let first = true;
      while (b - x > 0.05) {
        let l = first ? r.r(0.3, 1) * o.maxL : r.r(o.minL, o.maxL);
        first = false;
        if (b - (x + l) < o.minL * 0.6) l = b - x;
        const xc = x + l / 2;
        x += l;
        let hh = o.rowH;
        if (o.top) {
          hh = Math.min(o.rowH, o.top(xc) - ya);
          if (hh < 0.18) continue;
        }
        const j1 = r.r(0.015, o.jit);
        const j2 = o.both ? r.r(0.015, o.jit) : 0;
        m.box(l, hh, o.thick + j1 + j2, xc, ya, (j1 - o.thick - j2) / 2, r.t(o.tone), {
          skip: (o.both ? 0 : BACK) | (k === 0 ? BOT : 0),
        });
      }
    }
  }
}

type RingOpts = {
  n: number;
  cx: number;
  cz: number;
  y0: number;
  rows: number;
  rowH: number;
  radius: (k: number) => number; // raio circunscrito da fiada k
  thick: number;
  tone: Range;
  jit: number;
  stagger: boolean; // fiadas ímpares giradas meia face
  split?: number; // blocos por face
  hollow?: boolean; // vê-se por dentro: relevo nas duas faces
  top?: (k: number, side: number, j: number) => number;
};

/** Torre poligonal em fiadas: cada face é um bloco achatado, fiadas alternadas giram meia face. */
function ringRows(m: Builder, r: Rng, o: RingOpts): void {
  const split = o.split ?? 1;
  for (let k = 0; k < o.rows; k++) {
    const R = o.radius(k);
    const a = R * Math.cos(PI / o.n);
    const L = 2 * R * Math.sin(PI / o.n);
    const ph = o.stagger && k % 2 ? PI / o.n : 0;
    const ya = o.y0 + k * o.rowH;
    for (let i = 0; i < o.n; i++) {
      const phi = ph + (2 * PI * i) / o.n;
      for (let j = 0; j < split; j++) {
        let hh = o.rowH;
        if (o.top) {
          hh = Math.min(o.rowH, o.top(k, i, j) - ya);
          if (hh < 0.18) continue;
        }
        const j1 = r.r(0.015, o.jit);
        const j2 = o.hollow ? r.r(0.015, o.jit) : 0;
        const seg = L / split;
        const xc = -L / 2 + seg * (j + 0.5);
        m.at(o.cx, ya, o.cz, phi, () =>
          m.box(seg + 0.02, hh, o.thick + j1 + j2, xc, 0, a + (j1 - o.thick - j2) / 2, r.t(o.tone), {
            skip: (o.hollow ? 0 : BACK) | (k === 0 ? BOT : 0),
          }),
        );
      }
    }
  }
}

/** Alicerce de pedra e madeira até `depth` abaixo do chão: miolo + duas fiadas de blocos grandes. */
function footing(m: Builder, r: Rng, w: number, d: number, depth = 2.5): void {
  m.box(w - 0.5, depth, d - 0.5, 0, -depth, 0, 0.4, { skip: TOP | BOT });
  const side = (len: number): void =>
    courses(m, r, { len, y0: -depth, rows: 2, rowH: depth / 2, thick: 0.6, minL: 1.8, maxL: 3.2, tone: STONE_DARK, jit: 0.06 });
  m.at(0, 0, d / 2, 0, () => side(w));
  m.at(0, 0, -d / 2, PI, () => side(w));
  m.at(w / 2, 0, 0, PI / 2, () => side(Math.max(0.5, d - 1.2)));
  m.at(-w / 2, 0, 0, -PI / 2, () => side(Math.max(0.5, d - 1.2)));
}

function ringFooting(m: Builder, r: Rng, R: number, n: number, depth = 2.5): void {
  m.cyl(R * 0.9, R * 0.9, depth, n, 0, -depth, 0, 0.4, { skip: TOP | BOT });
  ringRows(m, r, {
    n,
    cx: 0,
    cz: 0,
    y0: -depth,
    rows: 2,
    rowH: depth / 2,
    radius: () => R,
    thick: 0.7,
    tone: STONE_DARK,
    jit: 0.06,
    stagger: true,
  });
}

/** Moldura de porta: ombreiras, verga e folha escura, com a face do muro em z = `z`. */
function doorway(m: Builder, r: Rng, w: number, hgt: number, z: number): void {
  m.box(0.24, hgt, 0.4, -w / 2 - 0.12, 0, z - 0.08, r.t(TIMBER));
  m.box(0.24, hgt, 0.4, w / 2 + 0.12, 0, z - 0.08, r.t(TIMBER));
  m.box(w + 0.7, 0.28, 0.44, 0, hgt, z - 0.08, r.t(TIMBER));
  m.box(w, hgt, 0.08, 0, 0, z - 0.12, 0.17);
  for (const fx of [-w / 4, w / 4]) m.box(0.05, hgt - 0.1, 0.04, fx, 0.05, z - 0.07, 0.3);
  for (const fy of [0.35, hgt - 0.45]) m.box(w - 0.1, 0.1, 0.05, 0, fy, z - 0.07, r.t(IRON));
}

// ---- casas de madeira ----------------------------------------------------------------------

type Opening = { x: number; w: number; y0: number; y1: number; kind: "window" | "door" };

/**
 * Parede enxaimel ao longo de x (centrada), face do reboco em z = 0, espessura 0.3 pra -z:
 * reboco claro entre vigas escuras, baldrame, travessa, escoras e vãos com moldura e fundo escuro.
 */
function timberWall(m: Builder, r: Rng, o: { len: number; y0: number; y1: number; openings: readonly Opening[]; braceP: number }): void {
  const H = o.y1 - o.y0;
  const hl = o.len / 2;
  const ops = [...o.openings].sort((a, b) => a.x - b.x);
  const ymid = o.y0 + H * 0.5;
  m.box(o.len, 0.26, 0.44, 0, o.y1 - 0.26, -0.12, r.t(TIMBER), { skip: TOP });
  const spans: { a: number; b: number; edgeA: boolean; edgeB: boolean }[] = [];
  let x = -hl;
  let edgeA = false;
  for (const op of ops) {
    spans.push({ a: x, b: op.x - op.w / 2, edgeA, edgeB: true });
    x = op.x + op.w / 2;
    edgeA = true;
  }
  spans.push({ a: x, b: hl, edgeA, edgeB: false });
  for (const sp of spans) {
    const W = sp.b - sp.a;
    if (W < 0.15) continue;
    const cx = (sp.a + sp.b) / 2;
    m.box(W, H, 0.3, cx, o.y0, -0.15, r.t(DAUB), { skip: TOP | BOT | BACK });
    m.box(W, 0.2, 0.44, cx, o.y0, -0.12, r.t(TIMBER), { skip: BOT | BACK });
    if (H > 1.5) m.box(W, 0.16, 0.4, cx, ymid - 0.08, -0.1, r.t(TIMBER), { skip: BACK });
    const n = Math.max(1, Math.round(W / 2));
    for (let p = 0; p <= n; p++) {
      const sx = sp.a + (W * p) / n;
      const isEnd = (p === 0 && !sp.edgeA) || (p === n && !sp.edgeB);
      if (isEnd) continue;
      const off = p === 0 ? 0.11 : p === n ? -0.11 : 0;
      m.box(0.22, H, 0.44, sx + off, o.y0, -0.12, r.t(TIMBER), { skip: BOT | BACK });
    }
    for (let p = 0; p < n; p++) {
      if (!r.chance(o.braceP)) continue;
      const xa = sp.a + (W * p) / n + 0.14;
      const xb = sp.a + (W * (p + 1)) / n - 0.14;
      if (xb - xa < 0.5) continue;
      const up = r.chance(0.5);
      const ya = up ? ymid + 0.1 : o.y0 + 0.22;
      const yb = up ? o.y1 - 0.28 : ymid - 0.1;
      const flip = r.chance(0.5);
      m.bar([flip ? xb : xa, ya, 0.0], [flip ? xa : xb, yb, 0.0], 0.13, r.t(TIMBER), BACK);
    }
  }
  for (const op of ops) {
    const yTop = o.y1 - 0.26;
    if (yTop > op.y1) m.box(op.w, yTop - op.y1, 0.3, op.x, op.y1, -0.15, r.t(DAUB), { skip: TOP | BACK });
    m.box(op.w + 0.24, 0.2, 0.46, op.x, op.y1 - 0.02, -0.12, r.t(TIMBER), { skip: BACK });
    if (op.kind !== "window") continue;
    if (op.y0 > o.y0) m.box(op.w, op.y0 - o.y0, 0.3, op.x, o.y0, -0.15, r.t(DAUB), { skip: BOT | BACK });
    m.box(op.w + 0.24, 0.12, 0.52, op.x, op.y0 - 0.1, -0.12, r.t(TIMBER), { skip: BACK });
    m.box(op.w, op.y1 - op.y0, 0.05, op.x, op.y0, -0.27, HOLE, { skip: BACK | BOT | TOP | LEFT | RIGHT });
    m.box(0.06, op.y1 - op.y0, 0.06, op.x, op.y0, -0.12, 0.27, { skip: BACK });
    m.box(op.w, 0.06, 0.06, op.x, (op.y0 + op.y1) / 2, -0.12, 0.27, { skip: BACK });
  }
}

/** Empena triangular com face em z = 0 e espessura 0.3 pra -z (base em y = yb). */
function gableEnd(m: Builder, r: Rng, wo: number, yb: number, apexY: number): void {
  const tone = r.t(DAUB);
  const A: V3 = [-wo, yb, 0];
  const B: V3 = [wo, yb, 0];
  const C: V3 = [0, apexY, 0];
  m.tri(A, B, C, tone, [0, 0, 1]);
  const a: V3 = [-wo, yb, -0.3];
  const b: V3 = [wo, yb, -0.3];
  const c: V3 = [0, apexY, -0.3];
  m.tri(a, b, c, tone, [0, 0, -1]);
  m.quad(A, C, c, a, tone, [-1, 1, 0]);
  m.quad(B, b, c, C, tone, [1, 1, 0]);
  const rise = apexY - yb;
  m.bar([0, yb, 0.07], [0, apexY - 0.12, 0.07], 0.17, r.t(TIMBER));
  m.bar([-wo + 0.25, yb + 0.05, 0.07], [-0.12, yb + rise * 0.6, 0.07], 0.14, r.t(TIMBER));
  m.bar([wo - 0.25, yb + 0.05, 0.07], [0.12, yb + rise * 0.6, 0.07], 0.14, r.t(TIMBER));
  m.box(wo, 0.16, 0.2, 0, yb + rise * 0.45, -0.04, r.t(TIMBER));
}

type RoofOpts = {
  a: number; // meia-largura no beiral
  wo: number; // meia-largura da parede
  z0: number; // meio comprimento do telhado
  wallTop: number;
  apexY: number; // vértice da empena (face de baixo do telhado)
  rows: number;
  t: number;
  step: number;
  tone: Range;
  pieceLen: number;
};

/** Telhado de duas águas (cumeeira em z) em fiadas de placas escalonadas, mais a cumeeira. */
function gableRoof(m: Builder, r: Rng, o: RoofOpts): void {
  const tan = (o.apexY - o.wallTop) / o.wo;
  const th = Math.atan(tan);
  const c = Math.cos(th);
  const sn = Math.sin(th);
  const yEave = o.wallTop - (o.a - o.wo) * tan;
  const ell = o.a / c / o.rows;
  const pieces = Math.max(1, Math.round((2 * o.z0) / o.pieceLen));
  const pl = (2 * o.z0) / pieces;
  for (const side of [1, -1]) {
    for (let i = 0; i < o.rows; i++) {
      const s = (i + 0.5) * ell;
      const px = side * (o.a - s * c);
      const py = yEave + s * sn;
      const off = o.t / 2 + i * o.step;
      const rowTone = r.t(o.tone);
      for (let p = 0; p < pieces; p++) {
        const e = off + r.r(0, 0.03);
        const cx = px + side * sn * e;
        const cy = py + c * e;
        m.box(ell * 1.12, o.t, pl, cx, cy - o.t / 2, -o.z0 + (p + 0.5) * pl, rowTone + r.r(-0.03, 0.03), {
          rz: -side * th,
          skip: i > 0 ? BOT : 0,
        });
      }
    }
  }
  m.box(0.42, 0.3, 2 * o.z0 + 0.1, 0, o.apexY + o.rows * o.step * 0.9 + 0.25, 0, r.t(TIMBER));
}

/** Chaminé de pedra encostada na parede: fiadas, estreita acima de `yNarrow`, com capa. */
function stack(m: Builder, r: Rng, cx: number, cz: number, wx: number, wz: number, y1: number, yNarrow: number): void {
  const rows = Math.max(2, Math.round(y1 / 0.5));
  const rh = y1 / rows;
  for (let k = 0; k < rows; k++) {
    const narrow = k * rh >= yNarrow;
    const sx = (narrow ? wx * 0.82 : wx) + r.r(0, 0.08);
    const sz = (narrow ? wz * 0.82 : wz) + r.r(0, 0.08);
    m.box(sx, rh, sz, cx + r.r(-0.02, 0.02), k * rh, cz + r.r(-0.02, 0.02), r.t(STONE), { skip: k === 0 ? BOT : 0 });
  }
  m.box(wx + 0.2, 0.2, wz + 0.2, cx, y1, cz, 0.5);
  m.box(wx * 0.45, 0.04, wz * 0.45, cx, y1 + 0.2, cz, HOLE, { skip: BOT });
}

type HallCfg = {
  baseH: number;
  wallFrac: number;
  rows: number;
  roofT: number;
  roofStep: number;
  roofTone: Range;
  doorW: number;
  winFront: readonly number[];
  winBack: readonly number[];
  winPerSide: number;
  stacks: readonly number[]; // z das chaminés na parede -x
  stackUp: number;
  carved: boolean;
  sign: boolean;
  braceP: number;
  pieceLen: number;
  blockMax: number;
};

/** Casa grande de madeira: casa e salão compartilham tudo, só mudam os parâmetros. */
function hall(s: Structure, m: Builder, r: Rng, c: HallCfg): void {
  const { w, d, h } = s;
  const wo = w / 2 - 0.14;
  const dO = d / 2 - 0.14;
  const wallTop = c.baseH + (h - c.baseH) * c.wallFrac;
  const apexY = h - 0.85;
  const wallH = wallTop - c.baseH;
  const doorTop = Math.min(wallTop - 0.35, 2.2);
  const winY0 = c.baseH + wallH * 0.25;
  const winY1 = wallTop - 0.35;

  footing(m, r, w, d);

  // base de pedra (vão na porta, na frente)
  const base = (len: number, holes: readonly Hole[]): void =>
    courses(m, r, { len, y0: 0, rows: 2, rowH: c.baseH / 2, thick: 0.55, minL: 1.2, maxL: c.blockMax, tone: STONE, jit: 0.07, holes });
  m.at(0, 0, d / 2, 0, () => base(w, [[-c.doorW / 2 - 0.12, c.doorW / 2 + 0.12, 0, c.baseH]]));
  m.at(0, 0, -d / 2, PI, () => base(w, []));
  m.at(w / 2, 0, 0, PI / 2, () => base(d - 1.1, []));
  m.at(-w / 2, 0, 0, -PI / 2, () => base(d - 1.1, []));

  // paredes
  const win = (x: number): Opening => ({ x, w: 0.85, y0: winY0, y1: winY1, kind: "window" });
  const spread = (len: number, n: number, avoid: readonly number[] = []): Opening[] => {
    const out: Opening[] = [];
    for (let j = 0; j < n; j++) {
      const x = -len / 2 + (len * (j + 0.5)) / n;
      if (avoid.every((a) => Math.abs(a - x) > 1.3)) out.push(win(x));
    }
    return out;
  };
  const frontOps: Opening[] = [{ x: 0, w: c.doorW, y0: c.baseH, y1: doorTop, kind: "door" }, ...c.winFront.map(win)];
  const backOps = c.winBack.map(win);
  const sideLen = 2 * dO - 0.6;
  const wallOpts = { y0: c.baseH, y1: wallTop, braceP: c.braceP };
  m.at(0, 0, dO, 0, () => timberWall(m, r, { ...wallOpts, len: 2 * wo, openings: frontOps }));
  m.at(0, 0, -dO, PI, () => timberWall(m, r, { ...wallOpts, len: 2 * wo, openings: backOps }));
  m.at(wo, 0, 0, PI / 2, () => timberWall(m, r, { ...wallOpts, len: sideLen, openings: spread(sideLen, c.winPerSide) }));
  // na parede -x o x local é o z do mundo: foge das chaminés
  m.at(-wo, 0, 0, -PI / 2, () =>
    timberWall(m, r, { ...wallOpts, len: sideLen, openings: spread(sideLen, c.winPerSide, c.stacks) }),
  );
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) m.box(0.34, wallTop - c.baseH + 0.05, 0.34, sx * (wo - 0.05), c.baseH, sz * (dO - 0.05), r.t(TIMBER));
  }

  // empenas, telhado, chifres na cumeeira
  m.at(0, 0, dO, 0, () => gableEnd(m, r, wo, wallTop, apexY));
  m.at(0, 0, -dO, PI, () => gableEnd(m, r, wo, wallTop, apexY));
  gableRoof(m, r, {
    a: wo + 0.42,
    wo,
    z0: d / 2 + 0.45,
    wallTop,
    apexY,
    rows: c.rows,
    t: c.roofT,
    step: c.roofStep,
    tone: c.roofTone,
    pieceLen: c.pieceLen,
  });
  for (const sz of [1, -1]) {
    const z = sz * (d / 2 + 0.3);
    m.bar([-0.8, apexY - 0.25, z], [0.7, apexY + 1.05, z], 0.15, r.t(TIMBER));
    m.bar([0.8, apexY - 0.25, z], [-0.7, apexY + 1.05, z], 0.15, r.t(TIMBER));
  }

  // chaminés de pedra na parede -x
  for (const zc of c.stacks) stack(m, r, -w / 2 - 0.15, zc, 0.9, 1.5, wallTop + c.stackUp, wallTop);

  // porta, degrau e alpendre
  m.at(0, 0, dO, 0, () => {
    doorway(m, r, c.doorW, doorTop - 0.1, 0);
    m.box(c.doorW + 0.5, 0.16, 0.8, 0, 0, 0.1, r.t(STONE));
  });
  const pw = c.doorW / 2 + (c.carved ? 0.65 : 0.45);
  const pz = dO + 0.5;
  const pTop = Math.min(wallTop - 0.1, doorTop + 0.5);
  for (const sx of [-1, 1]) {
    if (c.carved) {
      const px = sx * pw;
      m.box(0.36, pTop, 0.36, px, 0, pz, r.t(TIMBER));
      for (const by of [0.5, pTop * 0.5, pTop - 0.35]) m.box(0.46, 0.1, 0.46, px, by, pz, 0.19);
      m.box(0.2, 0.22, 0.1, px, pTop * 0.7, pz + 0.2, 0.15);
      m.prism(0.36, 0.36, 0.1, 0.1, 0.34, px, pTop, pz, r.t(TIMBER));
    } else {
      m.box(0.17, pTop, 0.17, sx * pw, 0, pz, r.t(TIMBER));
    }
  }
  m.box(2 * pw + 0.3, 0.2, 0.22, 0, pTop - 0.2, pz, r.t(TIMBER));
  const pitch = 0.22;
  m.box(2 * pw + 0.6, 0.12, 0.95, 0, pTop - 0.03, dO + 0.32, r.t(PLANK), { rx: pitch });
  m.box(2 * pw + 0.7, 0.1, 0.5, 0, pTop + 0.08, dO + 0.15, r.t(THATCH), { rx: pitch });

  // placa pendurada ao lado da porta
  if (c.sign) {
    const sx = c.doorW / 2 + 1.5;
    const sy = c.baseH + wallH * 0.85;
    m.bar([sx, sy, dO + 0.02], [sx, sy, dO + 0.65], 0.1, r.t(IRON));
    m.bar([sx, sy - 0.02, dO + 0.15], [sx, sy - 0.45, dO + 0.15], 0.03, 0.15);
    m.bar([sx, sy - 0.02, dO + 0.6], [sx, sy - 0.45, dO + 0.6], 0.03, 0.15);
    m.box(0.09, 0.6, 0.85, sx, sy - 1.05, dO + 0.375, r.t(PLANK));
    m.box(0.13, 0.3, 0.3, sx, sy - 0.9, dO + 0.375, 0.2);
    m.box(0.13, 0.12, 0.5, sx, sy - 1.0, dO + 0.375, 0.9);
  }
}

function house(s: Structure, m: Builder, r: Rng): void {
  hall(s, m, r, {
    baseH: 1,
    wallFrac: 0.28,
    rows: 7,
    roofT: 0.16,
    roofStep: 0.06,
    roofTone: THATCH,
    doorW: 1.5,
    winFront: [-2.15, 2.15],
    winBack: [r.r(-1.2, 1.2)],
    winPerSide: 2,
    stacks: [r.r(-1.2, 1.2)],
    stackUp: 1.7,
    carved: false,
    sign: false,
    braceP: 0.45,
    pieceLen: 5,
    blockMax: 2.2,
  });
}

function longhouse(s: Structure, m: Builder, r: Rng): void {
  hall(s, m, r, {
    baseH: 1,
    wallFrac: 0.3,
    rows: 8,
    roofT: 0.26,
    roofStep: 0.07,
    roofTone: [0.58, 0.68],
    doorW: 2,
    winFront: [-3.4, 3.4],
    winBack: [-3, 3],
    winPerSide: 3,
    stacks: [-4.5 + r.r(-0.6, 0.6), 4 + r.r(-0.6, 0.6)],
    stackUp: 2,
    carved: true,
    sign: true,
    braceP: 0.3,
    pieceLen: 6,
    blockMax: 3,
  });
}

// ---- ferraria, moinho, torres ---------------------------------------------------------------

/** Chamas pontudas e tortas em torno de (x, y, z); vão pro modelo que brilha. */
function flames(g: Builder, r: Rng, x: number, y: number, z: number, spread: number, hMin: number, hMax: number, n: number): void {
  for (let k = 0; k < n; k++) {
    const hh = r.r(hMin, hMax);
    const an = (2 * PI * k) / n + r.r(0, 1);
    const rad = k === 0 ? 0 : spread * r.r(0.4, 1);
    g.cyl(hh * 0.3, 0, hh, 5, x + Math.cos(an) * rad, y, z + Math.sin(an) * rad, 1, { rx: r.r(-0.22, 0.22), rz: r.r(-0.22, 0.22) });
  }
}

function forge(s: Structure, m: Builder, g: Builder, r: Rng): void {
  const { w, d, h } = s;
  footing(m, r, w - 0.6, d - 0.6);
  m.box(w - 1, 0.12, d - 1, 0, 0, 0, r.t(STONE_DARK), { skip: BOT });
  const px = w / 2 - 0.8;
  const pz = d / 2 - 0.8;
  const hf = h * 0.72;
  const hb = h * 0.94;
  for (const sx of [-1, 1]) {
    for (const [z, hh] of [
      [pz, hf],
      [-pz, hb],
    ] as const) {
      m.box(0.7, 0.45, 0.7, sx * px, 0, z, r.t(STONE));
      m.box(0.46, hh - 0.45, 0.46, sx * px, 0.45, z, r.t(TIMBER));
    }
    m.bar([sx * px, hf - 0.1, pz], [sx * px, hb - 0.1, -pz], 0.3, r.t(TIMBER));
    m.bar([sx * px, hf - 1.2, pz], [sx * (px - 1.0), hf - 0.15, pz], 0.16, r.t(TIMBER));
  }
  m.box(2 * px + 0.5, 0.34, 0.4, 0, hf - 0.2, pz, r.t(TIMBER));
  m.box(2 * px + 0.5, 0.34, 0.4, 0, hb - 0.2, -pz, r.t(TIMBER));
  // viga de apoio e telhado de uma água (cai pra frente)
  const zf = pz + 0.7;
  const zb = -pz - 0.5;
  const yf = hf + 0.05;
  const yb = hb + 0.05;
  const len = Math.hypot(zf - zb, yb - yf);
  const dz = (zb - zf) / len;
  const dy = (yb - yf) / len;
  const rows = 6;
  const ell = len / rows;
  const ang = Math.atan2(yb - yf, zf - zb);
  for (let i = 0; i < rows; i++) {
    const sd = (i + 0.5) * ell;
    const off = 0.07 + i * 0.06;
    const cz = zf + dz * sd + dy * off;
    const cy = yf + dy * sd + -dz * off;
    m.box(w, 0.14, ell * 1.12, 0, cy - 0.07, cz, r.t(THATCH), { rx: ang, skip: i > 0 ? BOT : 0 });
  }
  for (let k = 0; k < 5; k++) {
    const x = -px + (2 * px * k) / 4;
    m.bar([x, hf - 0.02, pz], [x, hb - 0.02, -pz], 0.16, r.t(TIMBER));
  }
  // parede de tábuas atrás da lareira
  for (let x = -px; x < px; x += 0.34) {
    m.box(0.33, hb * r.r(0.9, 1), 0.12, x + 0.17, 0, -pz - 0.2, r.t(PLANK), { skip: BOT });
  }
  // lareira de pedra com coifa e chaminé
  const hz = -pz + 1.5;
  m.at(0, 0, hz, 0, () =>
    courses(m, r, { len: 3, y0: 0, rows: 3, rowH: 0.36, thick: 1.4, minL: 0.8, maxL: 1.5, tone: STONE, jit: 0.06 }),
  );
  m.box(3, 3.4, 0.7, 0, 1.0, -pz + 0.3, r.t(STONE), { skip: BOT });
  m.prism(3, 1.3, 1, 1, 1.4, 0, 2.2, -pz + 0.8, 0.6);
  stack(m, r, 0, -pz + 0.4, 0.95, 0.95, hb + 1.1 - 3.6, 0);
  g.box(2, 0.06, 0.8, 0, 1.04, hz - 0.75, 1);
  flames(g, r, 0, 1.1, hz - 0.75, 0.5, 0.25, 0.5, 4);
  // bigorna num toco
  const ax = -1.5;
  const az = 0.5;
  m.cyl(0.46, 0.4, 0.7, 8, ax, 0, az, 0.35);
  m.box(0.5, 0.18, 0.32, ax, 0.7, az, 0.15);
  m.box(0.28, 0.3, 0.22, ax, 0.88, az, 0.15);
  m.box(1.0, 0.2, 0.36, ax, 1.18, az, 0.17);
  m.box(0.34, 0.14, 0.26, ax + 0.67, 1.2, az, 0.15);
  m.box(0.2, 0.1, 0.16, ax + 0.9, 1.22, az, 0.15);
  // ferramentas penduradas no lado direito
  const rx = px - 0.35;
  m.bar([rx, 2.2, -1.2], [rx, 2.2, 1.6], 0.09, r.t(TIMBER));
  for (let k = 0; k < 5; k++) {
    const z = -1 + k * 0.6;
    const l = r.r(0.5, 0.9);
    m.bar([rx, 2.2, z], [rx + 0.04, 2.2 - l, z], 0.05, r.t(IRON));
    if (k % 2 === 0) m.box(0.12, 0.12, 0.26, rx + 0.04, 2.2 - l - 0.1, z, 0.15);
  }
  // barril de têmpera
  const bx = px - 0.8;
  const bz = pz - 0.9;
  m.cyl(0.42, 0.42, 0.9, 10, bx, 0.1, bz, r.t(PLANK), { skip: TOP });
  for (const by of [0.2, 0.7]) m.cyl(0.45, 0.45, 0.07, 10, bx, by, bz, r.t(IRON), { skip: TOP | BOT });
  m.cyl(0.4, 0.4, 0.02, 10, bx, 0.97, bz, HOLE, { skip: BOT });
}

function mill(s: Structure, m: Builder, r: Rng): void {
  const { w, d, h } = s;
  const n = 8;
  const R0 = Math.min(w, d) / 2 - 0.4;
  const bodyH = h * 0.62;
  const rows = Math.max(3, Math.round(bodyH / 0.8));
  const rh = bodyH / rows;
  const taper = (k: number): number => R0 * (1 - 0.22 * (k / rows));
  const Rt = taper(rows);
  ringFooting(m, r, R0, n);
  ringRows(m, r, { n, cx: 0, cz: 0, y0: 0, rows, rowH: rh, radius: taper, thick: 0.7, tone: STONE, jit: 0.05, stagger: true });
  m.cyl(Rt + 0.2, Rt + 0.2, 0.25, n, 0, bodyH, 0, r.t(TIMBER));
  // telhado em escamas: três degraus de tronco de cone
  const roofH = h - bodyH - 0.2;
  m.cyl(Rt + 0.55, Rt - 0.1, roofH * 0.4, n, 0, bodyH + 0.25, 0, r.t(THATCH));
  m.cyl(Rt - 0.2, Rt * 0.45, roofH * 0.35, n, 0, bodyH + 0.25 + roofH * 0.4, 0, r.t(THATCH));
  m.cyl(Rt * 0.55, 0.05, roofH * 0.35, n, 0, bodyH + 0.25 + roofH * 0.75, 0, r.t(THATCH));
  // porta num avanço de pedra, na frente (+z)
  m.box(2.2, 2.6, 1.05, 0, 0, R0 - 0.6 + 0.525, r.t(STONE), { skip: BOT | BACK });
  m.at(0, 0, R0 + 0.45, 0, () => doorway(m, r, 1.1, 2.0, 0.04));
  // eixo e quatro velas
  const hubY = bodyH + 0.5;
  const zh = Math.min(d / 2 - 0.5, Rt + 0.9);
  m.bar([0, hubY, 0.5], [0, hubY, zh + 0.25], 0.3, r.t(TIMBER));
  m.cyl(0.3, 0.3, 0.4, 8, 0, hubY - 0.0, zh, r.t(TIMBER), { rx: PI / 2 });
  const arm = Math.min(4.3, hubY - 1.4);
  for (let k = 0; k < 4; k++) {
    const a = 0.4 + (k * PI) / 2;
    m.frame(0, hubY, zh + 0.1, 0, 0, a, () => {
      m.box(arm, 0.17, 0.17, arm / 2 + 0.2, -0.085, 0, r.t(TIMBER));
      m.box(arm - 0.6, 0.08, 0.1, arm / 2 + 0.5, 0.95, 0, r.t(TIMBER));
      for (let i = 0; i < 6; i++) {
        const x = 0.9 + i * ((arm - 1.1) / 5);
        m.box(0.07, 1.0, 0.09, x, 0, 0, r.t(TIMBER));
        if (i < 5 && i % 2 === 0) m.box((arm - 1.1) / 5 - 0.07, 0.82, 0.03, x + (arm - 1.1) / 10 + 0.035, 0.1, 0.02, 0.85);
      }
    });
  }
}

function tower(s: Structure, m: Builder, r: Rng): void {
  const { w, d, h } = s;
  const n = 11;
  const R = Math.min(w, d) / 2;
  const shaftH = h - 1.9;
  const rows = Math.max(4, Math.round(shaftH / 0.9));
  const rh = shaftH / rows;
  const taper = (k: number): number => R * (1 - 0.05 * (k / rows));
  ringFooting(m, r, R, n);
  ringRows(m, r, { n, cx: 0, cz: 0, y0: 0, rows, rowH: rh, radius: taper, thick: 0.9, tone: STONE, jit: 0.07, stagger: true });
  const Rt = taper(rows);
  // consolo, parapeito e merlões
  const Rc = Rt + 0.3;
  m.cyl(Rc, Rc, 0.3, n, 0, shaftH, 0, 0.5, { skip: BOT });
  ringRows(m, r, { n, cx: 0, cz: 0, y0: shaftH + 0.3, rows: 1, rowH: 0.6, radius: () => Rc, thick: 0.5, tone: STONE, jit: 0.05, stagger: false });
  const a = Rc * Math.cos(PI / n);
  const L = 2 * Rc * Math.sin(PI / n);
  for (let i = 0; i < n; i++) {
    m.at(0, shaftH + 0.9, 0, (2 * PI * i) / n, () => {
      for (const q of [-1, 1]) m.box(L * 0.32, 0.85, 0.5, q * L * 0.26, 0, a - 0.25, r.t(STONE), { skip: BOT });
    });
  }
  // seteiras: moldura de pedra saliente, fenda escura
  const slits = [2.6, 5.6, 8.8, 11.6, 14.2];
  slits.forEach((y, k) => {
    const phi = (2 * PI * ((k * 4 + 2) % n)) / n;
    const ak = taper(Math.round(y / rh)) * Math.cos(PI / n);
    m.at(0, y, 0, phi, () => {
      m.box(0.2, 1.15, 0.1, 0, 0, ak + 0.14, HOLE, { skip: BACK | BOT | TOP });
      for (const q of [-1, 1]) m.box(0.2, 1.4, 0.22, q * 0.22, -0.12, ak + 0.08, r.t(STONE), { skip: BACK | BOT });
      m.box(0.64, 0.14, 0.22, 0, 1.18, ak + 0.08, r.t(STONE), { skip: BACK });
    });
  });
  // porta na base, de frente pra +z
  const ad = R * Math.cos(PI / n);
  m.box(2.0, 2.7, 0.9, 0, 0, ad - 0.45 + 0.08, r.t(STONE), { skip: BOT | BACK });
  m.at(0, 0, ad + 0.55, 0, () => doorway(m, r, 1.1, 2.0, 0.02));
}

// ---- cerca, muralhas, portão -----------------------------------------------------------------

function palisade(s: Structure, m: Builder, r: Rng): void {
  const { w, h } = s;
  const hl = w / 2;
  const sp = 0.4;
  const n = Math.max(2, Math.round(w / sp));
  for (let k = 0; k < n; k++) {
    const x = -hl + (w * (k + 0.5)) / n;
    const hh = h * r.r(0.86, 1);
    const rad = 0.21;
    const tip = 0.55;
    const z = r.r(-0.05, 0.05);
    const tone = r.t(PLANK);
    m.cyl(rad, rad, hh + 2.5 - tip, 6, x, -2.5, z, tone, { skip: BOT | TOP });
    m.cyl(rad, 0, tip, 6, x, hh - tip, z, tone);
  }
  for (const f of [0.35, 0.72]) {
    m.box(w, 0.2, 0.2, 0, h * f, -0.3, r.t(TIMBER), { skip: BACK });
  }
  for (let x = -hl + 1; x < hl; x += 2.5) m.bar([x, h * 0.3, -0.38], [x + 0.3, h * 0.78, -0.38], 0.12, r.t(TIMBER));
  m.box(w, 0.25, 0.7, 0, -0.1, 0, r.t(STONE_DARK), { skip: TOP });
}

/** Torre de toras do portão: toras empilhadas e cruzadas nos cantos, plataforma e chapéu de telhado. */
function gateTower(m: Builder, r: Rng, cx: number, tw: number, td: number, hLog: number, topY: number): void {
  const th = 0.46;
  const layers = Math.floor(hLog / th);
  m.box(tw + 0.4, 0.5, td + 0.4, cx, 0, 0, r.t(STONE), { skip: BOT });
  for (let k = 0; k < layers; k++) {
    const y = 0.5 + k * th;
    const alongX = k % 2 === 0; // as toras de um sentido passam do canto, as outras encaixam entre elas
    const lx = alongX ? tw + 0.5 : tw - 2 * th + 0.1;
    const lz = alongX ? td - 2 * th + 0.1 : td + 0.5;
    for (const q of [-1, 1]) {
      m.box(lx, th, th, cx, y, q * (td / 2 - th / 2), r.t(PLANK), { skip: BOT });
      m.box(th, th, lz, cx + q * (tw / 2 - th / 2), y, 0, r.t(PLANK), { skip: BOT });
    }
  }
  const yt = 0.5 + layers * th;
  m.box(tw + 0.7, 0.3, td + 0.7, cx, yt, 0, r.t(TIMBER));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) m.box(0.2, 1.1, 0.2, cx + sx * (tw / 2 + 0.1), yt + 0.3, sz * (td / 2 + 0.1), r.t(TIMBER));
  }
  m.prism(tw + 1.0, td + 1.0, 0.25, 0.25, Math.max(0.8, topY - (yt + 1.4)), cx, yt + 1.4, 0, r.t(THATCH));
}

function gate(s: Structure, m: Builder, r: Rng): void {
  const { w, d, h } = s;
  const inner = 1.95;
  const tw = (w - 2 * inner) / 2 - 0.4;
  const cx = inner + tw / 2 + 0.1;
  const td = d - 0.6;
  footing(m, r, w - 0.2, d - 0.2);
  const hLog = h * 0.7;
  for (const sx of [-1, 1]) gateTower(m, r, sx * cx, tw, td, hLog, h);
  const yb = 0.5 + Math.floor(hLog / 0.46) * 0.46 - 0.6;
  m.box(2 * inner + 0.6, 0.5, 0.5, 0, yb, 0, r.t(TIMBER));
  m.box(2 * inner + 0.2, 0.3, td, 0, yb + 0.5, 0, r.t(PLANK), { skip: BOT });
  for (const sx of [-1, 1]) m.bar([sx * inner, yb, 0.3], [sx * (inner - 1.0), yb - 0.9, 0.3], 0.2, r.t(TIMBER));
  for (const sx of [-1, 1]) m.box(0.2, 0.8, 0.2, sx * (inner - 0.05), yb + 0.8, td / 2 - 0.1, r.t(TIMBER));
}

function ruinWall(s: Structure, m: Builder, r: Rng): void {
  const { w, h } = s;
  const hl = w / 2;
  const thick = 1.1;
  footing(m, r, w, thick + 0.3);
  const xw = r.r(-1.5, 1.5);
  // altura do topo por trechos de 0,7 a 1,6 m
  const cuts: { x1: number; y: number }[] = [];
  for (let x = -hl; x < hl; ) {
    x += r.r(0.7, 1.6);
    const near = Math.abs(x - xw) < 1.9;
    cuts.push({ x1: x, y: h * (near ? r.r(0.85, 1) : r.r(0.38, 1)) });
  }
  const top = (x: number): number => cuts.find((c) => x <= c.x1)?.y ?? (cuts[cuts.length - 1]?.y ?? h);
  const wy0 = h * 0.3;
  const wy1 = h * 0.64;
  courses(m, r, {
      len: w,
      y0: 0,
      rows: Math.ceil(h / 0.55),
      rowH: 0.55,
      thick,
      minL: 0.7,
      maxL: 1.6,
      tone: STONE,
      jit: 0.07,
      both: true,
      top,
      holes: [[xw - 0.75, xw + 0.75, wy0, wy1]],
  });
  // arco quebrado: só o lado esquerdo das aduelas
  for (let t = 0; t < 3; t++) {
    const th = PI - t * 0.4;
    const px = xw + Math.cos(th) * 0.9;
    const py = wy1 + 0.05 + Math.sin(th) * 0.5;
    m.box(0.5, 0.42, thick, px, py, 0, r.t(STONE), { rz: th - PI / 2 });
  }
  // blocos caídos no pé
  const fall = 8;
  for (let k = 0; k < fall; k++) {
    const side = r.chance(0.5) ? 1 : -1;
    m.chunk(r, r.r(0.4, 0.8), r.r(-hl + 0.5, hl - 0.5), 0, side * r.r(0.7, 0.9), r.t(STONE), 0.4);
  }
}

function ruinTower(s: Structure, m: Builder, r: Rng): void {
  const { w, d, h } = s;
  const n = 10;
  const R = Math.min(w, d) / 2 - 0.3;
  const rowH = 1.1;
  const rows = Math.ceil(h / rowH);
  const phiC = r.r(0, 2 * PI);
  const hs: number[][] = [];
  for (let i = 0; i < n; i++) {
    const c = 0.5 + 0.5 * Math.cos((2 * PI * i) / n - phiC);
    hs.push([0, 1].map(() => Math.max(2.5, h * (1 - 0.7 * c) + r.r(-1.4, 1.0))));
  }
  ringFooting(m, r, R, n);
  ringRows(m, r, {
    n,
    cx: 0,
    cz: 0,
    y0: 0,
    rows,
    rowH,
    radius: () => R,
    thick: 0.95,
    tone: STONE,
    jit: 0.07,
    stagger: true,
    split: 2,
    hollow: true,
    top: (_k, i, j) => hs[i]?.[j] ?? h,
  });
  // chão de entulho dentro e blocos ao redor
  m.cyl(R - 0.9, R - 0.9, 0.35, n, 0, 0, 0, 0.45, { skip: BOT });
  for (let k = 0; k < 14; k++) {
    const an = r.r(0, 2 * PI);
    const rad = r.r(R * 0.7, R + 0.4);
    m.chunk(r, r.r(0.4, 0.95), Math.sin(an) * rad, 0, Math.cos(an) * rad, r.t(STONE), 0.45);
  }
}

function standingStone(s: Structure, m: Builder, r: Rng): void {
  const { w, h } = s;
  const lean = r.r(-0.06, 0.06);
  const depth = 2.5;
  const tone = r.t(STONE);
  m.frame(0, 0, 0, r.r(-0.04, 0.04), r.r(0, PI), lean, () => {
    m.prism(w * 0.95, w * 0.7, w * 0.9, w * 0.66, depth, 0, -depth, 0, tone, { skip: TOP | BOT });
    let y = 0;
    let wid = w * 0.9;
    const segs = [0.95, 0.15, 0.8, 0.15, 0.7, 0.15, 0.55];
    let rest = h;
    segs.forEach((sh, i) => {
      const groove = i % 2 === 1;
      const hh = Math.min(sh * (h / 4.5), rest);
      if (hh <= 0.02) return;
      rest -= hh;
      const next = groove ? wid : wid * r.r(0.82, 0.94);
      const wg = groove ? wid * 0.68 : wid;
      m.prism(wg, wg * 0.75, groove ? wg : next, groove ? wg * 0.75 : next * 0.75, hh, r.r(-0.03, 0.03), y, r.r(-0.03, 0.03), groove ? 0.35 : r.t(STONE), {
        ry: r.r(-0.15, 0.15),
        skip: BOT,
      });
      y += hh;
      wid = next;
    });
    m.prism(wid * 0.95, wid * 0.7, wid * 0.4, wid * 0.3, Math.max(0.1, rest + 0.35), 0, y, 0, r.t(STONE), { skip: BOT });
  });
}

// ---- montes e subterrâneos -------------------------------------------------------------------

function barrow(s: Structure, m: Builder, r: Rng): void {
  const { w, d, h } = s;
  const rx = w / 2 - 0.2;
  const rz = d / 2 - 0.2;
  const H = h - 1;
  const N = 24;
  const K = 6;
  const ph = (j: number): number => (2 * PI * j) / N;
  const P: V3[][] = [];
  for (let k = 0; k < K; k++) {
    const th = (PI / 2) * (k / K);
    const f = Math.cos(th);
    const row: V3[] = [];
    for (let j = 0; j < N; j++) {
      const nz = k === 0 ? 1 : 1 + r.r(-0.05, 0.05);
      row.push([rx * f * nz * Math.sin(ph(j)), H * Math.sin(th) * (1 + (k ? r.r(-0.04, 0.04) : 0)), rz * f * nz * Math.cos(ph(j))]);
    }
    P.push(row);
  }
  const apex: V3 = [0, H, 0];
  const kc = 4; // o corredor abre a cúpula até a fiada kc, na face +z (j = 0 e N-1)
  const inNotch = (j: number): boolean => j === 0 || j === N - 1;
  const out = (p: V3): V3 => [p[0], p[1] + 1, p[2]];
  for (let k = 0; k < K - 1; k++) {
    for (let j = 0; j < N; j++) {
      if (k < kc && inNotch(j)) continue;
      const j2 = (j + 1) % N;
      const tone = r.r(0.45, 0.55);
      m.quad(P[k][j], P[k][j2], P[k + 1][j2], P[k + 1][j], tone, out(P[k][j]));
    }
  }
  for (let j = 0; j < N; j++) m.tri(P[K - 1][j], P[K - 1][(j + 1) % N], apex, r.r(0.45, 0.55), out(P[K - 1][j]));
  // saia enterrada
  for (let j = 0; j < N; j++) {
    if (inNotch(j)) continue;
    const a = P[0][j];
    const b = P[0][(j + 1) % N];
    m.quad([a[0], a[1], a[2]], [b[0], b[1], b[2]], [b[0], -2.5, b[2]], [a[0], -2.5, a[2]], 0.38, [a[0], 0, a[2]]);
  }
  // pedras de arrimo em volta (menos na entrada)
  for (let j = 1; j < N - 1; j += 2) {
    const f = 0.97;
    m.chunk(r, r.r(0.9, 1.4), rx * f * Math.sin(ph(j)), -0.2, rz * f * Math.cos(ph(j)), r.t(STONE), 0.25);
  }
  // corredor: duas lajes de pé, vigas de cobertura, fundo escuro e degraus
  for (const sx of [-1, 1]) m.box(0.62, 3.3 + 2.5, 4.3, sx * 1.45, -2.5, 6.55, r.t(STONE), { rz: sx * r.r(0.0, 0.03) });
  m.box(3.9, 0.85, 1.8, 0, 3.3, 8.0, r.t(STONE));
  m.box(3.5, 0.6, 1.9, 0, 3.3, 6.2, r.t(STONE));
  m.box(3.3, 0.6, 1.8, 0, 3.3, 4.7, r.t(STONE));
  m.box(2.4, 3.4, 0.1, 0, 0, 4.4, HOLE);
  m.box(2.3, 0.6, 1.7, 0, 0, 8.0, r.t(STONE), { skip: BOT });
  [
    [6.9, 0.45, 0.3],
    [6.2, 0.3, 0.18],
    [5.5, 0.15, 0.1],
  ].forEach(([z, y, tone]) => m.box(2.3, y, 0.7, 0, 0, z, tone, { skip: BOT | BACK }));
  m.box(2.3, 0.2, 0.7, 0, 0, 8.95, r.t(STONE), { skip: BOT });
  m.box(2.3, 0.4, 0.6, 0, 0, 8.55, r.t(STONE), { skip: BOT });
  for (let k = 0; k < 5; k++) m.chunk(r, r.r(0.5, 0.9), r.r(-1.5, 1.5), H - 0.5, r.r(-2, 2), r.t(STONE), 0.3);
}

function mineEntrance(s: Structure, m: Builder, g: Builder, r: Rng): void {
  const { w, d, h } = s;
  const ow = 1.25; // meia-largura do vão
  const oh = Math.min(2.8, h * 0.55);
  const zf = 0.4; // face da rocha
  const zb = -d / 2;
  const depth = 2.5;
  for (const sx of [-1, 1]) {
    const wl = w / 2 - ow + 0.2;
    const cx = sx * (ow + wl / 2 - 0.2);
    m.prism(wl, zf - zb, wl * 0.8, (zf - zb) * 0.85, h * r.r(0.8, 0.95) + depth, cx, -depth, (zf + zb) / 2, r.t(STONE_DARK));
    m.chunk(r, r.r(1.0, 1.4), cx + r.r(-0.2, 0.2), h * 0.7, (zf + zb) / 2 + r.r(-0.3, 0.3), r.t(STONE_DARK), 0.3);
  }
  m.prism(2 * ow + 0.6, zf - zb, 2 * ow, (zf - zb) * 0.85, h * 0.85 - oh, 0, oh, (zf + zb) / 2, r.t(STONE_DARK));
  m.chunk(r, 1.5, r.r(-0.8, 0.8), h * 0.8, zb + 1, r.t(STONE_DARK), 0.3);
  // blocos salientes quebram a silhueta da parede de rocha
  for (let k = 0; k < 9; k++) {
    const sx = k % 2 ? 1 : -1;
    const x = sx * r.r(ow + 0.5, w / 2 - 0.75);
    m.chunk(r, r.r(0.9, 1.5), x, r.r(0.3, h * 0.8), zf - r.r(0.3, 1.2), r.t(STONE_DARK), 0.3);
  }
  m.box(2 * ow, oh, 0.1, 0, 0, -1.5, HOLE);
  m.box(2 * ow, 0.04, 2, 0, 0, -0.6, 0.2, { skip: BOT });
  // portal de madeira
  const pz = zf + 0.15;
  for (const sx of [-1, 1]) {
    m.box(0.36, oh + depth, 0.36, sx * (ow + 0.05), -depth, pz, r.t(TIMBER));
    m.box(0.3, oh, 0.3, sx * (ow + 0.05), 0, pz - 0.9, r.t(TIMBER));
    m.bar([sx * (ow + 0.05), oh - 1.0, pz + 0.02], [sx * (ow - 0.95), oh - 0.05, pz + 0.02], 0.2, r.t(TIMBER));
  }
  m.box(2 * ow + 0.8, 0.4, 0.42, 0, oh, pz, r.t(TIMBER));
  m.box(2 * ow + 0.4, 0.34, 0.34, 0, oh, pz - 0.9, r.t(TIMBER));
  m.box(2 * ow + 1.2, 0.22, 0.5, 0, oh + 0.4, pz, r.t(PLANK));
  // trilhos de carrinho saindo do vão
  const zEnd = d / 2 - 0.1;
  for (const sx of [-1, 1]) m.bar([sx * 0.5, 0.1, -1.5], [sx * 0.5, 0.1, zEnd], 0.08, r.t(IRON));
  for (let z = -1.3; z < zEnd; z += 0.45) m.box(1.3, 0.08, 0.17, 0, 0, z, r.t(TIMBER), { skip: BOT });
  // poste da lanterna
  const lx = w / 2 - 0.5;
  const lz = 1.2;
  m.box(0.15, 2.6 + depth, 0.15, lx, -depth, lz, r.t(TIMBER));
  m.bar([lx, 2.35, lz], [lx - 0.6, 2.35, lz], 0.1, r.t(IRON));
  m.bar([lx - 0.6, 2.35, lz], [lx - 0.6, 2.2, lz], 0.03, 0.15);
  m.box(0.3, 0.05, 0.3, lx - 0.6, 1.9, lz, 0.15);
  m.box(0.3, 0.05, 0.3, lx - 0.6, 2.17, lz, 0.15);
  for (const [dx, dz] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as const)
    m.bar([lx - 0.6 + dx * 0.13, 1.93, lz + dz * 0.13], [lx - 0.6 + dx * 0.13, 2.17, lz + dz * 0.13], 0.04, 0.15);
  g.box(0.18, 0.22, 0.18, lx - 0.6, 1.95, lz, 1);
}

// ---- peças pequenas -------------------------------------------------------------------------

function tent(s: Structure, m: Builder, r: Rng): void {
  const { w, d, h } = s;
  const hw = w / 2 - 0.3;
  const zl = d / 2 - 0.4;
  const rH = h - 0.2;
  m.box(w - 1, 2.5, d - 1, 0, -2.5, 0, 0.33, { skip: BOT });
  const strips = 3;
  const zs = (k: number): number => -zl + (2 * zl * k) / strips;
  for (const side of [-1, 1]) {
    for (let k = 0; k < strips; k++) {
      const tone = r.r(0.48, 0.66);
      const ya = rH + r.r(-0.08, 0.04);
      const yb = rH + r.r(-0.08, 0.04);
      m.quad2([side * hw, 0.02, zs(k)], [side * hw, 0.02, zs(k + 1)], [0, yb, zs(k + 1)], [0, ya, zs(k)], tone);
    }
  }
  m.tri([-hw, 0.02, -zl], [hw, 0.02, -zl], [0, rH, -zl], 0.55, [0, 0, -1]);
  m.tri([-hw, 0.02, -zl], [0, rH, -zl], [hw, 0.02, -zl], 0.55, [0, 0, 1]);
  m.tri([-hw * 0.7, 0.05, zl - 0.4], [hw * 0.7, 0.05, zl - 0.4], [0, rH * 0.82, zl - 0.4], HOLE, [0, 0, 1]);
  // abas abertas pros lados
  for (const side of [-1, 1]) {
    m.quad2([side * hw, 0.02, zl], [side * 0.4, 0.02, zl + 0.3], [0.0, rH * 0.9, zl + 0.04], [0, rH, zl], r.r(0.55, 0.65));
  }
  m.bar([0, rH - 0.04, -zl - 0.3], [0, rH, zl + 0.3], 0.12, r.t(TIMBER));
  m.bar([-hw - 0.05, 0, zl + 0.12], [0.15, rH + 0.1, zl + 0.12], 0.1, r.t(TIMBER));
  m.bar([hw + 0.05, 0, zl + 0.12], [-0.15, rH + 0.1, zl + 0.12], 0.1, r.t(TIMBER));
  for (const side of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const z = zs(k) + zl / 3;
      m.bar([side * (hw + 0.5), -0.25, z], [side * (hw + 0.4), 0.5, z], 0.07, r.t(TIMBER));
      m.bar([side * (hw + 0.4), 0.45, z], [side * hw, 0.25, z], 0.03, 0.4);
    }
  }
}

function campfire(s: Structure, m: Builder, g: Builder, r: Rng): void {
  const rad = s.w / 2 - 0.2;
  m.cyl(rad * 0.85, rad * 0.85, 0.3, 9, 0, -0.28, 0, 0.12);
  for (let k = 0; k < 8; k++) {
    const an = (2 * PI * k) / 8 + r.r(-0.1, 0.1);
    m.chunk(r, r.r(0.28, 0.4), Math.sin(an) * rad, -0.02, Math.cos(an) * rad, r.t(STONE), 0.25);
  }
  for (let k = 0; k < 3; k++) {
    m.cyl(0.08, 0.07, 1.0, 6, 0, 0.1 + k * 0.1, 0, r.t(TIMBER), { rz: PI / 2, ry: (k * PI) / 3 + r.r(-0.2, 0.2), rx: r.r(-0.1, 0.1) });
  }
  g.cyl(0.4, 0.4, 0.05, 8, 0, 0.05, 0, 1, { skip: BOT });
  flames(g, r, 0, 0.1, 0, 0.18, s.h * 0.55, s.h * 0.95, 4);
}

function rack(s: Structure, m: Builder, r: Rng): void {
  const { w, h } = s;
  const px = w / 2 - 0.2;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      m.bar([sx * px, 0, sz * 0.4], [sx * px, h, 0], 0.11, r.t(TIMBER));
      m.box(0.26, 2.5, 0.26, sx * px, -2.5, sz * 0.4, r.t(TIMBER));
    }
  }
  m.bar([-px - 0.1, h - 0.05, 0], [px + 0.1, h - 0.05, 0], 0.12, r.t(TIMBER));
  m.bar([-px, h * 0.52, 0.12], [px, h * 0.52, 0.12], 0.09, r.t(TIMBER));
  const n = Math.max(3, Math.round(w / 0.6));
  for (let k = 0; k < n; k++) {
    const x = -px + 0.35 + ((2 * px - 0.7) * k) / (n - 1);
    const len = r.r(0.6, 0.95);
    const ww = r.r(0.35, 0.5);
    const z = r.r(-0.04, 0.04);
    m.quad2([x - ww / 2, h - 0.1, z], [x + ww / 2, h - 0.1, z], [x + ww * 0.4, h - 0.1 - len, z + r.r(-0.08, 0.08)], [x - ww * 0.4, h - 0.1 - len, z], r.r(0.62, 0.88));
  }
}

function well(s: Structure, m: Builder, r: Rng): void {
  const { w, h } = s;
  const R = w / 2 - 0.35;
  const n = 9;
  m.cyl(R + 0.2, R + 0.2, 2.5, n, 0, -2.5, 0, 0.4, { skip: TOP | BOT });
  ringRows(m, r, { n, cx: 0, cz: 0, y0: 0, rows: 3, rowH: 0.36, radius: () => R, thick: 0.45, tone: STONE, jit: 0.05, stagger: true, hollow: true });
  m.cyl(R - 0.4, R - 0.4, 0.02, n, 0, 0.35, 0, HOLE, { skip: BOT });
  const pxs = R + 0.05;
  for (const sx of [-1, 1]) m.box(0.2, h - 0.5, 0.2, sx * pxs, 0.5, 0, r.t(TIMBER));
  m.box(2 * pxs + 0.4, 0.2, 0.22, 0, h - 0.65, 0, r.t(TIMBER));
  const tan = 0.8;
  const th = Math.atan(tan);
  for (const sx of [-1, 1]) {
    m.box(pxs * 1.05, 0.12, 1.5, sx * pxs * 0.5, h - 0.7 + pxs * 0.5 * tan, 0, r.t(THATCH), { rz: -sx * th });
  }
  m.box(0.14, 0.14, 1.5, 0, h - 0.7 + pxs * tan + 0.08, 0, r.t(TIMBER));
  const ay = 1.9;
  m.bar([-pxs - 0.1, ay, 0], [pxs + 0.1, ay, 0], 0.13, r.t(TIMBER));
  m.bar([pxs + 0.1, ay, 0], [pxs + 0.45, ay, 0.25], 0.06, 0.15);
  m.bar([pxs + 0.45, ay, 0.25], [pxs + 0.45, ay - 0.35, 0.25], 0.06, 0.15);
  m.bar([0, ay, 0], [0, 1.05, 0], 0.03, 0.4);
  m.cyl(0.19, 0.24, 0.28, 8, 0, 0.8, 0, r.t(PLANK));
}

function cart(s: Structure, m: Builder, r: Rng): void {
  const { w, d } = s;
  const bx = w / 2 - 0.45;
  const zc = -0.25;
  const bedY = 0.95;
  const L = d - 1.3;
  for (let k = 0; k < 4; k++) m.box(0.34, 0.08, L, -0.51 + k * 0.34, bedY, zc, r.t(PLANK), { skip: BOT });
  for (const sx of [-1, 1]) m.box(0.08, 0.5, L, sx * (bx - 0.02), bedY + 0.05, zc, r.t(PLANK), { skip: BOT });
  m.box(2 * bx, 0.5, 0.08, 0, bedY + 0.05, zc - L / 2 + 0.04, r.t(PLANK), { skip: BOT });
  m.box(2 * bx, 0.3, 0.08, 0, bedY + 0.05, zc + L / 2 - 0.04, r.t(PLANK), { skip: BOT });
  m.bar([-bx - 0.3, 0.5, 0], [bx + 0.3, 0.5, 0], 0.12, r.t(TIMBER));
  for (const sx of [-1, 1]) {
    m.bar([sx * 0.45, bedY, zc + L / 2], [sx * 0.55, 0.78, d / 2 - 0.05], 0.1, r.t(TIMBER));
    const phase = r.r(0, 1);
    m.at(sx * (bx + 0.25), 0.5, 0, PI / 2, () => {
      const R = 0.8;
      const pts: V3[] = [];
      for (let k = 0; k < 10; k++) {
        const an = phase + (2 * PI * k) / 10;
        pts.push([R * Math.cos(an), R * Math.sin(an), 0]);
      }
      pts.forEach((p, k) => m.bar(p, pts[(k + 1) % 10], 0.12, r.t(TIMBER)));
      for (let k = 0; k < 10; k += 2) m.bar([0, 0, 0], pts[k], 0.08, r.t(TIMBER));
      m.cyl(0.14, 0.14, 0.3, 8, 0, -0.15, 0, 0.2, { rx: PI / 2 });
    });
  }
}

function signpost(s: Structure, m: Builder, r: Rng): void {
  const { h } = s;
  m.box(0.2, h + 0.3, 0.2, 0, -0.3, 0, r.t(TIMBER));
  m.prism(0.28, 0.28, 0.12, 0.12, 0.14, 0, h, 0, r.t(TIMBER));
  const n = r.i(2, 3);
  for (let k = 0; k < n; k++) {
    const y = h - 0.5 - k * 0.38;
    const ang = r.r(-1.2, 1.2) + (k % 2 ? PI : 0);
    m.at(0, y, 0, ang, () => {
      m.box(0.75, 0.2, 0.07, 0.42, 0, 0.12, r.t(PLANK));
      m.prism(0.2, 0.07, 0.02, 0.07, 0.22, 0.89, 0, 0.12, r.t(PLANK), { rz: -PI / 2 });
    });
  }
}

function bridge(s: Structure, m: Builder, r: Rng): void {
  const { w, d, h } = s;
  const pt = 0.12;
  const n = Math.max(2, Math.floor(d / 0.32));
  const pitch = d / n;
  for (let k = 0; k < n; k++) {
    m.box(w, pt, pitch - 0.04, 0, h - pt + r.r(-0.015, 0.015), -d / 2 + (k + 0.5) * pitch, r.t(PLANK), { skip: BOT });
  }
  const px = w / 2 - 0.4;
  for (const sx of [-1, 1]) m.box(0.3, 0.38, d, sx * (px - 0.4), h - pt - 0.38, 0, r.t(TIMBER), { skip: TOP });
  const bents = Math.max(2, Math.round(d / 4) + 1);
  for (let k = 0; k < bents; k++) {
    const z = -d / 2 + 0.6 + ((d - 1.2) * k) / (bents - 1);
    for (const sx of [-1, 1]) {
      m.cyl(0.25, 0.22, h + 3 - pt - 0.38, 6, sx * px, -3, z, r.t(PLANK), { skip: BOT | TOP });
      m.bar([sx * px, -0.9, z], [sx * (px - 1.0), h - 0.7, z], 0.14, r.t(TIMBER));
    }
    m.box(2 * px + 0.6, 0.26, 0.3, 0, h - pt - 0.64, z, r.t(TIMBER));
  }
  const posts = Math.max(2, Math.round(d / 2) + 1);
  for (let k = 0; k < posts; k++) {
    const z = -d / 2 + 0.15 + ((d - 0.3) * k) / (posts - 1);
    for (const sx of [-1, 1]) m.box(0.17, 1.15, 0.17, sx * (w / 2 - 0.12), h, z, r.t(TIMBER));
  }
  for (const sx of [-1, 1]) {
    m.box(0.14, 0.14, d, sx * (w / 2 - 0.12), h + 1.0, 0, r.t(TIMBER));
    m.box(0.12, 0.12, d, sx * (w / 2 - 0.12), h + 0.5, 0, r.t(TIMBER));
  }
}

function dock(s: Structure, m: Builder, r: Rng): void {
  const { w, d, h } = s;
  const pt = 0.1;
  const n = Math.max(2, Math.floor(d / 0.3));
  const pitch = d / n;
  for (let k = 0; k < n; k++) {
    m.box(w, pt, pitch - 0.04, 0, h - pt + r.r(-0.012, 0.012), -d / 2 + (k + 0.5) * pitch, r.t(PLANK), { skip: BOT });
  }
  const px = w / 2 - 0.3;
  for (const sx of [-1, 1]) m.box(0.26, 0.3, d, sx * px, h - pt - 0.3, 0, r.t(TIMBER), { skip: TOP });
  const bents = Math.max(2, Math.round(d / 2.5) + 1);
  for (let k = 0; k < bents; k++) {
    const z = -d / 2 + 0.5 + ((d - 1) * k) / (bents - 1);
    for (const sx of [-1, 1]) m.cyl(0.22, 0.2, h + 3 - pt - 0.3, 6, sx * px, -3, z, r.t(PLANK), { skip: BOT | TOP });
  }
  const mz = d / 2 - 0.5;
  m.cyl(0.2, 0.18, 0.8, 6, w / 2 - 0.4, h, mz, r.t(TIMBER), { skip: BOT });
  m.cyl(0.27, 0.27, 0.14, 6, w / 2 - 0.4, h + 0.8, mz, r.t(TIMBER));
}

function fence(s: Structure, m: Builder, r: Rng): void {
  const { w, h } = s;
  const n = Math.max(2, Math.round(w / 2) + 1);
  const sp = w / (n - 1);
  const xs = Array.from({ length: n }, (_, k) => -w / 2 + k * sp);
  for (const x of xs) {
    m.box(0.16, h + 2.5, 0.16, x + r.r(-0.03, 0.03), -2.5, 0, r.t(TIMBER));
  }
  for (let k = 0; k < n - 1; k++) {
    const z = k % 2 ? 0.07 : -0.07;
    for (const y of [0.38, 0.78, 1.14]) {
      m.bar([xs[k] + 0.05, y, z], [xs[k + 1] - 0.05, y + r.r(-0.05, 0.05), z], 0.11, r.t(PLANK));
    }
  }
}

function shrine(s: Structure, m: Builder, g: Builder, r: Rng): void {
  const { w, h } = s;
  footing(m, r, w - 0.2, w - 0.2);
  m.box(w - 0.3, 0.25, w - 0.3, 0, 0, 0, r.t(STONE), { skip: BOT });
  m.box(w - 0.7, 0.25, w - 0.7, 0, 0.25, 0, r.t(STONE), { skip: BOT });
  const px = (w - 0.9) / 2 - 0.12;
  const postH = h * 0.5;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.box(0.3, postH, 0.3, sx * px, 0.5, sz * px, r.t(STONE), { skip: BOT });
  m.box(0.75, 0.9, 0.75, 0, 0.5, 0, r.t(STONE), { skip: BOT });
  m.cyl(0.22, 0.33, 0.2, 8, 0, 1.4, 0, r.t(IRON));
  m.cyl(0.04, 0.04, 0.22, 5, 0.0, 1.6, 0, 0.92);
  g.cyl(0.04, 0, 0.14, 5, 0, 1.82, 0, 1);
  const y0 = 0.5 + postH;
  m.box(w - 0.5, 0.2, w - 0.5, 0, y0, 0, r.t(TIMBER));
  m.prism(w, w, w * 0.45, w * 0.45, (h - y0) * 0.5, 0, y0 + 0.2, 0, r.t(THATCH));
  m.prism(w * 0.4, w * 0.4, 0.06, 0.06, (h - y0) * 0.45, 0, y0 + 0.2 + (h - y0) * 0.5, 0, r.t(THATCH));
}

function pillar(s: Structure, m: Builder, r: Rng): void {
  const { w, h } = s;
  footing(m, r, w, w);
  m.box(w, 0.5, w, 0, 0, 0, r.t(STONE), { skip: BOT });
  m.box(w - 0.4, 0.5, w - 0.4, 0, 0.5, 0, r.t(STONE));
  const capH = 1.4;
  const shaftTop = h - capH;
  const rows = Math.max(2, Math.round((shaftTop - 1) / 0.6));
  const rh = (shaftTop - 1) / rows;
  const sw = w - 0.9;
  for (let k = 0; k < rows; k++) {
    m.box(sw + r.r(0, 0.08), rh, sw + r.r(0, 0.08), r.r(-0.02, 0.02), 1 + k * rh, r.r(-0.02, 0.02), r.r(0.5, 0.65), { ry: r.r(-0.05, 0.05) });
  }
  m.box(w - 0.5, 0.4, w - 0.5, 0, shaftTop, 0, r.t(STONE));
  m.prism(w - 0.5, w - 0.5, w, w, 0.5, 0, shaftTop + 0.4, 0, r.t(STONE));
  m.box(w, 0.5, w, 0, shaftTop + 0.9, 0, r.t(STONE), { skip: BOT });
}

function brazier(s: Structure, m: Builder, g: Builder, r: Rng): void {
  const { h } = s;
  m.cyl(0.52, 0.5, 0.1, 8, 0, 0, 0, r.t(STONE));
  m.box(0.1, 2.5 + 0.9, 0.1, 0, -2.5, 0, r.t(IRON));
  for (let k = 0; k < 3; k++) {
    const an = (2 * PI * k) / 3 + 0.5;
    m.bar([Math.cos(an) * 0.42, 0.05, Math.sin(an) * 0.42], [Math.cos(an) * 0.2, h * 0.62, Math.sin(an) * 0.2], 0.08, r.t(IRON));
  }
  m.cyl(0.22, 0.46, 0.35, 8, 0, h * 0.62, 0, r.t(IRON), { skip: TOP });
  m.cyl(0.49, 0.49, 0.07, 8, 0, h * 0.62 + 0.3, 0, r.t(IRON), { skip: BOT | TOP });
  g.cyl(0.42, 0.42, 0.04, 8, 0, h * 0.62 + 0.3, 0, 1, { skip: BOT });
  flames(g, r, 0, h * 0.62 + 0.32, 0, 0.2, 0.35, 0.65, 4);
}

function crates(s: Structure, m: Builder, r: Rng): void {
  const sz = Math.min(0.8, s.h / 2 - 0.02);
  m.box(s.w - 0.2, 0.3, s.d - 0.2, 0, -0.3, 0, 0.3, { skip: BOT });
  const crate = (x: number, y: number, z: number, k: number): void => {
    const ry = r.r(-0.25, 0.25);
    const tone = r.t(PLANK);
    m.at(x, y, z, ry, () => {
      m.box(sz, sz, sz, 0, 0, 0, tone, { skip: BOT });
      for (const sx of [-1, 1]) {
        for (const q of [-1, 1]) m.box(0.07, sz + 0.02, 0.07, sx * (sz / 2), 0, q * (sz / 2), r.t(TIMBER), { skip: BOT });
      }
      void k;
    });
  };
  crate(-0.5, 0, -0.5, 0);
  crate(0.5, 0, -0.55, 1);
  crate(-0.45, 0, 0.55, 2);
  if (r.chance(0.8)) crate(-0.5, sz, -0.5, 3);
  m.cyl(0.4, 0.4, sz * 0.9, 10, 0.55, 0, 0.5, r.t(PLANK), { skip: BOT });
  for (const by of [0.15, sz * 0.9 - 0.2]) m.cyl(0.43, 0.43, 0.06, 10, 0.55, by, 0.5, r.t(IRON), { skip: TOP | BOT });
}

// ---- achados e marcos: covas, marcos, cabanas, carroças, forca, runas, botes, escória ----------

const BONE: Range = [0.84, 0.94];
const CLOTH: Range = [0.72, 0.85];
const SKIN: Range = [0.6, 0.88];
const EARTH: Range = [0.28, 0.38];

/** Alicerce escondido sob o chão (some no relevo): caixa sem tampa nem fundo, `depth` abaixo de y = 0. */
function skirt(m: Builder, w: number, d: number, depth = 2.5, tone = 0.4): void {
  m.box(w, depth, d, 0, -depth, 0, tone, { skip: TOP | BOT });
}

/** Roda de varas (aro de barras e raios) deitada no plano local xy, com o centro na origem. */
function wheelRing(m: Builder, r: Rng, R: number, thick: number): void {
  const n = 10;
  const phase = r.r(0, 1);
  const pts: V3[] = [];
  for (let k = 0; k < n; k++) {
    const an = phase + (2 * PI * k) / n;
    pts.push([R * Math.cos(an), R * Math.sin(an), 0]);
  }
  pts.forEach((p, k) => m.bar(p, pts[(k + 1) % n], thick, r.t(TIMBER)));
  for (let k = 0; k < n; k += 2) m.bar([0, 0, 0], pts[k], thick * 0.7, r.t(TIMBER));
  m.cyl(0.13, 0.13, 0.26, 7, 0, 0, -0.13, 0.2, { rx: PI / 2 });
}

/**
 * Esqueleto deitado ao longo de z, com a caveira em -z; `x`, `z` no chão.
 * Osso fino não desenha as tampas escondidas (com 66 esqueletos no vale as tampas de todas as barras eram ~7 mil triângulos em toda
 * cena), mas a ponta LIVRE e voltada pra cima ou pro lado leva a sua: sem ela, a menos de 2 m se via o oco da barra (a ponta do pé, da mão e a
 * traseira da espinha; a das costelas olha pro chão). A face de baixo das barras deitadas nunca se vê e sai: o saldo é de triângulos a menos.
 */
function skeleton(m: Builder, r: Rng, x: number, z: number): void {
  const ENDS = FRONT | BACK;
  m.box(0.22, 0.2, 0.26, x, 0.02, z - 0.85, r.t(BONE), { skip: BOT });
  for (const sx of [-1, 1]) m.box(0.06, 0.06, 0.04, x + sx * 0.06, 0.1, z - 0.72, HOLE, { skip: BOT });
  m.bar([x, 0.09, z - 0.65], [x + 0.03, 0.1, z + 0.55], 0.06, r.t(BONE), BOT | BACK); // a espinha: a ponta de trás fica à vista, a da frente entra no crânio
  for (let k = 0; k < 5; k++) {
    const zz = z - 0.5 + k * 0.17;
    for (const sx of [-1, 1]) {
      m.bar([x, 0.1, zz], [x + sx * 0.22, 0.2, zz + 0.04], 0.045, r.t(BONE), ENDS | BOT); // sobe da espinha: a ponta de dentro está na espinha
      m.bar([x + sx * 0.22, 0.2, zz + 0.04], [x + sx * 0.14, 0.03, zz + 0.07], 0.04, r.t(BONE), ENDS); // desce até o chão: a tampa de baixo olha pro chão e nunca se vê
    }
  }
  for (const sx of [-1, 1]) {
    m.bar([x + sx * 0.1, 0.06, z + 0.55], [x + sx * 0.16, 0.06, z + 1.15], 0.07, r.t(BONE), ENDS | BOT); // a perna, até o joelho
    m.bar([x + sx * 0.16, 0.06, z + 1.15], [x + sx * 0.3, 0.05, z + 1.65], 0.055, r.t(BONE), BOT | BACK); // a canela: a ponta do pé fica à vista
    m.bar([x + sx * 0.22, 0.07, z - 0.5], [x + sx * 0.55, 0.05, z - 0.05], 0.05, r.t(BONE), BOT | BACK); // o braço: a ponta da mão fica à vista
  }
}

function grave(s: Structure, m: Builder, r: Rng): void {
  const { w, d, h } = s;
  m.box(w * 0.62, 0.3, d * 0.72, 0, -0.3, 0.25, r.t(EARTH), { skip: TOP | BOT });
  // montinho de terra
  m.prism(w * 0.62, d * 0.72, w * 0.36, d * 0.52, 0.5, 0, 0, 0.25, r.t(EARTH));
  m.box(w * 0.3, 0.06, d * 0.4, 0, 0.5, 0.25, r.t(EARTH), { skip: BOT });
  // lápide torta na cabeceira, com uma cruz riscada
  m.frame(0, 0, -d / 2 + 0.5, r.r(-0.1, 0.05), r.r(-0.15, 0.15), r.r(0.12, 0.22), () => {
    const stoneH = h - 0.3;
    m.prism(0.9, 0.24, 0.74, 0.2, stoneH, 0, -0.2, 0, r.t(STONE));
    m.prism(0.74, 0.2, 0.34, 0.16, 0.3, 0, stoneH - 0.2, 0, r.t(STONE));
    m.box(0.07, 0.62, 0.04, 0, stoneH * 0.45, 0.12, 0.28, { skip: BACK | BOT });
    m.box(0.36, 0.07, 0.04, 0, stoneH * 0.45 + 0.34, 0.12, 0.28, { skip: BACK | BOT });
  });
  // montinho de pedras aos pés
  for (let k = 0; k < 5; k++) m.chunk(r, r.r(0.32, 0.46), r.r(-0.4, 0.4), 0, d / 2 - 0.55 + r.r(-0.15, 0.2), r.t(STONE), 0.4);
  for (let k = 0; k < 2; k++) m.chunk(r, r.r(0.28, 0.36), r.r(-0.2, 0.2), 0.3, d / 2 - 0.5 + r.r(-0.1, 0.1), r.t(STONE), 0.4);
  m.chunk(r, 0.26, r.r(-0.08, 0.08), 0.55, d / 2 - 0.5, r.t(STONE), 0.3);
}

function cairn(s: Structure, m: Builder, r: Rng): void {
  const { w, h } = s;
  skirt(m, w * 0.8, w * 0.8);
  m.cyl(w * 0.4, w * 0.18, h * 0.82, 7, 0, 0, 0, r.t(STONE_DARK));
  // fiadas de pedras soltas, cada uma menor e mais fechada
  const layers: readonly (readonly [number, number, number, number])[] = [
    [6, w * 0.3, w * 0.46, 0],
    [5, w * 0.2, w * 0.4, h * 0.22],
    [4, w * 0.13, w * 0.34, h * 0.42],
    [3, w * 0.07, w * 0.3, h * 0.6],
  ];
  for (const [n, rad, size, y] of layers) {
    const a0 = r.r(0, 2 * PI);
    for (let k = 0; k < n; k++) {
      const an = a0 + (2 * PI * k) / n + r.r(-0.2, 0.2);
      m.chunk(r, size * r.r(0.85, 1.1), Math.sin(an) * rad, y, Math.cos(an) * rad, r.t(STONE), 0.35);
    }
  }
  m.chunk(r, w * 0.24, r.r(-0.05, 0.05), h * 0.76, r.r(-0.05, 0.05), r.t(STONE), 0.25);
  // laje fina em pé no topo
  m.prism(0.34, 0.16, 0.2, 0.12, h * 0.16, 0, h * 0.84, 0, r.t(STONE), { ry: r.r(0, PI), rz: r.r(-0.15, 0.15) });
}

function hut(s: Structure, m: Builder, g: Builder, r: Rng): void {
  const { w, h } = s;
  const hw = w / 2 - 0.55; // meia largura da parede
  const base = 0.45;
  const rowH = 0.4;
  const rows = 5;
  const top = base + rows * rowH;
  skirt(m, 2 * hw + 0.5, 2 * hw + 0.5);
  m.frame(0, 0, 0, r.r(-0.03, 0.03), r.r(-0.05, 0.05), r.r(0.02, 0.05), () => {
    // base de pedra solta
    m.box(2 * hw + 0.4, base, 2 * hw + 0.4, 0, 0, 0, r.t(STONE_DARK), { skip: BOT });
    for (let k = 0; k < 10; k++) {
      const an = (2 * PI * k) / 10 + r.r(-0.15, 0.15);
      const e = hw + 0.25;
      const c = Math.max(-e, Math.min(e, Math.cos(an) * e * 1.4));
      const q = Math.max(-e, Math.min(e, Math.sin(an) * e * 1.4));
      m.chunk(r, r.r(0.4, 0.6), c, 0, q, r.t(STONE), 0.3);
    }
    // paredes de toras: as de trás e dos lados inteiras, a da frente com o vão da porta
    const L = 2 * hw + 0.6;
    const door = 0.5;
    for (let k = 0; k < rows; k++) {
      const yc = base + (k + 0.5) * rowH;
      const t = r.t(TIMBER);
      m.cyl(0.2, 0.2, L, 6, 0, yc - L / 2, -hw, t, { rz: PI / 2 });
      for (const sx of [-1, 1]) m.cyl(0.2, 0.2, L, 6, sx * hw, yc + 0.2 - L / 2, 0, r.t(TIMBER), { rx: PI / 2 });
      if (k === rows - 1) {
        m.cyl(0.2, 0.2, L, 6, 0, yc - L / 2, hw, r.t(TIMBER), { rz: PI / 2 });
      } else {
        const segL = hw + 0.3 - door;
        for (const sx of [-1, 1]) m.cyl(0.2, 0.2, segL, 6, sx * (door + segL / 2), yc - segL / 2, hw, r.t(TIMBER), { rz: PI / 2 });
      }
    }
    // porta (vão escuro e batentes) e janelinha
    m.box(2 * door - 0.1, base + 4 * rowH - 0.05, 0.1, 0, base * 0.4, hw + 0.02, HOLE);
    for (const sx of [-1, 1]) m.box(0.14, base + 4 * rowH, 0.2, sx * (door + 0.02), 0, hw + 0.18, r.t(TIMBER));
    m.box(0.6, 0.5, 0.1, 1.15, 1.05, hw + 0.2, 0.15);
    // telhado de duas águas, de sapê
    const a = 1.3;
    const th = 0.45;
    const ridge = top + 1.15;
    const cx = a * Math.cos(th);
    const cy = ridge - a * Math.sin(th);
    for (const sx of [-1, 1]) m.box(2 * a, 0.16, 2 * hw + 1.1, sx * cx, cy - 0.08, 0, r.t(THATCH), { rz: -sx * th });
    m.box(0.2, 0.2, 2 * hw + 1.2, 0, ridge - 0.1, 0, r.t(TIMBER));
    const e = 2 * a * Math.cos(th) - 0.05;
    for (const sz of [-1, 1]) m.quad2([-e, top, sz * (hw + 0.05)], [e, top, sz * (hw + 0.05)], [0, ridge - 0.05, sz * (hw + 0.05)], [0, ridge - 0.05, sz * (hw + 0.05)], r.t(PLANK));
    // chaminé de pedra no canto de trás, saindo acima do telhado
    const cxh = hw - 0.3;
    const czh = -hw + 0.3;
    const chH = h - 0.1;
    let y = 0;
    for (let k = 0; k < 4; k++) {
      const hh = chH / 4;
      m.prism(0.85 - k * 0.05, 0.85 - k * 0.05, 0.8 - k * 0.05, 0.8 - k * 0.05, hh, cxh + r.r(-0.03, 0.03), y, czh + r.r(-0.03, 0.03), r.t(STONE), { ry: r.r(-0.1, 0.1), skip: k === 0 ? BOT : 0 });
      y += hh;
    }
    m.box(1.0, 0.12, 1.0, cxh, chH, czh, r.t(STONE_DARK));
    m.box(0.45, 0.02, 0.45, cxh, chH + 0.12, czh, HOLE);
    // brasa na boca da chaminé
    g.box(0.3, 0.05, 0.3, cxh, chH + 0.12, czh, 1);
  });
  // luz de dentro, na janelinha
  g.box(0.42, 0.34, 0.04, 1.15, 1.13, hw + 0.27, 1);
}

function wreck(m: Builder, r: Rng): void {
  skirt(m, 2.0, 3.4, 0.3, 0.28);
  const tilt = 1.3 + r.r(-0.08, 0.08);
  const L = 3.0;
  const bw = 0.75;
  // carroça deitada de lado: monta em pé num quadro e gira em torno de z
  m.frame(0, 0.74, 0, 0, 0, tilt, () => {
    for (let k = 0; k < 4; k++) {
      if (k === 2 && r.chance(0.5)) continue;
      m.box(0.34, 0.08, L, -0.51 + k * 0.34, 0, 0, r.t(PLANK), { skip: BOT });
    }
    m.box(0.08, 0.45, L, -bw, 0, 0, r.t(PLANK), { skip: BOT });
    m.box(0.08, 0.38, L * 0.6, bw, 0, -L * 0.2, r.t(PLANK), { skip: BOT });
    m.box(2 * bw, 0.45, 0.08, 0, 0, -L / 2 + 0.04, r.t(PLANK), { skip: BOT });
    m.box(2 * bw, 0.22, 0.08, 0, 0, L / 2 - 0.04, r.t(PLANK), { skip: BOT });
    m.bar([-0.85, -0.45, 0], [0.85, -0.45, 0], 0.11, r.t(TIMBER));
    m.bar([0.05, -0.4, L / 2], [0.12, -0.5, L / 2 + 0.95], 0.1, r.t(TIMBER));
    m.bar([0, -0.4, L / 2], [-0.3, -0.45, L / 2 + 0.7], 0.08, r.t(TIMBER));
    // a roda que ficou no eixo, de pé no alto (a outra soltou-se)
    m.at(0.95, -0.45, 0, PI / 2, () => wheelRing(m, r, 0.6, 0.1));
  });
  // a roda solta, deitada no chão
  m.at(-1.35, 0.1, 0.9, 0, () => m.frame(0, 0, 0, PI / 2, 0, 0, () => wheelRing(m, r, 0.55, 0.1)));
  skeleton(m, r, 1.3, -0.5);
  // um saco de pano rasgado
  m.prism(0.5, 0.36, 0.3, 0.24, 0.3, -0.2, 0, -1.55, r.t(CLOTH), { ry: 0.5 });
}

function gallows(s: Structure, m: Builder, r: Rng): void {
  const { w, h } = s;
  const px = -w / 2 + 0.55;
  // plataforma de tábuas com degrau e alçapão
  m.box(w - 0.3, 0.4, 1.7, 0.1, 0, 0, r.t(PLANK), { skip: BOT });
  m.box(0.7, 0.2, 1.1, w / 2 - 0.1, 0, 0, r.t(PLANK), { skip: BOT });
  m.box(0.9, 0.02, 0.9, px + 2.0, 0.4, 0, HOLE, { skip: BOT });
  for (let k = 0; k < 4; k++) m.box(0.05, 0.1, 1.7, -1.0 + k * 0.7, 0.4, 0, r.t(TIMBER), { skip: BOT });
  // poste, viga, escora
  m.box(0.42, h + 2.5 - 0.1, 0.42, px, -2.5, 0, r.t(TIMBER), { rz: r.r(-0.015, 0.015) });
  m.prism(0.56, 0.56, 0.36, 0.36, 0.1, px, h - 0.1, 0, r.t(TIMBER));
  m.bar([px, h - 0.45, 0], [px + 2.45, h - 0.5, 0], 0.3, r.t(TIMBER));
  m.bar([px, h - 1.75, 0], [px + 1.15, h - 0.55, 0], 0.2, r.t(TIMBER));
  m.box(0.34, 0.14, 0.34, px + 2.45, h - 0.57, 0, r.t(TIMBER));
  // corda, laço e um saco de pano pendurado
  const rx = px + 2.0;
  m.bar([rx, h - 0.6, 0], [rx, h - 1.6, 0], 0.05, 0.22);
  const n = 8;
  for (let k = 0; k < n; k++) {
    const a0 = (2 * PI * k) / n;
    const a1 = (2 * PI * (k + 1)) / n;
    m.bar([rx + 0.2 * Math.cos(a0), h - 1.8 + 0.2 * Math.sin(a0), 0], [rx + 0.2 * Math.cos(a1), h - 1.8 + 0.2 * Math.sin(a1), 0], 0.05, 0.22);
  }
  m.prism(0.42, 0.3, 0.26, 0.2, 0.95, rx, h - 2.8, 0, r.t(CLOTH), { rz: 0.06 });
}

function runestone(s: Structure, m: Builder, g: Builder, r: Rng): void {
  const { w, d, h } = s;
  const k = h / 4.6;
  // seções: base larga, meio e ponta; a frente (+z) de cada altura segue o tronco de pirâmide
  const segs: readonly (readonly [number, number, number, number, number])[] = [
    [w, d * 0.92, w * 0.85, d * 0.8, 2.0 * k],
    [w * 0.85, d * 0.8, w * 0.68, d * 0.68, 1.6 * k],
    [w * 0.68, d * 0.68, w * 0.28, d * 0.34, 1.0 * k],
  ];
  const zf = (y: number): number => {
    let y0 = 0;
    for (const [, db, , dt, hh] of segs) {
      if (y <= y0 + hh) return (db + (dt - db) * ((y - y0) / hh)) / 2;
      y0 += hh;
    }
    return segs[2][3] / 2;
  };
  skirt(m, w * 0.95, d * 0.9);
  let y = 0;
  segs.forEach(([wb, db, wt, dt, hh], i) => {
    m.prism(wb, db, wt, dt, hh, 0, y, 0, r.t(STONE), { skip: i === 0 ? BOT : 0 });
    y += hh;
  });
  for (let q = 0; q < 4; q++) m.chunk(r, r.r(0.3, 0.5), r.r(-w * 0.45, w * 0.45), 0, r.r(-0.2, 0.2) + (q % 2 ? 0.3 : -0.3), r.t(STONE), 0.4);
  // sulcos que brilham: um traço central, uma barra de fenda e três runas
  const gz = (yy: number): number => zf(yy) + 0.03;
  const line = (x0: number, y0: number, x1: number, y1: number): void => g.bar([x0, y0, gz(y0)], [x1, y1, gz(y1)], 0.07, 1, FRONT | BACK);
  line(0, 0.9 * k, 0, 4.0 * k);
  line(-0.7 * k, 2.0 * k, 0.7 * k, 2.0 * k);
  line(-0.35 * k, 1.2 * k, -0.35 * k, 1.8 * k);
  line(-0.35 * k, 1.8 * k, 0.1 * k, 1.5 * k);
  line(0.35 * k, 2.4 * k, 0.35 * k, 3.1 * k);
  line(0.35 * k, 3.1 * k, -0.1 * k, 2.75 * k);
  line(0, 3.3 * k, -0.4 * k, 3.8 * k);
  line(0, 3.3 * k, 0.4 * k, 3.8 * k);
}

/** Casco de bote por seções: o seed par o vira de cabeça pra baixo (emborcado), ímpar deixa de pé. */
function boat(s: Structure, m: Builder, r: Rng): void {
  const { w, d, h } = s;
  const over = s.seed % 2 === 0;
  const N = 12;
  const half = d / 2 - 0.1;
  const bm = w / 2 - 0.1;
  const flip = (y: number): number => (over ? h - y : y);
  const sec = (u: number): { b: number; gy: number; ky: number } => ({
    b: bm * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), 2.2)), 0.55),
    gy: h * 0.62 + h * 0.38 * u * u,
    ky: 0.14 + 0.32 * u * u,
  });
  const pt = (u: number, side: number, lvl: number): V3 => {
    const q = sec(u);
    // lvl 0 = borda, 1 = meio, 2 = quilha
    const y = lvl === 0 ? q.gy : lvl === 1 ? q.ky + (q.gy - q.ky) * 0.35 : q.ky;
    const x = lvl === 0 ? q.b : lvl === 1 ? q.b * 0.72 : 0;
    return [side * x, flip(y), u * half];
  };
  skirt(m, w * 0.6, d * 0.5, 0.3, 0.28);
  for (let k = 0; k < N; k++) {
    const u0 = -1 + (2 * k) / N;
    const u1 = -1 + (2 * (k + 1)) / N;
    for (const side of [-1, 1]) {
      for (let lvl = 0; lvl < 2; lvl++) {
        m.quad2(pt(u0, side, lvl), pt(u1, side, lvl), pt(u1, side, lvl + 1), pt(u0, side, lvl + 1), (k + lvl) % 2 ? r.r(0.42, 0.5) : r.r(0.3, 0.38));
      }
    }
    // borda do casco
    for (const side of [-1, 1]) m.bar(pt(u0, side, 0), pt(u1, side, 0), 0.07, r.t(TIMBER));
  }
  if (over) {
    // quilha por cima e dois calços de pedra sob a borda, no meio
    m.bar(pt(-0.9, 1, 2), pt(0.9, 1, 2), 0.09, r.t(TIMBER));
    for (const side of [-1, 1]) m.chunk(r, 0.5, side * bm * 0.9, 0, 0.3 * side, r.t(STONE), 0.3);
  } else {
    // bancos, um remo no fundo e a ponta da proa
    for (const u of [-0.4, 0.1, 0.55]) {
      const q = sec(u);
      m.box(2 * q.b * 0.92, 0.07, 0.26, 0, q.gy * 0.72, u * half, r.t(PLANK));
    }
    m.bar([-0.35, 0.3, -1.6], [0.4, 0.36, 1.2], 0.07, r.t(PLANK));
    m.box(0.1, 0.04, 0.55, 0.42, 0.37, 1.45, r.t(PLANK), { ry: 0.2 });
  }
}

function slag(s: Structure, m: Builder, r: Rng): void {
  const { w, d, h } = s;
  skirt(m, w * 0.85, d * 0.85);
  m.prism(w * 0.86, d * 0.86, w * 0.58, d * 0.58, h * 0.46, 0, 0, 0, r.t([0.25, 0.32]));
  m.prism(w * 0.56, d * 0.56, w * 0.26, d * 0.28, h * 0.4, 0.1, h * 0.44, 0.05, r.t([0.25, 0.34]), { ry: r.r(-0.3, 0.3) });
  // blocos de escória e pedaços de minério claro espalhados pela encosta
  for (let q = 0; q < 26; q++) {
    const an = r.r(0, 2 * PI);
    const rad = r.r(0.04, 0.44);
    const yy = Math.max(0, h * 0.82 * (1 - rad / 0.46)) * r.r(0.55, 1);
    const ore = q % 6 === 0;
    m.chunk(r, r.r(0.45, ore ? 0.7 : 1.0), Math.cos(an) * rad * w, yy, Math.sin(an) * rad * d, ore ? r.r(0.66, 0.82) : r.r(0.12, 0.45), 0.45);
  }
  // duas escoras velhas saindo do monte
  m.bar([-w * 0.2, 0.2, -d * 0.1], [-w * 0.3, h * 0.7, -d * 0.2], 0.2, r.t(TIMBER));
  m.bar([w * 0.18, 0.4, d * 0.12], [w * 0.28, h * 0.55, d * 0.24], 0.18, r.t(TIMBER));
}

function rails(s: Structure, m: Builder, r: Rng): void {
  const { d } = s;
  const e = d / 2 - 0.3;
  // dormentes sobre uma camada de cascalho; um falta e dois estão tortos
  for (let z = -e + 0.2; z < e - 0.4; z += 0.6) {
    if (r.chance(0.12)) continue;
    m.box(1.5, 0.4, 0.2, 0, -0.3, z, r.t(TIMBER), { skip: BOT, ry: r.r(-0.06, 0.06) });
  }
  for (const sx of [-1, 1]) {
    m.bar([sx * 0.55, 0.14, -e], [sx * 0.55, 0.14, e - 0.8], 0.1, r.t(IRON));
    // a ponta do trilho entortou pra cima
    m.bar([sx * 0.55, 0.14, e - 0.8], [sx * 0.5, 0.55, e], 0.1, r.t(IRON));
  }
  m.box(1.4, 0.4, 0.3, 0, 0, -e - 0.05, r.t(TIMBER));
  // o vagonete saiu dos trilhos, com carga de minério
  m.frame(0.1, 0, d / 2 - 2.6, 0, 0.3, 0.08, () => {
    m.prism(1.1, 1.6, 1.5, 1.9, 0.7, 0, 0.3, 0, r.t(PLANK));
    m.box(0.07, 0.55, 1.9, -0.76, 0.3, 0, r.t(IRON), { skip: BOT });
    m.box(0.07, 0.55, 1.9, 0.76, 0.3, 0, r.t(IRON), { skip: BOT });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.cyl(0.22, 0.22, 0.12, 8, sx * 0.62, 0.16, sz * 0.55, r.t(IRON), { rz: PI / 2 });
    for (let k = 0; k < 4; k++) m.chunk(r, r.r(0.3, 0.46), r.r(-0.4, 0.4), 0.95, r.r(-0.6, 0.6), r.r(0.3, 0.5), 0.4);
  });
}

/** Caveira de lobo no alto de uma estaca (focinho pra +z local). */
function wolfSkull(m: Builder, r: Rng, x: number, y: number, z: number, ry: number): void {
  m.at(x, y, z, ry, () => {
    m.box(0.26, 0.2, 0.3, 0, 0, -0.08, r.t(BONE));
    m.prism(0.13, 0.14, 0.09, 0.1, 0.12, 0, 0, 0.2, r.t(BONE), { rx: 0.1 });
    m.box(0.11, 0.05, 0.26, 0, -0.07, 0.14, r.t(BONE));
    for (const sx of [-1, 1]) {
      m.box(0.07, 0.07, 0.05, sx * 0.08, 0.08, 0.06, HOLE);
      m.box(0.025, 0.07, 0.025, sx * 0.04, -0.05, 0.3, r.t(BONE));
      m.prism(0.08, 0.1, 0.03, 0.06, 0.12, sx * 0.12, 0.17, -0.12, r.t(BONE), { rz: -sx * 0.2 });
    }
  });
}

function hides(s: Structure, m: Builder, r: Rng): void {
  const { w, h } = s;
  const px = w / 2 - 0.35;
  for (const sx of [-1, 1]) m.box(0.2, h + 2.5, 0.2, sx * px, -2.5, 0, r.t(TIMBER));
  m.bar([-px - 0.1, h - 0.15, 0], [px + 0.1, h - 0.15, 0], 0.14, r.t(TIMBER));
  m.bar([-px, 0.45, 0], [px, 0.45, 0], 0.1, r.t(TIMBER));
  // três peles esticadas em molduras de varas, com amarras nos cantos
  for (let k = 0; k < 3; k++) {
    const cx = (k - 1) * 1.2;
    const y0 = 0.6;
    const y1 = h - 0.3;
    const jl = r.r(-0.06, 0.06);
    const jr = r.r(-0.06, 0.06);
    const z = r.r(-0.03, 0.03);
    m.quad2([cx - 0.46, y0 + jl, z], [cx + 0.46, y0 + jr, z], [cx + 0.42, y1, z + 0.03], [cx - 0.42, y1 - jl, z + 0.03], r.t(SKIN));
    m.quad2([cx - 0.3, y0 + 0.4, z + 0.01], [cx + 0.25, y0 + 0.45, z + 0.01], [cx + 0.2, y0 + 1.0, z + 0.02], [cx - 0.25, y0 + 0.9, z + 0.02], r.r(0.4, 0.55));
    m.bar([cx - 0.5, y0, z + 0.05], [cx + 0.5, y0, z + 0.05], 0.05, r.t(TIMBER));
    m.bar([cx - 0.45, y1, z + 0.05], [cx + 0.45, y1, z + 0.05], 0.05, r.t(TIMBER));
    m.bar([cx - 0.5, y0, z + 0.05], [cx - 0.45, y1, z + 0.05], 0.05, r.t(TIMBER));
    m.bar([cx + 0.5, y0, z + 0.05], [cx + 0.45, y1, z + 0.05], 0.05, r.t(TIMBER));
    for (const sx of [-1, 1]) m.box(0.07, 0.07, 0.07, cx + sx * 0.46, y1, z + 0.06, 0.15);
  }
  // estacas com caveiras de lobo na frente
  for (const sx of [-1, 1]) {
    const x = sx * (px - 0.15);
    m.box(0.1, 1.55 + 2.5, 0.1, x, -2.5, 0.55, r.t(TIMBER));
    wolfSkull(m, r, x, 1.55, 0.55, r.r(-0.5, 0.5));
  }
}

function beacon(s: Structure, m: Builder, g: Builder, r: Rng): void {
  const { w, h } = s;
  skirt(m, 1.0, 1.0);
  m.cyl(0.95, 0.7, 0.6, 8, 0, 0, 0, r.t(STONE_DARK));
  for (let k = 0; k < 6; k++) {
    const an = (2 * PI * k) / 6 + r.r(-0.2, 0.2);
    m.chunk(r, r.r(0.4, 0.55), Math.sin(an) * 0.85, 0, Math.cos(an) * 0.85, r.t(STONE), 0.3);
  }
  // poste fino que afina pra cima e quatro escoras
  m.prism(0.55, 0.55, 0.34, 0.34, h - 1.5, 0, 0.5, 0, r.t(TIMBER));
  for (let k = 0; k < 4; k++) {
    const an = (PI * k) / 2 + PI / 4;
    m.bar([Math.sin(an) * (w / 2 - 0.1), 0.2, Math.cos(an) * (w / 2 - 0.1)], [Math.sin(an) * 0.2, Math.min(h * 0.25, 4), Math.cos(an) * 0.2], 0.16, r.t(TIMBER));
  }
  // escada de mão de um lado
  const top = h - 1.1;
  for (const sx of [-1, 1]) m.bar([sx * 0.2, 0.6, 0.38], [sx * 0.2, top, 0.34], 0.07, r.t(TIMBER));
  for (let y = 1.0; y < top; y += 0.7) m.box(0.46, 0.06, 0.07, 0, y, 0.36, r.t(TIMBER));
  // plataforma e o cesto de ferro
  m.box(1.5, 0.12, 1.5, 0, h - 1.15, 0, r.t(PLANK));
  m.cyl(0.4, 0.78, 0.95, 8, 0, h - 1.05, 0, r.t(IRON), { skip: TOP });
  m.cyl(0.82, 0.82, 0.08, 8, 0, h - 0.2, 0, r.t(IRON), { skip: BOT | TOP });
  for (let k = 0; k < 4; k++) {
    const an = (PI * k) / 2;
    m.bar([Math.sin(an) * 0.45, h - 1.0, Math.cos(an) * 0.45], [Math.sin(an) * 0.8, h - 0.15, Math.cos(an) * 0.8], 0.06, 0.15);
  }
  g.cyl(0.74, 0.74, 0.05, 8, 0, h - 0.18, 0, 1, { skip: BOT });
  flames(g, r, 0, h - 0.15, 0, 0.45, 0.7, 1.2, 6);
}

function chest(s: Structure, m: Builder, r: Rng): void {
  const { w, d, h } = s;
  m.box(w - 0.1, 0.3, d - 0.1, 0, -0.3, 0, 0.3, { skip: TOP | BOT });
  const bodyH = h * 0.55;
  m.box(w - 0.1, bodyH, d - 0.1, 0, 0, 0, r.t(PLANK), { skip: BOT });
  // tampa de dorso curvo (tronco de pirâmide) e fitas de ferro
  m.prism(w - 0.1, d - 0.1, w - 0.14, d * 0.4, h - bodyH, 0, bodyH, 0, r.t(PLANK));
  for (const sx of [-1, 1]) {
    m.box(0.1, bodyH + 0.02, d - 0.02, sx * w * 0.32, 0, 0, r.t(IRON), { skip: BOT });
    m.prism(0.1, d - 0.08, 0.1, d * 0.4 - 0.04, h - bodyH + 0.02, sx * w * 0.32, bodyH, 0, r.t(IRON));
  }
  m.box(0.16, 0.2, 0.05, 0, bodyH - 0.1, d / 2 - 0.02, r.t(IRON));
  m.box(0.04, 0.08, 0.02, 0, bodyH - 0.12, d / 2 + 0.01, HOLE);
}

function banner(s: Structure, m: Builder, r: Rng): void {
  const { w, h } = s;
  const px = -w / 2 + 0.2;
  m.box(0.16, h + 2.5 - 0.6, 0.16, px, -2.5, 0, r.t(TIMBER));
  for (let k = 0; k < 3; k++) {
    const an = (2 * PI * k) / 3 + r.r(0, 1);
    m.chunk(r, r.r(0.3, 0.45), px + Math.sin(an) * 0.3, 0, Math.cos(an) * 0.3, r.t(STONE), 0.3);
  }
  m.prism(0.22, 0.22, 0.02, 0.02, 0.6, px, h - 0.6, 0, r.t(IRON));
  const yTop = h - 1.0;
  m.bar([px, yTop + 0.05, 0], [px + w - 0.3, yTop + 0.05, 0], 0.09, r.t(TIMBER));
  // pano em tiras de comprimentos diferentes (rasgado), com uma ondulação e um losango escuro
  const cols = 6;
  const cw = (w - 0.4) / cols;
  for (let k = 0; k < cols; k++) {
    const x0 = px + 0.1 + k * cw;
    const len = k === 2 ? r.r(0.7, 1.0) : r.r(1.4, 2.5);
    const z0 = 0.09 * Math.sin(k * 1.1);
    const z1 = 0.09 * Math.sin(k * 1.1 + 1.4);
    m.quad2([x0, yTop, z0], [x0 + cw * 0.98, yTop, z1], [x0 + cw * 0.9, yTop - len, z1 + 0.04], [x0 + cw * 0.08, yTop - len * r.r(0.85, 1), z0 + 0.04], r.t(CLOTH));
  }
  const ec = px + 0.1 + cw * 3;
  m.quad2([ec, yTop - 0.35, 0.1], [ec + 0.3, yTop - 0.75, 0.1], [ec, yTop - 1.15, 0.1], [ec - 0.3, yTop - 0.75, 0.1], 0.22);
}

function statue(s: Structure, m: Builder, r: Rng): void {
  const { w, h } = s;
  const broken = s.seed % 5 === 0;
  const k = h / 4;
  footing(m, r, w, w);
  m.box(w, 0.5, w, 0, 0, 0, r.t(STONE), { skip: BOT });
  m.prism(w - 0.3, w - 0.3, w - 0.5, w - 0.5, 0.7, 0, 0.5, 0, r.t(STONE));
  const y0 = 1.2;
  // pernas, saia da túnica, tronco (cortado no meio se quebrada)
  for (const sx of [-1, 1]) m.prism(0.4, 0.42, 0.36, 0.38, 1.0 * k, sx * 0.24, y0, 0, r.t(STONE), { ry: sx * 0.05 });
  m.prism(1.0, 0.62, 0.84, 0.5, 0.4 * k, 0, y0 + 0.85 * k, 0, r.t(STONE));
  const torsoTop = broken ? 3.0 : 3.3;
  m.prism(0.86, 0.5, 1.0, 0.56, (torsoTop - (y0 + 1.1 * k)) * 1, 0, y0 + 1.1 * k, 0, r.t(STONE), { rz: broken ? 0.05 : 0 });
  // escudo no braço esquerdo e a espada grande fincada na frente
  m.box(0.14, 0.85, 0.66, -0.66, y0 + 1.0 * k, 0.12, r.t(STONE_DARK));
  m.prism(0.2, 0.2, 0.1, 0.1, 0.1, -0.74, y0 + 1.35 * k, 0.12, r.t(STONE), { rz: PI / 2 });
  m.bar([0.56, y0 + 0.1, 0.34], [0.56, y0 + 1.7 * k, 0.34], 0.13, r.t(STONE_DARK));
  m.box(0.62, 0.12, 0.14, 0.56, y0 + 1.7 * k, 0.34, r.t(STONE));
  if (!broken) {
    m.box(1.3, 0.3, 0.56, 0, 3.0, 0, r.t(STONE));
    m.box(0.28, 0.2, 0.28, 0, 3.3, 0, r.t(STONE_DARK));
    // elmo liso, sem rosto
    m.prism(0.46, 0.5, 0.38, 0.42, 0.5, 0, 3.4, 0, r.t(STONE));
    m.prism(0.38, 0.42, 0.1, 0.12, 0.2, 0, 3.9, 0, r.t(STONE));
  } else {
    // a cabeça rolou pro pé do pedestal
    m.at(w * 0.42, 0, w * 0.62, 0.6, () => m.prism(0.46, 0.5, 0.38, 0.42, 0.5, 0, 0, 0, r.t(STONE), { rz: 1.35 }));
  }
}

// ---- despacho --------------------------------------------------------------------------------

// ---- miúdos: erva, ossada com alforje e toca (achados pequenos, ver `lib/world/minor.ts`) -------------

function herb(s: Structure, m: Builder, r: Rng): void {
  const { w, h } = s;
  m.box(w * 0.6, 0.3, w * 0.6, 0, -0.3, 0, r.t(EARTH), { skip: TOP | BOT });
  // talos finos que abrem em leque, cada um com um botão claro na ponta
  const n = 7;
  for (let k = 0; k < n; k++) {
    const an = (2 * PI * k) / n + r.r(-0.3, 0.3);
    const lean = r.r(0.12, 0.3) * w;
    const top = h * r.r(0.75, 1);
    const tip: V3 = [Math.sin(an) * lean, top, Math.cos(an) * lean];
    m.bar([Math.sin(an) * 0.04, 0, Math.cos(an) * 0.04], tip, 0.045, r.t(CLOTH));
    m.box(0.11, 0.1, 0.11, tip[0], top - 0.02, tip[2], 0.92, { skip: BOT });
  }
}

function bones(s: Structure, m: Builder, r: Rng): void {
  const { w } = s;
  m.box(w * 0.7, 0.3, 1.6, 0, -0.3, 0, r.t(EARTH), { skip: TOP | BOT });
  skeleton(m, r, 0, -0.3);
  // o alforje de couro, caído junto ao peito, com a tira e a aba
  m.at(w * 0.3, 0, -0.35, r.r(-0.4, 0.4), () => {
    m.prism(0.42, 0.3, 0.3, 0.2, 0.36, 0, 0, 0, r.t(IRON));
    m.box(0.3, 0.05, 0.16, 0, 0.3, 0.03, r.t(PLANK), { skip: BOT });
    m.bar([-0.2, 0.08, 0.02], [-0.55, 0.04, 0.3], 0.04, r.t(PLANK));
  });
}

function den(s: Structure, m: Builder, r: Rng): void {
  const { w, d, h } = s;
  m.box(w * 0.8, 0.3, d * 0.8, 0, -0.3, 0, r.t(EARTH), { skip: TOP | BOT });
  const top = h * 0.88;
  m.prism(w * 0.92, d * 0.92, w * 0.5, d * 0.5, top, 0, 0, 0, r.t(EARTH));
  m.box(w * 0.4, 0.06, d * 0.4, 0, top, 0, r.t(EARTH), { skip: BOT });
  // a boca escura na frente, com duas pedras de cada lado e ossinhos no chão
  m.box(0.74, 0.42, 0.2, 0, 0, d * 0.4, HOLE);
  for (const sx of [-1, 1]) m.chunk(r, r.r(0.22, 0.32), sx * 0.55, 0, d * 0.4 + r.r(-0.05, 0.08), r.t(STONE_DARK), 0.3);
  m.box(0.14, 0.04, 0.05, r.r(-0.3, 0.3), 0, d * 0.5, r.t(BONE), { ry: r.r(0, PI), skip: BOT });
}

function assertNever(k: never): never {
  throw new Error(`construção desconhecida: ${String(k)}`);
}

/**
 * Modelo de uma construção em coordenadas LOCAIS: centrada em x = z = 0, base em y = 0, sem giro
 * (o mundo aplica posição e `rot`). Ocupa a planta w (x) × d (z) e a altura h da `Structure`.
 * Os detalhes variam com `s.seed`. Atributos: position, normal, color. Não indexada.
 */
export function buildStructure(s: Structure): ModelParts {
  const m = new Builder();
  const g = new Builder();
  const r = makeRng(s.seed);
  switch (s.kind) {
    case "house":
      house(s, m, r);
      break;
    case "longhouse":
      longhouse(s, m, r);
      break;
    case "forge":
      forge(s, m, g, r);
      break;
    case "mill":
      mill(s, m, r);
      break;
    case "palisade":
      palisade(s, m, r);
      break;
    case "gate":
      gate(s, m, r);
      break;
    case "tower":
      tower(s, m, r);
      break;
    case "ruinWall":
      ruinWall(s, m, r);
      break;
    case "ruinTower":
      ruinTower(s, m, r);
      break;
    case "standingStone":
      standingStone(s, m, r);
      break;
    case "barrow":
      barrow(s, m, r);
      break;
    case "mineEntrance":
      mineEntrance(s, m, g, r);
      break;
    case "tent":
      tent(s, m, r);
      break;
    case "campfire":
      campfire(s, m, g, r);
      break;
    case "rack":
      rack(s, m, r);
      break;
    case "well":
      well(s, m, r);
      break;
    case "cart":
      cart(s, m, r);
      break;
    case "signpost":
      signpost(s, m, r);
      break;
    case "bridge":
      bridge(s, m, r);
      break;
    case "dock":
      dock(s, m, r);
      break;
    case "fence":
      fence(s, m, r);
      break;
    case "shrine":
      shrine(s, m, g, r);
      break;
    case "pillar":
      pillar(s, m, r);
      break;
    case "brazier":
      brazier(s, m, g, r);
      break;
    case "crates":
      crates(s, m, r);
      break;
    case "grave":
      grave(s, m, r);
      break;
    case "cairn":
      cairn(s, m, r);
      break;
    case "hut":
      hut(s, m, g, r);
      break;
    case "wreck":
      wreck(m, r);
      break;
    case "gallows":
      gallows(s, m, r);
      break;
    case "runestone":
      runestone(s, m, g, r);
      break;
    case "boat":
      boat(s, m, r);
      break;
    case "slag":
      slag(s, m, r);
      break;
    case "rails":
      rails(s, m, r);
      break;
    case "hides":
      hides(s, m, r);
      break;
    case "beacon":
      beacon(s, m, g, r);
      break;
    case "chest":
      chest(s, m, r);
      break;
    case "banner":
      banner(s, m, r);
      break;
    case "statue":
      statue(s, m, r);
      break;
    case "herb":
      herb(s, m, r);
      break;
    case "bones":
      bones(s, m, r);
      break;
    case "den":
      den(s, m, r);
      break;
    default:
      return assertNever(s.kind);
  }
  return { solid: m.build(), glow: g.triCount > 0 ? g.build() : null };
}
