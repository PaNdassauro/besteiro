/**
 * A geometria do interior do Túmulo de Ossofundo: laje, paredes de blocos em fiadas, teto com nervuras e
 * cada peça do mapa (pilares, sarcófagos, tochas, braseiros, estátuas, altar, baús, escada).
 * Coordenadas de mundo (chão em CRYPT_Y), geometria não indexada com sombreamento chapado.
 * O que brilha (fogo, brasa, a Pedra) vai em `glow`, em branco, pra quem desenha pintar.
 */
import * as THREE from "three";
import { ceilingAt, CRYPT_Y, crypt, TILE, type Crypt, type CryptThing } from "../../lib/world/crypt";
import { Builder } from "../structures";

// ---- aleatório e tons ----------------------------------------------------------------------

type Rng = {
  f: () => number;
  r: (a: number, b: number) => number;
  i: (a: number, b: number) => number;
  t: (range: readonly [number, number]) => number;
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
  return { f, r, i: (lo, hi) => Math.floor(r(lo, hi + 1 - 1e-9)), t: (range) => r(range[0], range[1]), chance: (p) => f() < p };
}

type Range = readonly [number, number];
type V3 = readonly [number, number, number];

const STONE: Range = [0.52, 0.68];
const STONE_DARK: Range = [0.38, 0.5];
const SLAB: Range = [0.46, 0.64];
const TIMBER: Range = [0.22, 0.3];
const IRON: Range = [0.13, 0.18];
const BONE = 0.9;
const HOLE = 0.05;
const PI = Math.PI;

// faces de caixa que não se desenham (mesmos bits de Builder)
const BOT = 1;
const TOP = 2;
const BACK = 4;
const LEFT = 16;
const RIGHT = 32;

const EDGE = TILE / 2;

/** Quem desenha, de uma vez: o sólido e o brilho. */
type Parts = { m: Builder; g: Builder };

// ---- piso, teto -----------------------------------------------------------------------------

function floorTile(m: Builder, rng: Rng, px: number, pz: number): void {
  const y = CRYPT_Y;
  // fundo escuro: as juntas entre as lajes
  m.quad([px - EDGE, y - 0.03, pz - EDGE], [px - EDGE, y - 0.03, pz + EDGE], [px + EDGE, y - 0.03, pz + EDGE], [px + EDGE, y - 0.03, pz - EDGE], 0.08, [0, 1, 0]);
  const half = EDGE / 2;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cx = px + sx * half;
      const cz = pz + sz * half;
      const a = half - 0.02;
      const y0 = y + rng.r(0, 0.022);
      const tone = rng.t(SLAB);
      const p = (dx: number, dz: number, yy: number): V3 => [cx + dx * a, yy, cz + dz * a];
      if (rng.chance(0.12)) {
        // laje rachada: duas metades com altura e tom um pouco diferentes
        const y1 = y + rng.r(0, 0.03);
        m.tri(p(-1, -1, y0), p(-1, 1, y0), p(1, 1, y0), tone, [0, 1, 0]);
        m.tri(p(-1, -1, y1), p(1, 1, y1), p(1, -1, y1), tone * 0.86, [0, 1, 0]);
      } else {
        m.quad(p(-1, -1, y0), p(-1, 1, y0), p(1, 1, y0), p(1, -1, y0), tone, [0, 1, 0]);
      }
    }
  }
}

