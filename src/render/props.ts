import * as THREE from "three";
import type { PropKind } from "../lib/world/types";

/**
 * Geometria procedural das plantas e pedras do mundo. Tudo sombreado chapado (uma normal por face),
 * albedo em cinza por face (atributo `color`), determinístico: mesmo tipo + variante → mesma malha.
 */

/** Quantas variantes de forma cada tipo tem (>= 1). */
export const PROP_VARIANTS: Record<PropKind, number> = {
  pine: 3,
  pineTall: 2,
  birch: 3,
  deadTree: 2,
  rock: 3,
  boulder: 3,
  bush: 2,
  fern: 1,
  log: 1,
  stump: 1,
  grass: 2,
  flowers: 1,
  reeds: 1,
};

type Rng = () => number;
type Shade = number | ((n: THREE.Vector3) => number);
type Vec = THREE.Vector3;

const TAU = Math.PI * 2;

// ---- aleatório e atalhos -------------------------------------------------------

function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): Rng {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const v3 = (x: number, y: number, z: number): Vec => new THREE.Vector3(x, y, z);
const lerp = THREE.MathUtils.lerp;
const range = (r: Rng, a: number, b: number): number => a + (b - a) * r();

// ---- sopa de triângulos --------------------------------------------------------

/** Acumula triângulos (posição + cinza por face) e vira uma geometria não indexada. */
class Soup {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  private readonly n = new THREE.Vector3();
  private readonly ab = new THREE.Vector3();
  private readonly ac = new THREE.Vector3();
  private readonly f = new THREE.Vector3();

  /**
   * Um triângulo. Com `inside` (um ponto dentro do sólido) a face é virada pra apontar pra fora;
   * sem ele vale a ordem dada. `shade` pode depender da normal (musgo nas faces de cima).
   */
  tri(a: Vec, b: Vec, c: Vec, shade: Shade, inside?: Vec): void {
    this.ab.subVectors(b, a);
    this.ac.subVectors(c, a);
    this.n.crossVectors(this.ab, this.ac);
    if (this.n.lengthSq() < 1e-12) return; // degenerado
    let q = b;
    let r = c;
    if (inside) {
      this.f.copy(a).add(b).add(c).divideScalar(3).sub(inside);
      if (this.n.dot(this.f) < 0) {
        q = c;
        r = b;
        this.n.negate();
      }
    }
    this.n.normalize();
    const s = THREE.MathUtils.clamp(typeof shade === "number" ? shade : shade(this.n), 0, 1);
    for (const p of [a, q, r]) {
      this.pos.push(p.x, p.y, p.z);
      this.col.push(s, s, s);
    }
  }

  /** Folha fina: o mesmo triângulo dos dois lados. */
  two(a: Vec, b: Vec, c: Vec, shade: Shade): void {
    this.tri(a, b, c, shade);
    this.tri(a, c, b, shade);
  }

  get triangles(): number {
    return this.pos.length / 9;
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals(); // não indexada: uma normal por face
    return g;
  }
}

// ---- peças ---------------------------------------------------------------------

type Ring = { c: Vec; r: number };

type TubeOpts = {
  sides: number;
  rng: Rng;
  /** Cinza da face `j` do segmento `k`. */
  shade: (k: number, j: number) => number;
  jitter?: number;
  phase?: number;
  /** Giro extra por anel (rad): facetas em espiral. */
  twist?: number;
  apex?: Vec;
  apexShade?: Shade;
  capStart?: Shade;
  capEnd?: Shade;
};

const AX_X = v3(1, 0, 0);
const AX_Z = v3(0, 0, 1);

/** Tubo afunilado por uma poligonal de anéis. Devolve os vértices de cada anel. */
function tube(soup: Soup, rings: Ring[], o: TubeOpts): Vec[][] {
  const n = rings.length;
  const jit = o.jitter ?? 0;
  const pts: Vec[][] = rings.map((ring, k) => {
    const d = rings[Math.min(n - 1, k + 1)].c.clone().sub(rings[Math.max(0, k - 1)].c).normalize();
    const u = new THREE.Vector3().crossVectors(d, Math.abs(d.z) < 0.9 ? AX_Z : AX_X).normalize();
    const w = new THREE.Vector3().crossVectors(d, u);
    const out: Vec[] = [];
    for (let j = 0; j < o.sides; j++) {
      const ang = (o.phase ?? 0) + (o.twist ?? 0) * k + (TAU * j) / o.sides;
      const rad = ring.r * (1 + (jit > 0 ? (o.rng() * 2 - 1) * jit : 0));
      out.push(
        ring.c
          .clone()
          .addScaledVector(u, Math.cos(ang) * rad)
          .addScaledVector(w, Math.sin(ang) * rad),
      );
    }
    return out;
  });
  for (let k = 0; k < n - 1; k++) {
    const mid = rings[k].c.clone().add(rings[k + 1].c).multiplyScalar(0.5);
    for (let j = 0; j < o.sides; j++) {
      const j1 = (j + 1) % o.sides;
      const s = o.shade(k, j);
      soup.tri(pts[k][j], pts[k][j1], pts[k + 1][j1], s, mid);
      soup.tri(pts[k][j], pts[k + 1][j1], pts[k + 1][j], s, mid);
    }
  }
  const last = pts[n - 1];
  for (let j = 0; j < o.sides; j++) {
    const j1 = (j + 1) % o.sides;
    if (o.apex) soup.tri(last[j], last[j1], o.apex, o.apexShade ?? 0.3, rings[n - 1].c);
    if (o.capEnd !== undefined) soup.tri(rings[n - 1].c, last[j], last[j1], o.capEnd, rings[n - 2].c);
    if (o.capStart !== undefined) soup.tri(rings[0].c, pts[0][j], pts[0][j1], o.capStart, rings[1].c);
  }
  return pts;
}

/** Tampa de tronco: anéis concêntricos (faixas de cinza) até o miolo. `bands`: [raio relativo, cinza]. */
function disc(soup: Soup, outer: Vec[], center: Vec, inside: Vec, bands: [number, number][]): void {
  const n = outer.length;
  let prev = outer;
  for (const [ratio, shade] of bands) {
    if (ratio <= 0) {
      for (let j = 0; j < n; j++) soup.tri(center, prev[j], prev[(j + 1) % n], shade, inside);
      return;
    }
    const inner = outer.map((p) => center.clone().add(p.clone().sub(center).multiplyScalar(ratio)));
    for (let j = 0; j < n; j++) {
      const j1 = (j + 1) % n;
      soup.tri(prev[j], prev[j1], inner[j1], shade, inside);
      soup.tri(prev[j], inner[j1], inner[j], shade, inside);
    }
    prev = inner;
  }
}

type Poly = Vec[][];
const polyCache = new Map<string, Poly>();

/** Triângulos de um icosaedro/dodecaedro unitário (cache; não alterar). */
function poly(shape: "ico" | "dodeca", detail: number): Poly {
  const key = `${shape}${detail}`;
  const hit = polyCache.get(key);
  if (hit) return hit;
  const g = shape === "ico" ? new THREE.IcosahedronGeometry(1, detail) : new THREE.DodecahedronGeometry(1, detail);
  const p = g.getAttribute("position");
  const tris: Poly = [];
  for (let i = 0; i < p.count; i += 3) {
    tris.push([0, 1, 2].map((o) => v3(p.getX(i + o), p.getY(i + o), p.getZ(i + o))));
  }
  g.dispose();
  polyCache.set(key, tris);
  return tris;
}

/** Bolha facetada: poliedro esticado em `rad`, girado em y, com cada vértice empurrado pra dentro/fora. */
function blob(soup: Soup, rng: Rng, p: Poly, c: Vec, rad: Vec, jitter: number, shade: Shade): void {
  const yaw = rng() * TAU;
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const memo = new Map<string, number>();
  const vert = (v: Vec): Vec => {
    const key = `${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)}`;
    let s = memo.get(key);
    if (s === undefined) {
      s = 1 + (rng() * 2 - 1) * jitter;
      memo.set(key, s);
    }
    const x = v.x * cy - v.z * sy;
    const z = v.x * sy + v.z * cy;
    return v3(c.x + x * rad.x * s, c.y + v.y * rad.y * s, c.z + z * rad.z * s);
  };
  for (const [a, b, d] of p) soup.tri(vert(a), vert(b), vert(d), shade, c);
}

/** Octaedro (8 faces): cabeça de flor. */
function octa(soup: Soup, c: Vec, rx: number, ry: number, shade: Shade): void {
  for (const sx of [1, -1])
    for (const sy of [1, -1])
      for (const sz of [1, -1]) {
        soup.tri(
          v3(c.x + sx * rx, c.y, c.z),
          v3(c.x, c.y + sy * ry, c.z),
          v3(c.x, c.y, c.z + sz * rx),
          shade,
          c,
        );
      }
}

/** Ponto no eixo da poligonal na altura `y` (anéis com y crescente). */
function pathAt(rings: Ring[], y: number): Vec {
  for (let k = 0; k < rings.length - 1; k++) {
    const a = rings[k].c;
    const b = rings[k + 1].c;
    if (y <= b.y || k === rings.length - 2) {
      const t = THREE.MathUtils.clamp((y - a.y) / (b.y - a.y), 0, 1);
      return a.clone().lerp(b, t);
    }
  }
  return rings[0].c.clone();
}

// ---- coníferas -----------------------------------------------------------------

type ConiferSpec = {
  h: number; // altura total
  trunkTop: number; // onde começa a copa (tronco nu embaixo)
  tiers: number;
  radius: number; // raio do andar de baixo
  taper: number; // quanto o raio encolhe até o topo (0..1)
  tierH: number; // altura do andar de baixo, fração de h
  sides: number;
  trunkR: number;
  tone: number; // cinza da folhagem
  leanX: number; // quanto o topo se desloca
  leanZ: number;
  skew: number; // assimetria da saia (0 = redonda)
  skewDir: number;
};

/** Pinheiro: tronco + andares em saia (cone caído, borda irregular), cada um girado. */
function conifer(rng: Rng, s: ConiferSpec): THREE.BufferGeometry {
  const soup = new Soup();
  const span = s.h - s.trunkTop;
  const lean = (y: number): { x: number; z: number } => {
    const t = THREE.MathUtils.clamp((y - s.trunkTop) / span, 0, 1) ** 1.5;
    return { x: s.leanX * t, z: s.leanZ * t };
  };

  // tronco: base alargada, afina até dentro do último andar
  const topY = s.h * 0.93;
  const ys = [-0.2, s.trunkTop, topY];
  const rs = [s.trunkR * 1.3, s.trunkR * 0.8, s.trunkR * 0.2];
  const trunk: Ring[] = ys.map((y, k) => ({ c: v3(lean(y).x, y, lean(y).z), r: rs[k] }));
  tube(soup, trunk, {
    sides: 5,
    rng,
    jitter: 0.1,
    phase: rng() * TAU,
    shade: () => 0.25 + (rng() - 0.5) * 0.06,
  });

  const topH = s.h * s.tierH * 0.6;
  for (let i = 0; i < s.tiers; i++) {
    const t = s.tiers > 1 ? i / (s.tiers - 1) : 0;
    const h = s.h * s.tierH * (1 - 0.4 * t);
    const yb = lerp(s.trunkTop, s.h - topH, t);
    const r = s.radius * (1 - s.taper * t);
    const off = lean(yb);
    const cx = off.x + range(rng, -0.12, 0.12);
    const cz = off.z + range(rng, -0.12, 0.12);
    const tone = s.tone + range(rng, -0.04, 0.04);
    const top = (): number => tone + (rng() - 0.5) * 0.06;
    const under = (): number => (tone + (rng() - 0.5) * 0.06) * 0.85;

    const rot = rng() * TAU;
    const out: Vec[] = [];
    const mid: Vec[] = [];
    for (let j = 0; j < s.sides; j++) {
      const ang = rot + ((j + range(rng, -0.25, 0.25)) * TAU) / s.sides;
      const sk = 1 + s.skew * Math.cos(ang - s.skewDir);
      const ro = r * sk * range(rng, 0.78, 1.2);
      const rm = r * sk * 0.5 * range(rng, 0.85, 1.15);
      out.push(v3(cx + Math.cos(ang) * ro, yb + range(rng, -0.12, 0.06) * h, cz + Math.sin(ang) * ro));
      mid.push(v3(cx + Math.cos(ang) * rm, yb + 0.42 * h, cz + Math.sin(ang) * rm));
    }
    const apex = v3(cx, yb + h, cz);
    const axis = v3(cx, yb - 1, cz); // abaixo da saia: as faces de cima apontam pra fora/cima
    const belly = v3(cx, yb + 0.1 * h, cz);
    for (let j = 0; j < s.sides; j++) {
      const j1 = (j + 1) % s.sides;
      soup.tri(apex, mid[j], mid[j1], top, axis);
      soup.tri(mid[j], mid[j1], out[j1], top, axis);
      soup.tri(mid[j], out[j1], out[j], top, axis);
      soup.tri(belly, out[j], out[j1], under, apex);
    }
  }
  return soup.geometry();
}

/** Medidas do pinheiro `variant` (o LOD distante lê as mesmas). */
function pineSpec(rng: Rng, variant: number): ConiferSpec {
  const base: ConiferSpec = {
    h: 9,
    // a saia de baixo tem de passar por cima do olho de quem anda (ver "copa acima do olho" no teste):
    // o tronco só bloqueia um palmo, então dá pra andar por baixo de todo pinheiro
    trunkTop: 2.75,
    tiers: 5,
    radius: 2.3,
    taper: 0.8,
    tierH: 0.33,
    sides: 7,
    trunkR: 0.3,
    tone: 0.4,
    leanX: 0,
    leanZ: 0,
    skew: 0,
    skewDir: 0,
  };
  if (variant === 1) {
    // mais ralo: um andar a menos, mais tronco à mostra
    return { ...base, tiers: 4, trunkTop: 3.3, radius: 1.9, tierH: 0.3, tone: 0.36 };
  }
  if (variant === 2) {
    // torto: topo deslocado, saia mais larga de um lado
    return {
      ...base,
      radius: 2.1,
      tone: 0.42,
      leanX: 0.9,
      leanZ: 0.4,
      skew: 0.35,
      skewDir: rng() * TAU,
    };
  }
  return base;
}

function pine(rng: Rng, variant: number): THREE.BufferGeometry {
  return conifer(rng, pineSpec(rng, variant));
}

function pineTallSpec(variant: number): ConiferSpec {
  const base: ConiferSpec = {
    h: 14,
    trunkTop: 4.2,
    tiers: 5,
    radius: 1.5,
    taper: 0.78,
    tierH: 0.2,
    sides: 7,
    trunkR: 0.3,
    tone: 0.38,
    leanX: 0,
    leanZ: 0,
    skew: 0,
    skewDir: 0,
  };
  if (variant === 1) return { ...base, tiers: 6, radius: 1.3, tone: 0.43, leanX: -0.4, leanZ: 0.5 };
  return base;
}

function pineTall(rng: Rng, variant: number): THREE.BufferGeometry {
  return conifer(rng, pineTallSpec(variant));
}

// ---- bétula --------------------------------------------------------------------

/** Anéis do tronco da bétula (e o desvio de fase): são os primeiros sorteios, o LOD distante os refaz. */
function birchTrunk(rng: Rng, variant: number): { rings: Ring[]; ph: number; lens: number[] } {
  const lean = [v3(0.5, 0, 0.2), v3(-0.6, 0, 0.3), v3(0.2, 0, -0.7)][variant];
  const lens = [1.1, 0.22, 1.3, 0.22, 1.2, 0.25, 1.4, 0.3].map((l) => l * range(rng, 0.9, 1.1));
  const ph = rng() * TAU;

  // anéis do tronco: segmentos longos claros alternando com faixas curtas de marcas escuras
  const rings: Ring[] = [];
  let y = -0.1;
  const total = lens.reduce((a, b) => a + b, 0);
  for (let k = 0; k <= lens.length; k++) {
    const t = Math.max(0, y / total) ** 1.4;
    rings.push({
      c: v3(lean.x * t + 0.07 * Math.sin(k * 1.7 + ph) * (k > 0 ? 1 : 0), y, lean.z * t + 0.07 * Math.cos(k * 1.3 + ph) * (k > 0 ? 1 : 0)),
      r: lerp(0.21, 0.1, k / lens.length),
    });
    if (k < lens.length) y += lens[k];
  }
  return { rings, ph, lens };
}

function birch(rng: Rng, variant: number): THREE.BufferGeometry {
  const soup = new Soup();
  const crown = [4, 3, 5][variant];
  const { rings, ph, lens } = birchTrunk(rng, variant);
  // quais faces de cada faixa são escuras (marcas parciais, não anéis inteiros)
  const sides = 6;
  const dark = lens.map((_, k) => {
    const row = Array.from({ length: sides }, () => k % 2 === 1 && rng() < 0.65);
    if (k % 2 === 1 && row.filter(Boolean).length < 2) {
      row[0] = true;
      row[3] = true;
    }
    return row;
  });
  tube(soup, rings, {
    sides,
    rng,
    jitter: 0.05,
    phase: rng() * TAU,
    shade: (k, j) => (dark[k][j] ? 0.15 + rng() * 0.05 : 0.84 + (rng() - 0.5) * 0.06),
  });

  // copa: bolhas baixas irregulares em volta do topo
  const top = rings[rings.length - 1].c;
  const ico = poly("ico", 0);
  const leaf = (): number => 0.48 + (rng() - 0.5) * 0.12;
  for (let i = 0; i < crown; i++) {
    const a = i * 2.4 + ph;
    const d = i === 0 ? 0 : range(rng, 0.7, 1.3);
    const r = range(rng, 1.0, 1.5) * (i === 0 ? 1.1 : 1);
    const cy = i === 0 ? top.y + 1.0 : range(rng, top.y - 0.4, top.y + 0.7);
    blob(soup, rng, ico, v3(top.x + Math.cos(a) * d, cy, top.z + Math.sin(a) * d), v3(r, r * 0.8, r), 0.2, leaf);
  }
  return soup.geometry();
}

// ---- árvore seca ---------------------------------------------------------------

/** Anéis do tronco da árvore seca; `ph` é o primeiro sorteio da variante (o LOD distante o refaz). */
function deadTrunk(variant: number, ph: number): Ring[] {
  const wob = variant === 1 ? 0.5 : 0.35;
  const ys = [-0.2, 1.3, 2.7, 4.2, 5.4];
  const rs = [0.45, 0.3, 0.22, 0.15, 0.08];
  return ys.map((y, k) => ({
    c: v3(k > 0 ? wob * Math.sin(0.9 * k + ph) : 0, y, k > 0 ? wob * 0.85 * Math.cos(1.1 * k + ph) : 0),
    r: rs[k],
  }));
}

function deadTree(rng: Rng, variant: number): THREE.BufferGeometry {
  const soup = new Soup();
  const ph = rng() * TAU;
  const rings = deadTrunk(variant, ph);
  const tip = rings[rings.length - 1].c;
  tube(soup, rings, {
    sides: 5,
    rng,
    jitter: 0.08,
    twist: variant === 1 ? 0.7 : 0.5,
    apex: v3(tip.x + 0.1, 6.1, tip.z),
    apexShade: 0.3,
    shade: () => 0.3 + (rng() - 0.5) * 0.08,
  });

  const count = variant === 1 ? 7 : 5;
  for (let b = 0; b < count; b++) {
    const t = (b + rng() * 0.5) / count;
    const c = pathAt(rings, lerp(2.4, 5.2, t));
    const a = b * 2.4 + rng() * 0.8;
    const el = range(rng, 0.3, 0.75);
    const dir = v3(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el));
    const len = lerp(2.0, 1.0, t) * range(rng, 0.85, 1.15);
    const r0 = lerp(0.13, 0.08, t);
    const p0 = c.clone().add(v3(Math.cos(a) * 0.08, 0, Math.sin(a) * 0.08));
    const p1 = p0
      .clone()
      .addScaledVector(dir, 0.55 * len)
      .add(v3(range(rng, -0.2, 0.2) * len * 0.4, range(rng, 0, 0.3) * len * 0.5, range(rng, -0.2, 0.2) * len * 0.4));
    const p2 = p1
      .clone()
      .addScaledVector(dir.clone().add(v3(range(rng, -0.4, 0.4), range(rng, 0.1, 0.5), range(rng, -0.4, 0.4))).normalize(), 0.45 * len);
    const bark = (): number => 0.28 + (rng() - 0.5) * 0.06;
    tube(soup, [{ c: p0, r: r0 }, { c: p1, r: r0 * 0.55 }], { sides: 3, rng, apex: p2, apexShade: bark, shade: bark });
    // bifurcação a meio do galho
    const fa = a + (b % 2 === 0 ? 0.9 : -0.9);
    const fdir = v3(Math.cos(fa), 0.6, Math.sin(fa)).normalize();
    const fl = 0.5 * len;
    tube(soup, [{ c: p1, r: r0 * 0.5 }, { c: p1.clone().addScaledVector(fdir, fl * 0.55), r: r0 * 0.3 }], {
      sides: 3,
      rng,
      apex: p1.clone().addScaledVector(fdir, fl),
      apexShade: bark,
      shade: bark,
    });
  }
  return soup.geometry();
}

