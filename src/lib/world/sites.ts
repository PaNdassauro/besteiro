import { place, PLACES, ROADS, bridgeSpots, LAKE, roadDist, type PlaceId, type Pt } from "./layout";
import { hash2 } from "./noise";
import { groundAt, waterLevel } from "./field";
import { finds, type Find } from "./finds";
import type { BeaconKind } from "./beacons";
import { MINOR_PIECE, minors } from "./minor";
import { lakeRadius, riverAt } from "./terrain";
import type { Structure, StructureKind } from "./types";

/** Tamanho padrão (w × d × h) de cada construção. O desenho segue o mesmo número. */
export const SIZE: Record<StructureKind, { w: number; d: number; h: number }> = {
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

/**
 * Construção com o lugar a que pertence (pra NPC, missão e descoberta). `place` é null fora de
 * qualquer lugar de `PLACES`; os achados de `finds.ts` ficam em null e guardam o `id` em `find`.
 */
export type Site = Structure & {
  place: PlaceId | null;
  find?: number;
  /** Coisa pequena de pegar ou ler (miúdo, marco): o desenho a recorta do chão como recorta gente e bicho. */
  cut?: true;
};

/** Giro que faz a frente (+z local) olhar de (x, z) para (tx, tz). */
export const faceTo = (x: number, z: number, tx: number, tz: number): number => Math.atan2(tx - x, tz - z);

class Builder {
  readonly out: Site[] = [];
  private n = 0;
  private findId: number | undefined;
  constructor(private at: PlaceId | null) {}

  for(at: PlaceId | null): this {
    this.at = at;
    this.findId = undefined;
    return this;
  }

  /** As próximas peças pertencem ao achado `id` (e a nenhum lugar). */
  forFind(id: number): this {
    this.at = null;
    this.findId = id;
    return this;
  }

  put(kind: StructureKind, x: number, z: number, rot: number, size: Partial<{ w: number; d: number; h: number }> = {}, y?: number): Site {
    const s: Site = {
      kind,
      x,
      z,
      y: y ?? groundAt(x, z),
      rot,
      ...SIZE[kind],
      ...size,
      seed: 1 + Math.floor(hash2(Math.round(x * 10), Math.round(z * 10), 77) * 1e6) + this.n++,
      place: this.at,
      ...(this.findId === undefined ? {} : { find: this.findId }),
    };
    this.out.push(s);
    return s;
  }
}

/** Ângulo (no plano, atan2(z, x)) do primeiro trecho de cada estrada que sai do lugar. */
function roadAngles(id: PlaceId): number[] {
  const p = place(id);
  const out: number[] = [];
  for (const r of ROADS) {
    for (let i = 0; i < r.length; i++) {
      if (Math.hypot(r[i].x - p.x, r[i].z - p.z) > 1) continue;
      const nb = [r[i - 1], r[i + 1]].filter((q) => q !== undefined);
      for (const q of nb) out.push(Math.atan2(q.z - p.z, q.x - p.x));
    }
  }
  return out;
}

const angDiff = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** Planta girada: centro, meias medidas e giro (o mesmo `rot` das construções). */
export type Rect = { x: number; z: number; rot: number; hw: number; hd: number };

/** Os quatro cantos, mais o meio de cada lado e o centro (pra conferir contra estrada). */
function rectPoints(r: Rect): Pt[] {
  const c = Math.cos(r.rot);
  const s = Math.sin(r.rot);
  const out: Pt[] = [{ x: r.x, z: r.z }];
  for (const [lx, lz] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
    const ox = lx * r.hw;
    const oz = lz * r.hd;
    out.push({ x: r.x + ox * c + oz * s, z: r.z - ox * s + oz * c });
  }
  return out;
}

/** Duas plantas giradas se tocam (com folga `gap`)? Teste do eixo separador. */
export function rectsOverlap(a: Rect, b: Rect, gap = 0): boolean {
  const axes: Pt[] = [
    { x: Math.cos(a.rot), z: -Math.sin(a.rot) },
    { x: Math.sin(a.rot), z: Math.cos(a.rot) },
    { x: Math.cos(b.rot), z: -Math.sin(b.rot) },
    { x: Math.sin(b.rot), z: Math.cos(b.rot) },
  ];
  const reach = (r: Rect, n: Pt): number => {
    const c = Math.cos(r.rot);
    const s = Math.sin(r.rot);
    return Math.abs(n.x * c - n.z * s) * r.hw + Math.abs(n.x * s + n.z * c) * r.hd;
  };
  for (const n of axes) {
    const d = Math.abs((b.x - a.x) * n.x + (b.z - a.z) * n.z);
    if (d > reach(a, n) + reach(b, n) + gap) return false;
  }
  return true;
}

/** Distância de (x, z) à planta (0 se estiver dentro). */
function rectDist(r: Rect, x: number, z: number): number {
  const c = Math.cos(r.rot);
  const s = Math.sin(r.rot);
  const lx = (x - r.x) * c - (z - r.z) * s;
  const lz = (x - r.x) * s + (z - r.z) * c;
  return Math.hypot(Math.max(0, Math.abs(lx) - r.hw), Math.max(0, Math.abs(lz) - r.hd));
}

/** Onde a estátua da praça fica, em relação ao centro da vila (entre duas estradas). */
const STATUE_AT = { x: 8.5, z: -3.2 };

function village(b: Builder): void {
  const v = place("vau");
  b.for("vau");
  const roads = roadAngles("vau");
  const R = 40;
  // paliçada em anel, com portão onde cada estrada entra
  const seg = 8;
  const steps = Math.round((2 * Math.PI * R) / seg);
  for (let i = 0; i < steps; i++) {
    const th = (i / steps) * Math.PI * 2;
    const x = v.x + Math.cos(th) * R;
    const z = v.z + Math.sin(th) * R;
    const rot = Math.atan2(-Math.cos(th), -Math.sin(th));
    const near = roads.some((a) => angDiff(a, th) < (seg / R) * 0.55);
    b.put(near ? "gate" : "palisade", x, z, rot, { w: seg + 0.4 });
  }
  // casas em volta da praça: raio e ângulo variam com ruído da posição, algumas olham pra rua
  const plans: { th: number; r: number; kind: StructureKind; i: number }[] = [];
  for (let i = 0; i < 11; i++) {
    const th = (i / 11) * Math.PI * 2 + 0.2;
    if (roads.some((a) => angDiff(a, th) < 0.32)) continue;
    plans.push({ th, r: 25 + (i % 2) * 3, kind: "house", i });
  }
  // a maior casa do lado norte vira a taverna; a do lado do portão leste, a ferraria
  let north = 0;
  plans.forEach((h, i) => {
    if (Math.sin(h.th) < Math.sin(plans[north].th)) north = i;
  });
  plans[north].kind = "longhouse";
  plans[north].r = 22;
  let east = north === 0 ? 1 : 0;
  plans.forEach((h, i) => {
    if (i !== north && Math.cos(h.th) > Math.cos(plans[east].th)) east = i;
  });
  plans[east].kind = "forge";

  // o que já ocupa a praça (centro e raio): as casas se afastam disso
  const plaza = [
    { x: v.x + 3, z: v.z - 2, r: 1.3 },
    { x: v.x - 7, z: v.z + 6, r: 1.3 },
    { x: v.x + 9, z: v.z + 5, r: 1.4 },
    { x: v.x - 10, z: v.z - 8, r: 1.9 },
    { x: v.x + 6, z: v.z + 10, r: 0.6 },
    { x: v.x + STATUE_AT.x, z: v.z + STATUE_AT.z, r: 1.2 },
  ];
  const taken: Rect[] = [];
  const noise = (i: number, k: number, salt: number): number => hash2(i * 131 + k, salt, 4242) * 2 - 1;
  const fits = (kind: StructureKind, r: Rect): boolean => {
    const reach = Math.hypot(r.hw, r.hd);
    const d = Math.hypot(r.x - v.x, r.z - v.z);
    if (d + reach > R - 3.8) return false; // dentro da paliçada, com folga pro portão
    if (kind !== "house" && d - reach < 10) return false; // a ferraria e a taverna não invadem a praça
    if (rectPoints(r).some((p) => roadDist(p.x, p.z) < 4.2)) return false;
    if (plaza.some((q) => rectDist(r, q.x, q.z) < q.r + 2.4)) return false;
    return taken.every((o) => !rectsOverlap(r, o, 1.4));
  };
  /** Ponto da rua mais perto (as estradas saem retas do centro da vila). */
  const streetPoint = (x: number, z: number): Pt => {
    let best: Pt = { x: v.x, z: v.z };
    let bd = Infinity;
    for (const a of roads) {
      const t = Math.min(R - 4, Math.max(8, (x - v.x) * Math.cos(a) + (z - v.z) * Math.sin(a)));
      const p = { x: v.x + Math.cos(a) * t, z: v.z + Math.sin(a) * t };
      const dd = Math.hypot(p.x - x, p.z - z);
      if (dd < bd) {
        bd = dd;
        best = p;
      }
    }
    return best;
  };
  // as âncoras (taverna, ferraria) escolhem primeiro; as casas comuns se acomodam em volta
  for (const h of [...plans].sort((p, q) => Number(p.kind === "house") - Number(q.kind === "house"))) {
    const sz = SIZE[h.kind];
    const anchor = h.kind !== "house";
    // sorteios de verdade primeiro; se nada couber, o jitter encolhe até a posição original
    let spot: { x: number; z: number; rot: number } | null = null;
    for (let k = 0; k < 40 && !spot; k++) {
      const amp = k < 24 ? 1 : Math.max(0, 1 - (k - 23) / 16);
      const th = h.th + 0.25 * noise(h.i, k, 1) * amp;
      const r = h.r + (anchor ? 2.5 : 6) * noise(h.i, k, 2) * amp;
      const x = v.x + Math.cos(th) * r;
      const z = v.z + Math.sin(th) * r;
      let rot = faceTo(x, z, v.x, v.z);
      if (!anchor) {
        const toStreet = hash2(h.i, k, 4243) < 0.45;
        const sp = toStreet ? streetPoint(x, z) : { x: v.x, z: v.z };
        rot = faceTo(x, z, sp.x, sp.z) + 0.3 * noise(h.i, k, 3) * (toStreet ? 0.6 : 1);
      }
      const rect: Rect = { x, z, rot, hw: sz.w / 2, hd: sz.d / 2 };
      if (fits(h.kind, rect)) spot = { x, z, rot };
    }
    // último recurso: a posição original de sempre
    if (!spot) {
      const x = v.x + Math.cos(h.th) * h.r;
      const z = v.z + Math.sin(h.th) * h.r;
      spot = { x, z, rot: faceTo(x, z, v.x, v.z) };
    }
    const s = b.put(h.kind, spot.x, spot.z, spot.rot);
    taken.push({ x: s.x, z: s.z, rot: s.rot, hw: s.w / 2, hd: s.d / 2 });
    // cada casa com alguma coisa na porta: caixotes, carroça ou cerca de horta
    if (h.kind !== "house") continue;
    const k = Math.floor(hash2(Math.round(s.x), Math.round(s.z), 3) * 3);
    const flip = hash2(h.i, 9, 4244) < 0.5 ? 1 : -1;
    for (const side of [flip, -flip]) {
      const ox = s.x + Math.cos(s.rot) * side * (s.w / 2 + 2.2);
      const oz = s.z - Math.sin(s.rot) * side * (s.w / 2 + 2.2);
      const rot = k === 0 ? s.rot + 0.4 : k === 1 ? s.rot + 1.2 : s.rot + Math.PI / 2;
      const kind: StructureKind = k === 0 ? "crates" : k === 1 ? "cart" : "fence";
      const pr: Rect = { x: ox, z: oz, rot, hw: (k === 2 ? 6 : SIZE[kind].w) / 2, hd: (k === 2 ? 0.3 : SIZE[kind].d) / 2 };
      const ok =
        Math.hypot(ox - v.x, oz - v.z) + Math.hypot(pr.hw, pr.hd) < R - 2.5 &&
        rectPoints(pr).every((p) => roadDist(p.x, p.z) > 3.4) &&
        taken.every((o) => !rectsOverlap(pr, o, 0.4)) &&
        plaza.every((q) => rectDist(pr, q.x, q.z) > q.r + 1);
      if (!ok) continue;
      if (k === 2) b.put("fence", ox, oz, rot, { w: 6 });
      else b.put(kind, ox, oz, rot);
      taken.push(pr);
      break;
    }
  }
  b.put("well", v.x + 3, v.z - 2, 0.3);
  b.put("shrine", v.x - 7, v.z + 6, faceTo(v.x - 7, v.z + 6, v.x, v.z));
  b.put("crates", v.x + 9, v.z + 5, 0.7);
  b.put("cart", v.x - 10, v.z - 8, 2.1);
  b.put("signpost", v.x + 6, v.z + 10, 0.5);
  b.put("statue", v.x + STATUE_AT.x, v.z + STATUE_AT.z, faceTo(v.x + STATUE_AT.x, v.z + STATUE_AT.z, v.x, v.z));
  // moinho fora da paliçada, perto do rio
  b.put("mill", -36, 96, faceTo(-36, 96, -10, 78));
  // horta cercada e casa da fazenda ao sul
  const fx = -40;
  const fz = 205;
  for (let i = 0; i < 4; i++) {
    b.put("fence", fx - 9 + i * 6, fz - 8, 0);
    b.put("fence", fx - 9 + i * 6, fz + 8, 0);
  }
  for (let i = 0; i < 3; i++) {
    b.put("fence", fx - 12, fz - 5 + i * 6 - 1, Math.PI / 2);
    b.put("fence", fx + 12, fz - 5 + i * 6 - 1, Math.PI / 2);
  }
  b.put("house", fx + 20, fz + 4, faceTo(fx + 20, fz + 4, fx, fz));
  b.put("rack", fx + 15, fz - 9, 0.3);
}

function fort(b: Builder): void {
  const f = place("forte");
  b.for("forte");
  const half = 17;
  const entry = faceTo(f.x, f.z, 125, -55); // a frente olha pra estrada
  const c = Math.cos(entry);
  const s = Math.sin(entry);
  // local (lx, lz) → mundo, com a frente (+z local) virada pra estrada
  const w = (lx: number, lz: number) => ({ x: f.x + lx * c + lz * s, z: f.z - lx * s + lz * c });
  const sides: [number, number, number, boolean][] = [
    [0, -half, 0, false],
    [-half, 0, Math.PI / 2, false],
    [half, 0, Math.PI / 2, false],
  ];
  for (const [lx, lz, r] of sides) {
    for (const k of [-1, 0, 1]) {
      const along = k * 11;
      const p = r === 0 ? w(lx + along, lz) : w(lx, lz + along);
      if (k !== 0 || hash2(lx, lz, 5) > 0.3) b.put("ruinWall", p.x, p.z, entry + r, { w: 11, h: 4 + 2 * hash2(k, lx, 9) });
    }
  }
  // frente: dois muros e a brecha da entrada
  for (const k of [-1, 1]) {
    const p = w(k * 12, half);
    b.put("ruinWall", p.x, p.z, entry, { w: 10, h: 5 });
  }
  for (const [lx, lz] of [
    [-half, -half],
    [half, -half],
    [-half, half],
    [half, half],
  ]) {
    const p = w(lx, lz);
    b.put("ruinTower", p.x, p.z, entry + hash2(lx, lz, 1) * 6, { h: 9 + 6 * hash2(lx, lz, 2) });
  }
  const keep = w(0, -6);
  b.put("tower", keep.x, keep.z, entry, { h: 16 });
  for (const [lx, lz, kind] of [
    [-9, 6, "tent"],
    [8, 7, "tent"],
    [-9, -4, "tent"],
    [2, 9, "campfire"],
    [9, -3, "crates"],
    [-4, 12, "brazier"],
    [5, 13, "brazier"],
    [11, 2, "rack"],
    [-12, 11, "crates"],
  ] as const) {
    const p = w(lx, lz);
    b.put(kind, p.x, p.z, faceTo(p.x, p.z, f.x, f.z));
  }
  // estandartes rasgados no muro (dois na frente, um no fundo) e a estátua quebrada no pátio
  for (const [lx, lz] of [
    [-9, 13.3],
    [9, 13.3],
    [0, -14.5],
  ] as const) {
    const p = w(lx, lz);
    b.put("banner", p.x, p.z, faceTo(p.x, p.z, f.x, f.z));
  }
  const st = w(-3, 2);
  const statue = b.put("statue", st.x, st.z, entry + 0.3);
  statue.seed = brokenSeed(statue.seed);
}

/** Seed da estátua que a deixa quebrada (a cabeça rolou no chão): múltipla de 5. */
const brokenSeed = (seed: number): number => seed - (seed % 5) + 5;

function sites(b: Builder): void {
  // encruzilhada
  const e = place("encruzilhada");
  b.for("encruzilhada").put("signpost", e.x + 4, e.z + 3, 0.4);
  b.put("shrine", e.x - 6, e.z + 5, faceTo(e.x - 6, e.z + 5, e.x, e.z));
  // forca entre as estradas do oeste e do sul, de lado pra encruzilhada
  b.put("gallows", e.x - 11, e.z + 1.5, faceTo(e.x - 11, e.z + 1.5, e.x, e.z));

  // pedras de pé: anel de monólitos e um altar no meio
  const p = place("pedras");
  b.for("pedras");
  for (let i = 0; i < 9; i++) {
    const th = (i / 9) * Math.PI * 2;
    const x = p.x + Math.cos(th) * 9;
    const z = p.z + Math.sin(th) * 9;
    b.put("standingStone", x, z, faceTo(x, z, p.x, p.z), { h: 3.6 + 1.8 * hash2(i, 1, 4) });
  }
  b.put("runestone", p.x, p.z, faceTo(p.x, p.z, 10, 40));
  b.put("shrine", p.x + 4.2, p.z + 3.2, 0.8);

  fort(b);

  // torre do vigia
  const t = place("torre");
  b.for("torre").put("tower", t.x, t.z, faceTo(t.x, t.z, 165, 72));
  b.put("brazier", t.x - 5, t.z + 4, 0);
  b.put("crates", t.x + 5, t.z + 3, 0.5);
  b.put("fence", t.x, t.z + 9, 0.1);
  // o farol: poste alto atrás da torre, o fogo se vê de longe à noite
  b.put("beacon", t.x + 7, t.z - 5, 0.4, { h: 24 });

  // lago: cais e a casa do pescador na margem oeste
  b.for("lago");
  const a = Math.PI * 1.08;
  const lr = lakeRadius(LAKE.x + Math.cos(a), LAKE.z + Math.sin(a));
  const dx = LAKE.x + Math.cos(a) * (lr - 3);
  const dz = LAKE.z + Math.sin(a) * (lr - 3);
  b.put("dock", dx, dz, faceTo(dx, dz, LAKE.x, LAKE.z), {}, LAKE.y + 0.1);
  const hx = LAKE.x + Math.cos(a) * (lr + 14);
  const hz = LAKE.z + Math.sin(a) * (lr + 14);
  b.put("house", hx, hz, faceTo(hx, hz, LAKE.x, LAKE.z));
  b.put("rack", hx + 6, hz - 5, 1);
  b.put("campfire", hx + 4, hz + 7, 0);
  // dois botes: um na margem, de proa pra água, e um emborcado mais adiante
  for (const [da, off, down] of [
    [-0.2, 2.2, false],
    [0.24, 3.6, true],
  ] as const) {
    const ba = a + da;
    const bl = lakeRadius(LAKE.x + Math.cos(ba), LAKE.z + Math.sin(ba));
    const bx = LAKE.x + Math.cos(ba) * (bl + off);
    const bz = LAKE.z + Math.sin(ba) * (bl + off);
    const boat = b.put("boat", bx, bz, down ? ba + Math.PI / 2 : faceTo(bx, bz, LAKE.x, LAKE.z));
    boat.seed = boatSeed(boat.seed, down);
  }

  // mina velha
  const m = place("mina");
  b.for("mina").put("mineEntrance", m.x, m.z - 5, faceTo(m.x, m.z - 5, 55, -150));
  b.put("cart", m.x + 4, m.z + 1, 0.4);
  b.put("crates", m.x - 5, m.z + 2, 0.2);
  b.put("tent", m.x + 8, m.z + 7, faceTo(m.x + 8, m.z + 7, m.x, m.z));
  b.put("campfire", m.x + 1, m.z + 8, 0);
  b.put("brazier", m.x - 3, m.z - 2, 0);
  // escória do lado e trilho saindo da boca, com o vagonete largado
  b.put("slag", m.x - 12, m.z - 7, 0.5);
  const mr = faceTo(m.x, m.z - 5, 55, -150) + MINE_RAIL_TURN;
  b.put("rails", m.x + Math.sin(mr) * 8, m.z - 5 + Math.cos(mr) * 8, mr);

  // pico da cinza: o anel de pilares da arena do dragão
  const k = place("pico");
  b.for("pico");
  for (let i = 0; i < 14; i++) {
    const th = (i / 14) * Math.PI * 2;
    const x = k.x + Math.cos(th) * 39;
    const z = k.z + Math.sin(th) * 39;
    b.put("pillar", x, z, th * 3, { h: 6 + ((i * 7) % 5) * 2.2 });
    if (i % 2 === 0) b.put("brazier", k.x + Math.cos(th) * 35, k.z + Math.sin(th) * 35, 0);
  }

  // túmulo de ossofundo
  const u = place("tumulo");
  const ur = faceTo(u.x, u.z, -175, 85);
  b.for("tumulo").put("barrow", u.x, u.z, ur);
  const fx = Math.sin(ur);
  const fz = Math.cos(ur);
  for (const side of [-1, 1]) {
    const x = u.x + fx * 13 + fz * side * 4;
    const z = u.z + fz * 13 - fx * side * 4;
    b.put("standingStone", x, z, ur, { h: 4 });
  }
  b.put("brazier", u.x + fx * 16, u.z + fz * 16, 0);
  // estátuas gastas ladeando a porta
  for (const side of [-1, 1]) b.put("statue", u.x + fx * 10.5 + fz * side * 3.4, u.z + fz * 10.5 - fx * side * 3.4, ur);

  // acampamento dos caçadores
  const c = place("acampamento");
  b.for("acampamento");
  for (let i = 0; i < 3; i++) {
    const th = (i / 3) * Math.PI * 2 + 0.5;
    const x = c.x + Math.cos(th) * 7;
    const z = c.z + Math.sin(th) * 7;
    b.put("tent", x, z, faceTo(x, z, c.x, c.z));
  }
  b.put("campfire", c.x, c.z, 0);
  b.put("rack", c.x + 9, c.z - 6, 0.6);
  b.put("rack", c.x - 9, c.z - 5, -0.4);
  b.put("crates", c.x + 3, c.z + 9, 0.2);
  // varais de peles e caveiras de lobo, de frente pro fogo
  for (const [a, r] of HIDES_AT) {
    const x = c.x + Math.cos(a) * r;
    const z = c.z + Math.sin(a) * r;
    b.put("hides", x, z, faceTo(x, z, c.x, c.z));
  }

  // pontes onde a estrada cruza o rio
  b.for(null);
  for (const s of bridgeSpots()) {
    const y = riverAt(s.x, s.z).y;
    b.put("bridge", s.x, s.z, Math.atan2(s.dirX, s.dirZ), { h: 1.3, d: 22 }, y);
  }

  // marcos de beira de estrada: placas nos começos e algumas carroças largadas
  for (const r of ROADS) {
    const a = r[r.length - 2];
    const z = r[r.length - 1];
    const tx = a.x + (z.x - a.x) * 0.35 + 3;
    const tz = a.z + (z.z - a.z) * 0.35 + 3;
    if (PLACES.every((q) => Math.hypot(q.x - tx, q.z - tz) > q.r + 6)) b.put("signpost", tx, tz, Math.atan2(z.x - a.x, z.z - a.z));
  }
}

/** Seed do bote: par, emborcado; ímpar, de pé na margem. */
const boatSeed = (seed: number, overturned: boolean): number => seed - (seed % 2) + (overturned ? 0 : 1);

/** Giro extra do trilho da mina em relação à frente da boca, pra não passar por cima do resto. */
const MINE_RAIL_TURN = 0.2;

/** Varais do acampamento: ângulo e raio a partir da fogueira. */
const HIDES_AT: readonly (readonly [number, number])[] = [
  [1.45, 12],
  [3.1, 12.5],
  [5.2, 12],
];

/** Onde a água chega mais perto de (x, z): rumo e distância até o primeiro ponto molhado. */
function nearestWater(x: number, z: number): { a: number; r: number } | null {
  let best: { a: number; r: number } | null = null;
  for (let k = 0; k < 48; k++) {
    const a = (k / 48) * Math.PI * 2;
    for (let r = 1; r <= 24; r += 0.5) {
      if (waterLevel(x + Math.cos(a) * r, z + Math.sin(a) * r) === null) continue;
      if (!best || r < best.r) best = { a, r };
      break;
    }
  }
  return best;
}

/** Os 2 a 6 elementos de um achado, em volta do centro, com o baú em `loot`. */
function findSites(b: Builder, f: Find): void {
  b.forFind(f.id);
  const dx = f.loot.x - f.x;
  const dz = f.loot.z - f.z;
  const len = Math.hypot(dx, dz) || 1;
  // quadro do achado: u aponta pro baú, v pro lado; `phi` gira uma peça com a frente (+z) em u e o x em v
  const ux = dx / len;
  const uz = dz / len;
  const vx = uz;
  const vz = -ux;
  const phi = Math.atan2(ux, uz);
  const rotV = Math.atan2(vx, vz);
  const put = (kind: StructureKind, a: number, c: number, rot: number, size: Partial<{ w: number; d: number; h: number }> = {}): Site =>
    b.put(kind, f.x + ux * a + vx * c, f.z + uz * a + vz * c, rot, size);
  switch (f.kind) {
    case "cova":
      put("grave", 0, 0, phi);
      put("cairn", -1, 2.9, phi + 0.7);
      break;
    case "eremita":
      put("hut", 0, 0, Math.atan2(-vx, -vz));
      put("campfire", 0.4, -4.3, 0);
      put("rack", -0.5, 3.7, phi + Math.PI / 2);
      break;
    case "carroca":
      put("wreck", 0, 0, rotV);
      put("crates", -0.6, 3.95, phi + 0.5);
      break;
    case "mirante":
      put("cairn", 0, 0, phi);
      put("banner", -1.8, 1.4, phi + Math.PI);
      break;
    case "ruina":
      put("ruinWall", 0, 0, phi, { w: 10, h: 3.6 });
      put("ruinWall", -0.5, 6.4, phi + Math.PI / 2, { w: 6, h: 2.6 });
      put("statue", 2.3, -1.8, phi);
      break;
    case "bote": {
      // o cais entra na água pelo rumo da margem mais perto; o bote encalha ao lado
      const w = nearestWater(f.x, f.z);
      if (w) {
        const wx = Math.cos(w.a);
        const wz = Math.sin(w.a);
        const sx = f.x + wx * (w.r - 0.25);
        const sz = f.z + wz * (w.r - 0.25);
        const y = (waterLevel(f.x + wx * w.r, f.z + wz * w.r) ?? 0) + 0.1;
        b.put("dock", sx + wx * 1.4, sz + wz * 1.4, faceTo(0, 0, wx, wz), { w: 3.4, d: 6.5 }, y);
        const down = f.id === 15;
        const bx = sx - wx * 2.6 - wz * 3.4;
        const bz = sz - wz * 2.6 + wx * 3.4;
        const boat = b.put("boat", bx, bz, faceTo(0, 0, wx, wz));
        boat.seed = boatSeed(boat.seed, down);
      }
      break;
    }
    case "esconderijo":
      put("tent", 0, 0, rotV);
      put("crates", 0.2, 3.9, phi + 0.3);
      break;
    case "altar":
      put("runestone", 0, 0, phi);
      put("standingStone", -0.8, 3.4, phi + 0.2, { h: 3.4 });
      put("standingStone", -0.8, -3.4, phi - 0.2, { h: 3.9 });
      break;
  }
  b.put("chest", f.loot.x, f.loot.z, faceTo(f.loot.x, f.loot.z, f.x, f.z));
}

/**
 * Marcos de beira de vale: peças pequenas postas onde a medida de densidade (`src/lib/density.ts`) achou buraco,
 * isto é, chão pisável a mais de 80 m de qualquer coisa. Cada um tem uma inscrição pra ler (E, índice em
 * `WAYMARKS` = `marco.<i>` em `rpg/lore.ts`, prêmio em `rpg/minorRewards.ts`). Cada tipo é um arranjo de peças que já existem.
 */
export type WaymarkKind = "moledro" | "menir" | "ruina" | "estatua" | "varal" | "cova";
/** `beacon`: o marco fica no pé de um farol de mata (`beacons.ts`), no miolo de uma mancha de mata densa. */
export type Waymark = { x: number; z: number; kind: WaymarkKind; beacon?: BeaconKind };
export const WAYMARKS: readonly Waymark[] = [
  { x: -290, z: -190, kind: "menir" },
  { x: -282, z: -122, kind: "varal" },
  { x: -278, z: -242, kind: "ruina" },
  { x: -270, z: 250, kind: "cova" },
  { x: -248, z: 262, kind: "moledro" },
  { x: -220, z: -288, kind: "estatua" },
  { x: -140, z: -298, kind: "moledro" },
  { x: 180, z: 270, kind: "varal" },
  { x: 210, z: 250, kind: "menir" },
  { x: 208, z: 282, kind: "ruina" },
  { x: 250, z: -262, kind: "cova" },
  { x: 242, z: 250, kind: "estatua" },
  // 12 a 17: postos no meio do vale e na serra, onde nada aparecia em aberto (ver `visibleReport`); só os 12 primeiros contam pro frasco
  { x: 52, z: 164, kind: "moledro" },
  { x: -84, z: -150, kind: "menir" },
  { x: 200, z: 64, kind: "cova" },
  { x: -116, z: 6, kind: "estatua" },
  { x: 172, z: 236, kind: "ruina" },
  { x: -276, z: 36, kind: "varal" },
  // 18 a 23: no pé de um farol de mata (ver `beacons.ts`), no miolo das manchas de mata densa; sem frasco, como 12 a 17
  { x: -84, z: -44, kind: "varal", beacon: "fogo" },
  { x: 192, z: -44, kind: "cova", beacon: "arvore" },
  { x: 64, z: 240, kind: "menir", beacon: "totem" },
  { x: 228, z: 124, kind: "varal", beacon: "fogo" },
  { x: 140, z: -264, kind: "cova", beacon: "arvore" },
  { x: -100, z: 224, kind: "menir", beacon: "totem" },
];

function waymarks(b: Builder): void {
  b.for(null);
  for (const m of WAYMARKS) {
    // de frente pro meio do vale: é de lá que o besteiro chega
    const phi = faceTo(m.x, m.z, 0, 0);
    const fx = Math.sin(phi);
    const fz = Math.cos(phi);
    const put = (kind: StructureKind, f: number, r: number, rot: number, size: Partial<{ w: number; d: number; h: number }> = {}): void => {
      b.put(kind, m.x + fx * f + fz * r, m.z + fz * f - fx * r, rot, size).cut = true;
    };
    switch (m.kind) {
      case "moledro":
        put("cairn", 0, 0, phi);
        put("banner", -1.6, 1.3, phi + Math.PI);
        break;
      case "menir":
        put("standingStone", 0, 0, phi, { h: 4.6 });
        put("cairn", 1.4, 2.6, phi + 0.6);
        break;
      case "ruina":
        put("ruinWall", 0, 0, phi + 0.3, { w: 6.5, h: 2.9 });
        put("pillar", 2.8, -3.2, phi);
        break;
      case "estatua":
        put("statue", 0, 0, phi);
        put("cairn", -1.2, 2.8, phi + 0.9);
        break;
      case "varal":
        put("rack", 0, 0, phi);
        put("hides", 0.4, 3.2, phi + 0.4);
        put("crates", -0.8, -3.0, phi - 0.5);
        break;
      case "cova":
        put("grave", 0, 0, phi);
        put("cairn", -1.5, 2.2, phi + 0.5);
        break;
    }
  }
}

/** Os miúdos (`minor.ts`): uma peça pequena em cada ponto, girada por um sorteio fixo do `id`. */
function minorSites(b: Builder): void {
  b.for(null);
  for (const m of minors()) {
    const { piece, ...size } = MINOR_PIECE[m.kind];
    b.put(piece, m.x, m.z, hash2(m.id, 5, 91) * 2 * Math.PI, size).cut = true;
  }
}

let cache: Site[] | null = null;

/** Todas as construções de Brumafria, sempre as mesmas. */
export function allSites(): Site[] {
  if (cache) return cache;
  const b = new Builder(null);
  village(b);
  sites(b);
  for (const f of finds()) findSites(b, f);
  waymarks(b);
  minorSites(b);
  cache = b.out;
  return cache;
}