function ceilingTile(m: Builder, rng: Rng, c: Crypt, cx: number, cz: number): void {
  const { x, z } = c.centre(cx, cz);
  const h = ceilingAt(cx, cz);
  const y = CRYPT_Y + h;
  const tone = rng.r(0.17, 0.23);
  m.quad([x - EDGE, y, z - EDGE], [x + EDGE, y, z - EDGE], [x + EDGE, y, z + EDGE], [x - EDGE, y, z + EDGE], tone, [0, -1, 0]);
  const open = [[0, -1], [0, 1], [-1, 0], [1, 0]].filter(([dx, dz]) => c.tile(cx + dx, cz + dz) === "floor").length;
  const bh = h > 5 ? 0.6 : 0.45;
  // nervuras: atravessam o ladrilho a cada dois; nos salões também no outro sentido
  if (cz % 2 === 0) m.box(TILE, bh, 0.5, x, y - bh, z, rng.r(0.28, 0.34), { skip: TOP });
  if (open >= 3 && cx % 2 === 0) m.box(0.5, bh, TILE, x, y - bh - 0.02, z, rng.r(0.26, 0.32), { skip: TOP });
}

// ---- paredes --------------------------------------------------------------------------------

/**
 * Um pano de parede de blocos entre as alturas yA e yB, centrado em (px, pz), com a frente (+z local)
 * girada em `ry` e comprimento `len`. Fundo escuro = juntas; cada bloco só tem frente e topo.
 */
function wallRun(m: Builder, rng: Rng, px: number, pz: number, ry: number, len: number, yA: number, yB: number): void {
  const half = len / 2;
  const H = yB - yA;
  m.at(px, CRYPT_Y + yA, pz, ry, () => {
    m.quad([-half, 0, 0], [half, 0, 0], [half, H, 0], [-half, H, 0], 0.1, [0, 0, 1]);
    const rows = Math.max(1, Math.round(H / 0.75));
    const rh = H / rows;
    for (let k = 0; k < rows; k++) {
      const damp = yA === 0 ? 0.07 * Math.max(0, 1 - (k * rh) / 2) : 0; // pé da parede mais escuro
      let x = -half;
      if (k % 2 === 1) x -= rng.r(0.3, 0.8); // fiadas alternadas começam deslocadas
      while (x < half - 0.02) {
        const l = rng.r(0.8, 1.7);
        const a = Math.max(x, -half);
        const b = Math.min(x + l, half);
        const next = x + l;
        x = next;
        if (b - a < 0.12) continue;
        const p = rng.r(0.02, 0.1);
        m.box(b - a - 0.04, rh - 0.04, p + 0.1, (a + b) / 2, k * rh + 0.02, (p - 0.1) / 2, rng.t(STONE) - damp, {
          skip: BACK | LEFT | RIGHT | BOT,
        });
      }
    }
    if (yA === 0) {
      m.box(len, 0.3, 0.26, 0, 0, 0.12, 0.36, { skip: BACK | BOT }); // rodapé
      m.box(len, 0.28, 0.24, 0, H - 0.28, 0.11, 0.34, { skip: BACK | TOP }); // cornija
    }
  });
}

const DIRS: readonly (readonly [number, number])[] = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
];