// ---- pedras --------------------------------------------------------------------

function rock(rng: Rng, variant: number): THREE.BufferGeometry {
  const soup = new Soup();
  const face = (): number => 0.55 + rng() * 0.15;
  if (variant === 1) {
    blob(soup, rng, poly("ico", 0), v3(0, 0.1, 0), v3(0.55, 0.26, 0.4), 0.18, face);
  } else if (variant === 2) {
    blob(soup, rng, poly("dodeca", 0), v3(-0.1, 0.12, 0), v3(0.42, 0.27, 0.38), 0.18, face);
    blob(soup, rng, poly("ico", 0), v3(0.38, 0.05, 0.15), v3(0.22, 0.16, 0.2), 0.2, face);
  } else {
    blob(soup, rng, poly("dodeca", 0), v3(0, 0.12, 0), v3(0.5, 0.3, 0.42), 0.18, face);
  }
  return soup.geometry();
}

function boulder(rng: Rng, variant: number): THREE.BufferGeometry {
  const soup = new Soup();
  // musgo: cinza escuro nas faces viradas pra cima
  const face = (n: THREE.Vector3): number => {
    if (n.y > 0.6) return 0.28 + rng() * 0.06;
    if (n.y > 0.4) return 0.4 + rng() * 0.05;
    return 0.55 + rng() * 0.15;
  };
  if (variant === 1) {
    blob(soup, rng, poly("ico", 1), v3(0, 0.45, 0), v3(1.4, 1.1, 1.35), 0.14, face);
    blob(soup, rng, poly("ico", 0), v3(1.2, 0.05, 0.5), v3(0.6, 0.5, 0.55), 0.18, face);
  } else if (variant === 2) {
    blob(soup, rng, poly("dodeca", 0), v3(0, 0.45, 0), v3(1.5, 1.1, 1.2), 0.14, face);
    blob(soup, rng, poly("ico", 1), v3(-0.9, 0.05, 0.6), v3(0.9, 0.7, 0.8), 0.16, face);
  } else {
    blob(soup, rng, poly("ico", 1), v3(0, 0.45, 0), v3(1.5, 1.1, 1.3), 0.14, face);
  }
  return soup.geometry();
}

