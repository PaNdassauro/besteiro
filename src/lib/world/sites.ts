import { place, PLACES, ROADS, bridgeSpots, LAKE, type PlaceId } from "./layout";
import { hash2 } from "./noise";
import { groundAt } from "./field";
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
};

/** Construção com o lugar a que pertence (pra NPC, missão e descoberta). */
export type Site = Structure & { place: PlaceId | null };

/** Giro que faz a frente (+z local) olhar de (x, z) para (tx, tz). */
export const faceTo = (x: number, z: number, tx: number, tz: number): number => Math.atan2(tx - x, tz - z);

class Builder {
  readonly out: Site[] = [];
  private n = 0;
  constructor(private at: PlaceId | null) {}

  for(at: PlaceId | null): this {
    this.at = at;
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
  // casas em volta da praça, de frente pro centro, fora do caminho das estradas
  const houses: { th: number; r: number; kind: StructureKind }[] = [];
  for (let i = 0; i < 11; i++) {
    const th = (i / 11) * Math.PI * 2 + 0.2;
    if (roads.some((a) => angDiff(a, th) < 0.32)) continue;
    houses.push({ th, r: 25 + (i % 2) * 3, kind: "house" });
  }
  // a maior casa do lado norte vira a taverna; a do lado do portão leste, a ferraria
  let north = 0;
  houses.forEach((h, i) => {
    if (Math.sin(h.th) < Math.sin(houses[north].th)) north = i;
  });
  houses[north].kind = "longhouse";
  houses[north].r = 22;
  let east = north === 0 ? 1 : 0;
  houses.forEach((h, i) => {
    if (i !== north && Math.cos(h.th) > Math.cos(houses[east].th)) east = i;
  });
  houses[east].kind = "forge";
  for (const h of houses) {
    const x = v.x + Math.cos(h.th) * h.r;
    const z = v.z + Math.sin(h.th) * h.r;
    const s = b.put(h.kind, x, z, faceTo(x, z, v.x, v.z));
    // cada casa com alguma coisa na porta: caixotes, carroça ou cerca de horta
    const k = Math.floor(hash2(Math.round(x), Math.round(z), 3) * 3);
    const side = Math.atan2(z - v.z, x - v.x) + Math.PI / 2;
    const ox = x + Math.cos(side) * (s.w / 2 + 2.2);
    const oz = z + Math.sin(side) * (s.w / 2 + 2.2);
    if (h.kind === "house") {
      if (k === 0) b.put("crates", ox, oz, s.rot + 0.4);
      else if (k === 1) b.put("cart", ox, oz, s.rot + 1.2);
      else b.put("fence", ox, oz, s.rot + Math.PI / 2, { w: 6 });
    }
  }
  b.put("well", v.x + 3, v.z - 2, 0.3);
  b.put("shrine", v.x - 7, v.z + 6, faceTo(v.x - 7, v.z + 6, v.x, v.z));
  b.put("crates", v.x + 9, v.z + 5, 0.7);
  b.put("cart", v.x - 10, v.z - 8, 2.1);
  b.put("signpost", v.x + 6, v.z + 10, 0.5);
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
}

function sites(b: Builder): void {
  // encruzilhada
  const e = place("encruzilhada");
  b.for("encruzilhada").put("signpost", e.x + 4, e.z + 3, 0.4);
  b.put("shrine", e.x - 6, e.z + 5, faceTo(e.x - 6, e.z + 5, e.x, e.z));

  // pedras de pé: anel de monólitos e um altar no meio
  const p = place("pedras");
  b.for("pedras");
  for (let i = 0; i < 9; i++) {
    const th = (i / 9) * Math.PI * 2;
    const x = p.x + Math.cos(th) * 9;
    const z = p.z + Math.sin(th) * 9;
    b.put("standingStone", x, z, faceTo(x, z, p.x, p.z), { h: 3.6 + 1.8 * hash2(i, 1, 4) });
  }
  b.put("shrine", p.x, p.z, 0.8);

  fort(b);

  // torre do vigia
  const t = place("torre");
  b.for("torre").put("tower", t.x, t.z, faceTo(t.x, t.z, 165, 72));
  b.put("brazier", t.x - 5, t.z + 4, 0);
  b.put("crates", t.x + 5, t.z + 3, 0.5);
  b.put("fence", t.x, t.z + 9, 0.1);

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

  // mina velha
  const m = place("mina");
  b.for("mina").put("mineEntrance", m.x, m.z - 5, faceTo(m.x, m.z - 5, 55, -150));
  b.put("cart", m.x + 4, m.z + 1, 0.4);
  b.put("crates", m.x - 5, m.z + 2, 0.2);
  b.put("tent", m.x + 8, m.z + 7, faceTo(m.x + 8, m.z + 7, m.x, m.z));
  b.put("campfire", m.x + 1, m.z + 8, 0);
  b.put("brazier", m.x - 3, m.z - 2, 0);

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

let cache: Site[] | null = null;

/** Todas as construções de Brumafria, sempre as mesmas. */
export function allSites(): Site[] {
  if (cache) return cache;
  const b = new Builder(null);
  village(b);
  sites(b);
  cache = b.out;
  return cache;
}