function walls(m: Builder, c: Crypt): void {
  const isStairs = (cx: number, cz: number): boolean => {
    const p = c.centre(cx, cz);
    return c.things.some((t) => t.kind === "stairs" && t.x === p.x && t.z === p.z);
  };
  // paredes: panos contínuos de ladrilhos de chão com parede do mesmo lado
  for (const [dx, dz] of DIRS) {
    const alongX = dz !== 0; // o pano corre em x quando a parede está ao norte/sul
    const lines = alongX ? c.rows : c.cols;
    const span = alongX ? c.cols : c.rows;
    for (let line = 0; line < lines; line++) {
      let start = -1;
      let h = 0;
      const flush = (end: number): void => {
        if (start < 0) return;
        const a = alongX ? c.centre(start, line) : c.centre(line, start);
        const b = alongX ? c.centre(end, line) : c.centre(line, end);
        const px = (a.x + b.x) / 2 + dx * EDGE;
        const pz = (a.z + b.z) / 2 + dz * EDGE;
        const rng = makeRng(line * 977 + start * 131 + dx * 7 + dz * 13 + 5);
        wallRun(m, rng, px, pz, Math.atan2(-dx, -dz), (end - start + 1) * TILE, 0, h);
        start = -1;
      };
      for (let i = 0; i < span; i++) {
        const cx = alongX ? i : line;
        const cz = alongX ? line : i;
        const has = c.tile(cx, cz) === "floor" && c.tile(cx + dx, cz + dz) === "wall" && !(dz === 1 && isStairs(cx, cz));
        const hh = has ? ceilingAt(cx, cz) : 0;
        if (start >= 0 && (!has || hh !== h)) flush(i - 1);
        if (has && start < 0) {
          start = i;
          h = hh;
        }
      }
      flush(span - 1);
    }
  }
  // degraus de teto entre ladrilhos de chão vizinhos: o lintel do lado mais baixo até o mais alto
  for (let cz = 0; cz < c.rows; cz++) {
    for (let cx = 0; cx < c.cols; cx++) {
      if (c.tile(cx, cz) !== "floor") continue;
      for (const [dx, dz] of [[1, 0], [0, 1]] as const) {
        if (c.tile(cx + dx, cz + dz) !== "floor") continue;
        const h0 = ceilingAt(cx, cz);
        const h1 = ceilingAt(cx + dx, cz + dz);
        if (h0 === h1) continue;
        const p = c.centre(cx, cz);
        // o lintel olha pro lado do teto mais alto
        const [nx, nz] = h1 > h0 ? [dx, dz] : [-dx, -dz];
        const rng = makeRng(cx * 313 + cz * 71 + 9);
        wallRun(m, rng, p.x + dx * EDGE, p.z + dz * EDGE, Math.atan2(nx, nz), TILE, Math.min(h0, h1), Math.max(h0, h1));
      }
    }
  }
}

// ---- peças ----------------------------------------------------------------------------------

function pillar(p: Parts, rng: Rng, h: number): void {
  const m = p.m;
  m.box(1.35, 0.3, 1.35, 0, 0, 0, rng.t(STONE_DARK));
  m.prism(1.35, 1.35, 1.0, 1.0, 0.28, 0, 0.3, 0, rng.t(STONE));
  m.prism(1.0, 1.0, 0.88, 0.88, h - 0.55 - 0.58, 0, 0.58, 0, rng.t(STONE), { skip: BOT });
  m.box(1.06, 0.14, 1.06, 0, h * 0.45, 0, 0.4); // anel de pedra no meio
  m.prism(0.88, 0.88, 1.3, 1.3, 0.35, 0, h - 0.55, 0, rng.t(STONE));
  m.box(1.42, 0.2, 1.42, 0, h - 0.2, 0, rng.t(STONE_DARK), { skip: TOP });
}

function sarcophagus(p: Parts, rng: Rng, variant: number): void {
  const m = p.m;
  m.box(1.5, 0.2, 2.8, 0, 0, 0, rng.t(STONE_DARK));
  m.prism(1.3, 2.6, 1.2, 2.5, 0.7, 0, 0.2, 0, rng.t(STONE), { skip: BOT });
  for (const z of [-0.8, 0, 0.8]) m.box(1.34, 0.5, 0.1, 0, 0.3, z, 0.4); // aros entalhados
  m.box(1.36, 0.1, 2.5, 0, 0.12, 0, 0.45, { skip: BOT });
  const slid = variant % 3 === 0;
  const broken = variant % 3 === 1;
  const lid = (): void => {
    m.prism(1.3, 2.6, 1.12, 2.4, 0.2, 0, 0, 0, rng.t(STONE), { skip: BOT });
    m.prism(1.12, 2.4, 0.5, 1.9, 0.26, 0, 0.2, 0, rng.t(STONE));
    m.bar([0, 0.5, -0.8], [0, 0.5, 0.8], 0.1, 0.42); // espinha da tampa
    m.box(0.5, 0.06, 0.1, 0, 0.47, 0.35, 0.42); // braços da cruz
    if (broken) m.box(0.5, 0.2, 0.5, 0.45, 0.2, 1.2, STONE[0], { ry: 0.5 }); // pedaço lascado ao lado
  };
  if (slid) {
    // tampa empurrada: o ventre aberto, escuro, com um osso
    m.box(1.0, 0.04, 2.3, 0, 0.88, 0, HOLE, { skip: BOT });
    m.bar([-0.2, 0.92, -0.5], [0.3, 0.92, 0.3], 0.08, BONE);
    m.at(0.4, 0.9, 0.85, 0.2, lid);
  } else {
    m.at(0, 0.9, 0, 0, lid);
  }
}