// ---- arbusto, samambaia ----------------------------------------------------------

function bush(rng: Rng, variant: number): THREE.BufferGeometry {
  const soup = new Soup();
  const n = variant === 1 ? 5 : 4;
  const ico = poly("ico", 0);
  const leaf = (): number => 0.44 + (rng() - 0.5) * 0.12;
  const ph = rng() * TAU;
  for (let i = 0; i < n; i++) {
    const a = ph + (i * TAU) / n + range(rng, -0.3, 0.3);
    const d = range(rng, 0.15, 0.3);
    const r = range(rng, 0.38, 0.5);
    blob(soup, rng, ico, v3(Math.cos(a) * d, range(rng, 0.32, 0.5), Math.sin(a) * d), v3(r, r * 0.9, r), 0.2, leaf);
  }
  return soup.geometry();
}

function fern(rng: Rng): THREE.BufferGeometry {
  const soup = new Soup();
  const n = 7;
  const ph = rng() * TAU;
  // perfil da fronde: sobe e tomba (distância, altura, meia-largura)
  const dist = [0.03, 0.12, 0.24, 0.34];
  const high = [0.03, 0.16, 0.22, 0.12];
  const wid = [0.015, 0.05, 0.045, 0];
  for (let i = 0; i < n; i++) {
    const a = ph + (i * TAU) / n + range(rng, -0.2, 0.2);
    const sc = range(rng, 0.85, 1.15);
    const out = v3(Math.cos(a), 0, Math.sin(a));
    const side = v3(-Math.sin(a), 0, Math.cos(a));
    const tone = range(rng, -0.05, 0.05);
    const shade = (nrm: THREE.Vector3): number => (nrm.y > 0 ? 0.52 : 0.38) + tone;
    const p = dist.map((d, k) => out.clone().multiplyScalar(d * sc).add(v3(0, high[k] * sc, 0)));
    const l = p.map((q, k) => q.clone().addScaledVector(side, wid[k]));
    const r = p.map((q, k) => q.clone().addScaledVector(side, -wid[k]));
    soup.two(l[0], r[0], r[1], shade);
    soup.two(l[0], r[1], l[1], shade);
    soup.two(l[1], r[1], r[2], shade);
    soup.two(l[1], r[2], l[2], shade);
    soup.two(l[2], r[2], p[3], shade);
  }
  return soup.geometry();
}

// ---- tronco caído e toco ---------------------------------------------------------

function log(rng: Rng): THREE.BufferGeometry {
  const soup = new Soup();
  const cy = 0.2;
  const a = v3(-2, cy, 0);
  const b = v3(2, cy, 0);
  const pts = tube(
    soup,
    [{ c: a, r: 0.27 }, { c: b, r: 0.23 }],
    { sides: 7, rng, jitter: 0.06, phase: rng() * TAU, shade: () => 0.28 + rng() * 0.08 },
  );
  // pontas claras com anéis de crescimento (a da esquerda é corte mais fresco, com mais anéis)
  disc(soup, pts[0], a, b, [[0.78, 0.8], [0.5, 0.55], [0, 0.8]]);
  disc(soup, pts[1], b, a, [[0.62, 0.8], [0, 0.5]]);
  // toco de galho
  const c0 = v3(0.6, 0.35, 0.1);
  const c1 = c0.clone().addScaledVector(v3(0.25, 0.85, 0.45).normalize(), 0.45);
  tube(soup, [{ c: c0, r: 0.09 }, { c: c1, r: 0.06 }], {
    sides: 4,
    rng,
    capEnd: 0.75,
    shade: () => 0.3 + rng() * 0.06,
  });
  return soup.geometry();
}