function urn(p: Parts, rng: Rng, variant: number): void {
  const m = p.m;
  const tone = rng.r(0.5, 0.62);
  const shape = (): void => {
    m.cyl(0.2, 0.26, 0.12, 8, 0, 0, 0, tone * 0.85, { skip: BOT });
    m.cyl(0.26, 0.4, 0.3, 8, 0, 0.12, 0, tone, { skip: BOT | TOP });
    m.cyl(0.4, 0.22, 0.28, 8, 0, 0.42, 0, tone * 1.05, { skip: BOT | TOP });
    m.cyl(0.22, 0.2, 0.12, 8, 0, 0.7, 0, tone * 0.9, { skip: BOT | TOP });
    m.cyl(0.2, 0.27, 0.08, 8, 0, 0.82, 0, tone, { skip: BOT });
    m.box(0.07, 0.22, 0.07, 0.42, 0.45, 0, tone * 0.8); // alças
    m.box(0.07, 0.22, 0.07, -0.42, 0.45, 0, tone * 0.8);
  };
  if (variant % 3 === 0) {
    // tombada, com cacos
    m.frame(0.45, 0.4, 0, 0, variant, PI / 2 + 0.1, shape);
    for (let k = 0; k < 4; k++) m.chunk(rng, 0.14, rng.r(-0.8, 0.9), 0, rng.r(-0.7, 0.7), tone * 0.9, 0.4);
  } else {
    shape();
    if (variant % 3 === 1) {
      m.at(0.75, 0, 0.4, 0.5, () => {
        m.cyl(0.14, 0.22, 0.2, 7, 0, 0, 0, tone, { skip: BOT | TOP });
        m.cyl(0.22, 0.12, 0.2, 7, 0, 0.2, 0, tone * 1.05, { skip: BOT });
      });
    }
  }
}

function torch(p: Parts): void {
  const { m, g } = p;
  const z = 0.12;
  m.box(0.2, 0.5, 0.06, 0, 1.95, z, IRON[1]); // chapa na parede
  m.bar([0, 2.1, z], [0, 2.1, z + 0.26], 0.05, IRON[0]); // braço
  m.cyl(0.06, 0.1, 0.14, 6, 0, 1.98, z + 0.28, IRON[1]); // copa
  m.bar([0, 1.95, z + 0.28], [0, 2.5, z + 0.3], 0.07, 0.25); // cabo
  m.cyl(0.07, 0.1, 0.14, 6, 0, 2.5, z + 0.3, 0.2); // pano embebido
  g.cyl(0.12, 0, 0.42, 6, 0, 2.62, z + 0.3, 1);
  g.cyl(0.07, 0, 0.3, 5, 0.04, 2.62, z + 0.34, 1, { ry: 0.6 });
}