function stump(rng: Rng): THREE.BufferGeometry {
  const soup = new Soup();
  const bottom = v3(0, -0.1, 0);
  const top = v3(0, 0.5, 0);
  const pts = tube(soup, [{ c: bottom, r: 0.32 }, { c: top, r: 0.28 }], {
    sides: 8,
    rng,
    jitter: 0.06,
    phase: rng() * TAU,
    shade: () => 0.3 + rng() * 0.06,
  });
  disc(soup, pts[1], top, bottom, [[0.7, 0.85], [0.35, 0.55], [0, 0.85]]);
  // raízes: cunhas que abrem a base
  const ph = rng() * TAU;
  for (let i = 0; i < 3; i++) {
    const a = ph + (i * TAU) / 3 + range(rng, -0.3, 0.3);
    const at = (ang: number, rad: number, y: number): Vec => v3(Math.cos(ang) * rad, y, Math.sin(ang) * rad);
    const p = [at(a - 0.3, 0.29, 0.3), at(a + 0.3, 0.29, 0.3), at(a, range(rng, 0.36, 0.42), 0.02), at(a, 0.3, -0.1)];
    const mid = p[0].clone().add(p[1]).add(p[2]).add(p[3]).multiplyScalar(0.25);
    const bark = 0.25 + rng() * 0.05;
    soup.tri(p[0], p[1], p[2], bark, mid);
    soup.tri(p[0], p[1], p[3], bark, mid);
    soup.tri(p[0], p[2], p[3], bark, mid);
    soup.tri(p[1], p[2], p[3], bark, mid);
  }
  return soup.geometry();
}

// ---- capim, flores, juncos -----------------------------------------------------

/** Lâmina de capim reta ou dobrada (duas faces), inclinada pra fora. */
function blade(
  soup: Soup,
  base: Vec,
  yaw: number,
  h: number,
  w: number,
  lean: number,
  bent: boolean,
  low: number,
  high: number,
): void {
  const out = v3(Math.cos(yaw), 0, Math.sin(yaw));
  const side = v3(-Math.sin(yaw), 0, Math.cos(yaw));
  const bl = base.clone().addScaledVector(side, w / 2);
  const br = base.clone().addScaledVector(side, -w / 2);
  if (!bent) {
    const tip = base.clone().addScaledVector(out, lean).add(v3(0, h, 0));
    soup.two(bl, br, tip, (low + high) / 2);
    return;
  }
  const m = base.clone().addScaledVector(out, lean * 0.3).add(v3(0, h * 0.55, 0));
  const ml = m.clone().addScaledVector(side, w * 0.3);
  const mr = m.clone().addScaledVector(side, -w * 0.3);
  const tip = base.clone().addScaledVector(out, lean).add(v3(0, h * 0.95, 0));
  soup.two(bl, br, mr, low);
  soup.two(bl, mr, ml, low);
  soup.two(ml, mr, tip, high);
}

function grass(rng: Rng, variant: number): THREE.BufferGeometry {
  const soup = new Soup();
  const bent = variant === 1;
  const n = bent ? 5 : 7;
  const ph = rng() * TAU;
  for (let i = 0; i < n; i++) {
    const a = ph + (i * TAU) / n + range(rng, -0.3, 0.3);
    const d = range(rng, 0, 0.06);
    const base = v3(Math.cos(a) * d, 0, Math.sin(a) * d);
    const tone = range(rng, -0.04, 0.04);
    blade(soup, base, a, range(rng, 0.28, 0.42), 0.04, range(rng, 0.08, 0.2), bent, 0.38 + tone, 0.55 + tone);
  }
  return soup.geometry();
}

function flowers(rng: Rng): THREE.BufferGeometry {
  const soup = new Soup();
  const ph = rng() * TAU;
  for (let i = 0; i < 4; i++) {
    const a = ph + (i * TAU) / 4 + range(rng, -0.4, 0.4);
    const d = range(rng, 0.02, 0.08);
    const base = v3(Math.cos(a) * d, 0, Math.sin(a) * d);
    const h = range(rng, 0.2, 0.3);
    const lean = range(rng, 0.03, 0.09);
    const side = v3(-Math.sin(a), 0, Math.cos(a));
    const head = base.clone().addScaledVector(v3(Math.cos(a), 0, Math.sin(a)), lean).add(v3(0, h, 0));
    soup.two(base.clone().addScaledVector(side, 0.012), base.clone().addScaledVector(side, -0.012), head, 0.25);
    octa(soup, head.clone().add(v3(0, 0.02, 0)), range(rng, 0.045, 0.06), 0.035, 0.95);
  }
  return soup.geometry();
}

function reeds(rng: Rng): THREE.BufferGeometry {
  const soup = new Soup();
  const n = 7;
  const ph = rng() * TAU;
  for (let i = 0; i < n; i++) {
    const a = ph + (i * TAU) / n + range(rng, -0.3, 0.3);
    const d = range(rng, 0.02, 0.14);
    const base = v3(Math.cos(a) * d, 0, Math.sin(a) * d);
    const h = range(rng, 0.95, 1.25);
    const lean = range(rng, 0.05, 0.3);
    const tone = range(rng, -0.04, 0.04);
    blade(soup, base, a, h, 0.05, lean, true, 0.42 + tone, 0.5 + tone);
    if (i === 1 || i === 4) {
      // espiga escura (rabo-de-gato) no alto da haste
      const out = v3(Math.cos(a), 0, Math.sin(a));
      const p1 = base.clone().addScaledVector(out, lean * 0.3).add(v3(0, h * 0.55, 0));
      const p2 = base.clone().addScaledVector(out, lean).add(v3(0, h * 0.95, 0));
      const at = (t: number): Vec => p1.clone().lerp(p2, t);
      tube(soup, [{ c: at(0.05), r: 0.035 }, { c: at(0.55), r: 0.035 }], {
        sides: 3,
        rng,
        apex: at(0.8),
        apexShade: 0.18,
        shade: () => 0.18,
      });
    }
  }
  return soup.geometry();
}

// ---- entrada -------------------------------------------------------------------

const wrapVariant = (kind: PropKind, variant: number): number => {
  const n = PROP_VARIANTS[kind];
  return ((Math.trunc(variant) % n) + n) % n;
};
const rngOf = (kind: PropKind, v: number): Rng => mulberry32(hashSeed(`${kind}:${v}`));