function brazier(p: Parts, rng: Rng): void {
  const { m, g } = p;
  for (let k = 0; k < 3; k++) {
    const a = (k * 2 * PI) / 3 + 0.3;
    m.bar([Math.cos(a) * 0.45, 0, Math.sin(a) * 0.45], [Math.cos(a) * 0.2, 0.9, Math.sin(a) * 0.2], 0.08, IRON[0]);
  }
  m.cyl(0.3, 0.3, 0.05, 9, 0, 0.42, 0, IRON[1]); // aro que une as pernas
  m.cyl(0.16, 0.46, 0.3, 10, 0, 0.88, 0, IRON[1], { skip: TOP });
  m.cyl(0.5, 0.5, 0.06, 10, 0, 1.16, 0, IRON[0], { skip: TOP | BOT });
  m.cyl(0.42, 0.42, 0.04, 10, 0, 1.12, 0, HOLE, { skip: BOT });
  g.cyl(0.4, 0.36, 0.06, 9, 0, 1.12, 0, 1); // brasas
  g.cyl(0.26, 0, 0.75, 6, 0, 1.17, 0, 1, { ry: rng.r(0, PI) });
  for (let k = 0; k < 3; k++) {
    const a = (k * 2 * PI) / 3 + rng.r(0, 1);
    g.cyl(0.14, 0, 0.45, 5, Math.cos(a) * 0.2, 1.17, Math.sin(a) * 0.2, 1);
  }
}

function bones(p: Parts, rng: Rng): void {
  const m = p.m;
  // crânio
  const sx = rng.r(-0.25, 0.25);
  const sz = rng.r(-0.25, 0.25);
  m.at(sx, 0, sz, rng.r(0, 2 * PI), () => {
    m.box(0.2, 0.17, 0.22, 0, 0.04, 0, BONE);
    m.box(0.15, 0.06, 0.15, 0, 0, 0.05, BONE * 0.9);
    m.box(0.05, 0.05, 0.04, -0.05, 0.1, 0.11, HOLE);
    m.box(0.05, 0.05, 0.04, 0.05, 0.1, 0.11, HOLE);
  });
  // ossos longos jogados
  for (let k = 0; k < 7; k++) {
    const a = rng.r(0, 2 * PI);
    const d = rng.r(0.15, 0.6);
    const l = rng.r(0.3, 0.6);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const x = ca * d;
    const z = sa * d;
    const b = rng.r(0, PI);
    m.bar([x - Math.cos(b) * l * 0.5, 0.05, z - Math.sin(b) * l * 0.5], [x + Math.cos(b) * l * 0.5, 0.06, z + Math.sin(b) * l * 0.5], 0.06, BONE * rng.r(0.9, 1));
  }
  // costelas
  for (let k = 0; k < 3; k++) m.box(0.3, 0.05, 0.05, rng.r(-0.4, 0.4), 0.04, rng.r(-0.5, 0.5), BONE * 0.95, { ry: rng.r(0, PI) });
}

function rubble(p: Parts, rng: Rng): void {
  const m = p.m;
  for (let k = 0; k < 9; k++) {
    const a = rng.r(0, 2 * PI);
    const d = rng.r(0, 1.1);
    m.chunk(rng, rng.r(0.2, 0.55), Math.cos(a) * d, 0, Math.sin(a) * d, rng.t(STONE_DARK), 0.5);
  }
  for (let k = 0; k < 2; k++) {
    // blocos inteiros caídos do muro
    m.box(rng.r(0.7, 1.1), rng.r(0.3, 0.5), rng.r(0.4, 0.6), rng.r(-0.7, 0.7), 0, rng.r(-0.7, 0.7), rng.t(STONE), { ry: rng.r(0, PI), rz: rng.r(-0.2, 0.2) });
  }
}

function statue(p: Parts, rng: Rng): void {
  const m = p.m;
  const t = (): number => rng.r(0.55, 0.62);
  m.box(1.0, 0.35, 1.0, 0, 0, 0, STONE_DARK[0]);
  m.prism(0.95, 0.7, 0.5, 0.4, 1.45, 0, 0.35, 0, t(), { skip: BOT }); // manto
  m.box(0.2, 1.0, 0.06, 0, 0.4, 0.34, 0.45); // dobras
  m.box(0.72, 0.3, 0.44, 0, 1.45, 0, t()); // ombros
  m.prism(0.44, 0.46, 0.3, 0.32, 0.55, 0, 1.75, 0.02, t(), { rx: 0.12 }); // capuz inclinado
  m.cyl(0.2, 0, 0.3, 4, 0, 2.28, 0.06, t(), { ry: PI / 4 });
  m.box(0.22, 0.26, 0.06, 0, 1.95, 0.22, HOLE); // rosto na sombra
  m.bar([-0.34, 1.52, 0.1], [-0.04, 1.28, 0.4], 0.16, 0.5); // braços cruzados à frente
  m.bar([0.34, 1.52, 0.1], [0.04, 1.28, 0.4], 0.16, 0.5);
  m.box(0.14, 0.14, 0.14, 0, 1.22, 0.42, 0.7); // mãos
  m.bar([0, 1.2, 0.42], [0, 0.42, 0.42], 0.07, 0.62); // espada com a ponta no chão
  m.box(0.42, 0.06, 0.08, 0, 1.28, 0.42, 0.5);
}

/** Pedra facetada: coroa, cintura de seis lados e pavilhão. Em `glow`. */
function gem(g: Builder, cx: number, cy: number, cz: number, r: number, h: number): void {
  const ring = (rad: number, y: number, ph: number, k: number): V3 => [cx + rad * Math.cos(ph + (k * PI) / 3), y, cz + rad * Math.sin(ph + (k * PI) / 3)];
  const gy = cy;
  const uy = cy + h * 0.55;
  for (let k = 0; k < 6; k++) {
    const g0 = ring(r, gy, 0, k);
    const g1 = ring(r, gy, 0, k + 1);
    const u0 = ring(r * 0.55, uy, PI / 6, k);
    const u1 = ring(r * 0.55, uy, PI / 6, k + 1);
    const out = (a: V3, b: V3, c: V3): V3 => [(a[0] + b[0] + c[0]) / 3 - cx, (a[1] + b[1] + c[1]) / 3 - cy, (a[2] + b[2] + c[2]) / 3 - cz];
    g.tri(g0, g1, u0, 1, out(g0, g1, u0)); // coroa
    g.tri(u0, u1, g1, 1, out(u0, u1, g1));
    g.tri([cx, uy, cz], u0, u1, 1, [0, 1, 0]); // mesa
    const bot: V3 = [cx, cy - h * 0.8, cz];
    g.tri(g0, g1, bot, 1, out(g0, g1, bot)); // pavilhão
  }
}

function altar(p: Parts): void {
  const { m, g } = p;
  // estrado de três degraus (a frente é +z; a parede fica em z = -1.5)
  m.box(6.0, 0.15, 3.6, 0, 0, 0.3, 0.45, { skip: BOT });
  m.box(5.2, 0.15, 3.1, 0, 0.15, 0.05, 0.5, { skip: BOT });
  m.box(4.4, 0.15, 2.6, 0, 0.3, -0.2, 0.56, { skip: BOT });
  // mesa de pedra
  m.box(0.6, 0.55, 0.9, -0.85, 0.45, 0, 0.48);
  m.box(0.6, 0.55, 0.9, 0.85, 0.45, 0, 0.48);
  m.box(2.6, 0.25, 1.1, 0, 1.0, 0, 0.6);
  m.box(2.7, 0.08, 1.2, 0, 1.25, 0, 0.5, { skip: BOT });
  // retábulo contra a parede
  m.box(3.6, 3.4, 0.4, 0, 0.45, -1.3, 0.42, { skip: BACK | BOT });
  m.prism(3.6, 0.4, 1.0, 0.3, 0.9, 0, 3.85, -1.3, 0.4);
  for (let k = 0; k < 5; k++) m.box(0.1, 2.6, 0.06, -1.3 + k * 0.65, 0.7, -1.08, 0.33); // entalhes verticais
  // berço de ferro e a Pedra de Brasa
  m.prism(0.5, 0.5, 0.28, 0.28, 0.14, 0, 1.33, 0, IRON[0]);
  gem(g, 0, 1.76, 0, 0.17, 0.32);
  g.cyl(0.03, 0, 0.12, 4, 0, 2.1, 0, 1);
  // candelabros baixos nos cantos da mesa
  for (const sx of [-1, 1]) {
    m.cyl(0.1, 0.1, 0.35, 6, sx * 1.1, 1.33, 0.3, 0.8);
    g.cyl(0.05, 0, 0.16, 4, sx * 1.1, 1.68, 0.3, 1);
  }
}