/**
 * Geometria de um tipo de planta/pedra, variante `variant` (0..PROP_VARIANTS[kind]-1; fora disso dá a volta).
 * Base em y = 0, centrada em x = z = 0, tamanho "1x" (o mundo aplica escala e giro).
 * Atributos: position, normal, color (RGB em cinza). Sombreamento chapado (não indexada).
 */
export function buildProp(kind: PropKind, variant: number): THREE.BufferGeometry {
  const v = wrapVariant(kind, variant);
  const rng = rngOf(kind, v);
  switch (kind) {
    case "pine":
      return pine(rng, v);
    case "pineTall":
      return pineTall(rng, v);
    case "birch":
      return birch(rng, v);
    case "deadTree":
      return deadTree(rng, v);
    case "rock":
      return rock(rng, v);
    case "boulder":
      return boulder(rng, v);
    case "bush":
      return bush(rng, v);
    case "fern":
      return fern(rng);
    case "log":
      return log(rng);
    case "stump":
      return stump(rng);
    case "grass":
      return grass(rng, v);
    case "flowers":
      return flowers(rng);
    case "reeds":
      return reeds(rng);
  }
}

// ---- nível distante (LOD) ----------------------------------------------------------

/** Tipos que têm versão distante (os de alcance longo: a 150-300 m o modelo cheio é desperdício). */
export const PROP_FAR_KINDS: ReadonlySet<PropKind> = new Set(["pine", "pineTall", "birch", "deadTree", "boulder"]);

/** Orçamento de triângulos da versão distante (árvores / pedregulho). */
export const PROP_FAR_BUDGET = { tree: 28, boulder: 12 } as const;

/** Sem sorteio: o LOD distante é regular, só as medidas vêm do modelo cheio. */
const still: Rng = () => 0.5;

/** Maior largura horizontal (x ou z) da geometria. */
function widthOf(g: THREE.BufferGeometry): number {
  const s = new THREE.Box3().setFromBufferAttribute(g.getAttribute("position") as THREE.BufferAttribute).getSize(new THREE.Vector3());
  return Math.max(s.x, s.z);
}

/**
 * Monta com `make(k)` (k escala o que é horizontal) e acerta k pra largura bater com `width`.
 * Duas correções bastam: a largura é quase linear em k.
 */
function fitWidth(make: (k: number) => THREE.BufferGeometry, width: number): THREE.BufferGeometry {
  let k = 1;
  let g = make(k);
  for (let i = 0; i < 2; i++) {
    const w = widthOf(g);
    if (w < 1e-6 || Math.abs(w - width) < width * 0.02) break;
    g.dispose();
    k = THREE.MathUtils.clamp((k * width) / w, 0.4, 2.5);
    g = make(k);
  }
  return g;
}

/** Pirâmide aberta (sem base) de `sides` faces: galho seco de longe. */
function spike(soup: Soup, base: Vec, tip: Vec, r: number, sides: number, rot: number, shade: Shade): void {
  const d = tip.clone().sub(base).normalize();
  const u = new THREE.Vector3().crossVectors(d, Math.abs(d.y) < 0.9 ? v3(0, 1, 0) : AX_X).normalize();
  const w = new THREE.Vector3().crossVectors(d, u);
  const ring: Vec[] = [];
  for (let j = 0; j < sides; j++) {
    const a = rot + (TAU * j) / sides;
    ring.push(base.clone().addScaledVector(u, Math.cos(a) * r).addScaledVector(w, Math.sin(a) * r));
  }
  for (let j = 0; j < sides; j++) soup.tri(ring[j], ring[(j + 1) % sides], tip, shade, base);
}

/** Conífera: tronco de 3 lados + 3 cones de 4 lados (24 triângulos), com a altura e as proporções do modelo cheio. */
function coniferFar(s: ConiferSpec, k: number): THREE.BufferGeometry {
  const soup = new Soup();
  const span = s.h - s.trunkTop;
  const lean = (y: number): Vec => {
    const t = THREE.MathUtils.clamp((y - s.trunkTop) / span, 0, 1) ** 1.5;
    return v3(s.leanX * t, y, s.leanZ * t);
  };
  const topY = s.h * 0.93;
  tube(
    soup,
    [{ c: lean(-0.2), r: s.trunkR * 1.2 * Math.min(k, 1.5) }, { c: lean(topY), r: s.trunkR * 0.3 }],
    { sides: 3, rng: still, shade: () => 0.25 },
  );

  const cones = 3;
  const topH = s.h * s.tierH * 0.6;
  const step = (s.h - topH - s.trunkTop) / (cones - 1);
  for (let i = 0; i < cones; i++) {
    const t = i / (cones - 1);
    const yb = lerp(s.trunkTop, s.h - topH, t);
    // os andares de cima do modelo cheio se sobrepõem; com menos cones, cada um cobre o seu e o próximo
    const h = i === cones - 1 ? topH : Math.max(s.h * s.tierH * (1 - 0.4 * t), step * 1.35);
    const r = s.radius * (1 - s.taper * t) * 1.1 * k;
    const o = lean(yb);
    const rot = 0.5 + i * 0.7;
    const out: Vec[] = [];
    for (let j = 0; j < 4; j++) {
      const a = rot + (TAU * j) / 4;
      out.push(v3(o.x + Math.cos(a) * r, yb, o.z + Math.sin(a) * r));
    }
    const apex = v3(o.x, yb + h, o.z);
    const axis = v3(o.x, yb - 1, o.z);
    for (let j = 0; j < 4; j++) {
      soup.tri(apex, out[j], out[(j + 1) % 4], s.tone + (j % 2 ? 0.03 : -0.03), axis);
    }
    const under = s.tone * 0.85;
    soup.tri(out[0], out[1], out[2], under, apex);
    soup.tri(out[0], out[2], out[3], under, apex);
  }
  return soup.geometry();
}