function chest(p: Parts): void {
  const m = p.m;
  m.box(1.0, 0.5, 0.64, 0, 0, 0, TIMBER[1]);
  m.box(1.04, 0.06, 0.68, 0, 0, 0, 0.2); // base
  for (const x of [-0.3, 0.3]) m.box(0.07, 0.52, 0.67, x, 0, 0, IRON[1]);
  const ry = 0.26;
  const rz = 0.32;
  const arc = (x0: number, x1: number, grow: number, tone: number): void => {
    const pt = (a: number, x: number): V3 => [x, 0.5 + (ry + grow) * Math.sin(a), (rz + grow) * Math.cos(a)];
    const n = 6;
    for (let k = 0; k < n; k++) {
      const a0 = (PI * k) / n;
      const a1 = (PI * (k + 1)) / n;
      const mid = (a0 + a1) / 2;
      m.quad(pt(a0, x0), pt(a1, x0), pt(a1, x1), pt(a0, x1), tone, [0, Math.sin(mid), Math.cos(mid)]);
    }
    for (let k = 0; k < n; k++) {
      const a0 = (PI * k) / n;
      const a1 = (PI * (k + 1)) / n;
      m.tri([x1, 0.5, 0], pt(a0, x1), pt(a1, x1), tone, [1, 0, 0]);
      m.tri([x0, 0.5, 0], pt(a0, x0), pt(a1, x0), tone, [-1, 0, 0]);
    }
  };
  arc(-0.5, 0.5, 0, TIMBER[0]);
  for (const x of [-0.3, 0.3]) arc(x - 0.035, x + 0.035, 0.025, IRON[0]);
  m.box(0.12, 0.16, 0.05, 0, 0.36, 0.34, IRON[1]); // fechadura
}

function door(p: Parts, rng: Rng, h: number): void {
  const m = p.m;
  for (const s of [-1, 1]) {
    m.box(0.62, 0.25, 0.86, s * 1.19, 0, 0, STONE_DARK[1]); // base da ombreira
    m.box(0.5, 2.9, 0.74, s * 1.25, 0.25, 0, rng.t(STONE));
    m.box(0.62, 0.2, 0.86, s * 1.19, 2.7, 0, STONE_DARK[1]); // capitel
  }
  m.box(3.0, 0.5, 0.8, 0, 2.9, 0, rng.t(STONE)); // verga
  m.box(0.5, 0.64, 0.9, 0, 2.86, 0, 0.7, { skip: BOT }); // pedra-chave
  m.box(3.0, Math.max(0.2, h - 3.4), 0.7, 0, 3.4, 0, rng.t(STONE_DARK)); // até o teto
  // folha de madeira arrombada, aberta junto à ombreira
  m.at(-0.95, 0, 0.05, 1.35, () => {
    m.box(1.0, 2.5, 0.1, 0.5, 0.05, 0, TIMBER[0]);
    for (const y of [0.4, 1.4, 2.2]) m.box(1.02, 0.1, 0.13, 0.5, y, 0, IRON[0]);
  });
}