/** Bétula: tronco claro de 3 lados + uma copa icosaédrica (26 triângulos) na altura e largura do modelo cheio. */
function birchFar(variant: number, full: THREE.Box3, k: number): THREE.BufferGeometry {
  const soup = new Soup();
  const { rings } = birchTrunk(rngOf("birch", variant), variant);
  const top = rings[rings.length - 1];
  tube(soup, [rings[0], top], { sides: 3, rng: still, shade: (_, j) => (j === 2 ? 0.3 : 0.84) });
  // copa: do pé das bolhas do modelo cheio (um pouco abaixo do topo do tronco) até o topo da caixa
  const bottom = top.c.y - 1.1;
  const ico = poly("ico", 0);
  const ICO_Y = 0.8507; // alcance vertical do icosaedro unitário
  const ry = (full.max.y - bottom) / 2 / ICO_Y;
  const cx = (full.min.x + full.max.x) / 2;
  const cz = (full.min.z + full.max.z) / 2;
  const rx = 1.75 * k;
  blob(soup, still, ico, v3(cx, bottom + ry * ICO_Y, cz), v3(rx, ry, rx), 0, (n) => 0.46 + 0.08 * n.y);
  return soup.geometry();
}

/** Árvore seca: tronco de 3 lados (2 trechos) com ponta + 3 galhos em pirâmide (24 triângulos). */
function deadTreeFar(variant: number, k: number): THREE.BufferGeometry {
  const soup = new Soup();
  const ph = rngOf("deadTree", variant)() * TAU;
  const rings = deadTrunk(variant, ph);
  const tip = rings[rings.length - 1].c;
  tube(soup, [rings[0], rings[2], rings[4]], {
    sides: 3,
    rng: still,
    apex: v3(tip.x + 0.1, 6.1, tip.z),
    apexShade: 0.3,
    shade: () => 0.3,
  });
  const ys = [2.8, 3.9, 4.9];
  const lens = [2.2, 1.8, 1.3];
  for (let b = 0; b < 3; b++) {
    const a = ph + b * 2.1;
    const el = 0.5;
    const c = pathAt(rings, ys[b]);
    const dir = v3(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el));
    const len = lens[b];
    const tipB = c.clone().add(v3(dir.x * len * k, dir.y * len, dir.z * len * k));
    spike(soup, c, tipB, 0.14 - b * 0.02, 3, a, 0.28);
  }
  return soup.geometry();
}

/** Pedregulho: bipirâmide hexagonal (12 triângulos) que ocupa a mesma caixa do modelo cheio, com o musgo em cima. */
function boulderFar(full: THREE.Box3): THREE.BufferGeometry {
  const soup = new Soup();
  const size = full.getSize(new THREE.Vector3());
  const cx = (full.min.x + full.max.x) / 2;
  const cz = (full.min.z + full.max.z) / 2;
  const ye = full.min.y + size.y * 0.45;
  // vértice em 0° encosta em x; os em ±60° e 120° dão a largura em z (sin 60° da meia-largura)
  const rx = size.x / 2;
  const rz = size.z / (2 * Math.sin(Math.PI / 3));
  const eq: Vec[] = [];
  for (let j = 0; j < 6; j++) {
    const a = (TAU * j) / 6;
    eq.push(v3(cx + Math.cos(a) * rx, ye, cz + Math.sin(a) * rz));
  }
  const up = v3(cx, full.max.y, cz);
  const down = v3(cx, full.min.y, cz);
  const mid = v3(cx, ye, cz);
  const face = (n: Vec): number => (n.y > 0.6 ? 0.3 : n.y > 0.4 ? 0.42 : 0.62);
  for (let j = 0; j < 6; j++) {
    soup.tri(eq[j], eq[(j + 1) % 6], up, face, mid);
    soup.tri(eq[j], eq[(j + 1) % 6], down, face, mid);
  }
  return soup.geometry();
}

/**
 * Versão distante (poucos triângulos) de um tipo de alcance longo (`PROP_FAR_KINDS`), mesma variante:
 * mesma altura, largura e caráter do `buildProp` (pinheiro = pilha de cones sobre tronco, árvore seca = tronco
 * com galhos nus, bétula = tronco fino com copa em bolha, pedregulho = bloco com musgo em cima), e os mesmos
 * atributos (position, normal, color), então os mesmos materiais servem. Altura e largura vêm da caixa do modelo cheio.
 */
export function buildPropFar(kind: PropKind, variant: number): THREE.BufferGeometry {
  if (!PROP_FAR_KINDS.has(kind)) throw new RangeError(`sem versão distante para "${kind}"`);
  const v = wrapVariant(kind, variant);
  const ref = buildProp(kind, v);
  const full = new THREE.Box3().setFromBufferAttribute(ref.getAttribute("position") as THREE.BufferAttribute);
  ref.dispose();
  const width = Math.max(full.max.x - full.min.x, full.max.z - full.min.z);
  switch (kind) {
    case "pine":
      return fitWidth((k) => coniferFar(pineSpec(rngOf(kind, v), v), k), width);
    case "pineTall":
      return fitWidth((k) => coniferFar(pineTallSpec(v), k), width);
    case "birch":
      return fitWidth((k) => birchFar(v, full, k), width);
    case "deadTree":
      return fitWidth((k) => deadTreeFar(v, k), width);
    default:
      return boulderFar(full);
  }
}