function stairs(p: Parts): void {
  const m = p.m;
  const n = 18;
  const rise = 0.25;
  const run = 0.33;
  const hw = 1.3; // meia largura do vão
  const roof = 2.9;
  for (let k = 0; k < n; k++) {
    const zc = -1.5 - run * (k + 0.5);
    const z0 = -1.5 - run * k;
    const z1 = z0 - run;
    const dark = Math.max(0.03, 0.55 * (1 - k / n) ** 1.3);
    m.box(2 * hw, rise, run, 0, rise * k, zc, dark, { skip: BOT | BACK | LEFT | RIGHT });
    // paredes do túnel: faixa por degrau, escurecendo
    const top = rise * (k + 1) + roof;
    m.quad([hw, 0, z0], [hw, 0, z1], [hw, top, z1], [hw, top, z0], dark * 0.7, [-1, 0, 0]);
    m.quad([-hw, 0, z0], [-hw, 0, z1], [-hw, top, z1], [-hw, top, z0], dark * 0.7, [1, 0, 0]);
    // teto inclinado, quase preto
    m.quad([-hw, top - rise, z0], [hw, top - rise, z0], [hw, top, z1], [-hw, top, z1], dark * 0.3, [0, -1, 0]);
  }
  // boca escura no topo
  const zEnd = -1.5 - run * n;
  m.quad([-hw, rise * n, zEnd], [hw, rise * n, zEnd], [hw, rise * n + roof, zEnd], [-hw, rise * n + roof, zEnd], 0.02, [0, 0, 1]);
  // moldura da boca, na face da parede (z = -1.5)
  for (const s of [-1, 1]) m.box(0.3, roof, 0.5, s * (hw + 0.15), 0, -1.4, 0.5);
  m.box(2 * hw + 0.6, 4.5 - roof, 0.5, 0, roof, -1.4, 0.46);
  m.box(2 * hw + 0.9, 0.2, 0.7, 0, roof - 0.05, -1.4, 0.38, { skip: TOP });
}

// ---- montagem -------------------------------------------------------------------------------

function place(p: Parts, t: CryptThing, i: number, h: number): void {
  const rng = makeRng(i * 7919 + 13);
  // cada peça desenha nos dois construtores, cada um no seu sub-espaço
  p.m.at(t.x, CRYPT_Y, t.z, t.rot, () =>
    p.g.at(t.x, CRYPT_Y, t.z, t.rot, () => {
      switch (t.kind) {
        case "pillar":
          return pillar(p, rng, h);
        case "sarcophagus":
          return sarcophagus(p, rng, i);
        case "urn":
          return urn(p, rng, i);
        case "torch":
          return torch(p);
        case "brazier":
          return brazier(p, rng);
        case "bones":
          return bones(p, rng);
        case "rubble":
          return rubble(p, rng);
        case "statue":
          return statue(p, rng);
        case "altar":
          return altar(p);
        case "chest":
          return chest(p);
        case "door":
          return door(p, rng, h);
        case "stairs":
          return stairs(p);
      }
    }),
  );
}

/** A cripta inteira: sólido (cinza por vértice) e brilho (fogo e a Pedra de Brasa). */
export function buildCrypt(): { solid: THREE.BufferGeometry; glow: THREE.BufferGeometry } {
  const c = crypt();
  const m = new Builder();
  const g = new Builder();
  const rng = makeRng(2024);
  for (let cz = 0; cz < c.rows; cz++) {
    for (let cx = 0; cx < c.cols; cx++) {
      if (c.tile(cx, cz) !== "floor") continue;
      const p = c.centre(cx, cz);
      floorTile(m, rng, p.x, p.z);
      ceilingTile(m, rng, c, cx, cz);
    }
  }
  walls(m, c);
  const parts: Parts = { m, g };
  c.things.forEach((t, i) => {
    const cx = Math.floor(t.x / TILE + c.cols / 2);
    const cz = Math.floor(t.z / TILE + c.rows / 2);
    place(parts, t, i, ceilingAt(cx, cz));
  });
  return { solid: m.build(), glow: g.build() };
}
