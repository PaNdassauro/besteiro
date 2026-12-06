import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { SIZE } from "../lib/world/sites";
import type { Structure, StructureKind } from "../lib/world/types";
import { Builder, buildStructure, STRUCTURE_SIZE } from "./structures";

/** Orçamento de triângulos por tipo (do pedido). */
const BUDGET: Record<StructureKind, number> = {
  house: 3000,
  longhouse: 4500,
  forge: 2500,
  mill: 2500,
  palisade: 1200,
  gate: 1800,
  tower: 4000,
  ruinWall: 1500,
  ruinTower: 3000,
  standingStone: 200,
  barrow: 2500,
  mineEntrance: 1800,
  tent: 600,
  campfire: 300,
  rack: 300,
  well: 900,
  cart: 900,
  signpost: 200,
  bridge: 1500,
  dock: 900,
  fence: 250,
  shrine: 900,
  pillar: 600,
  brazier: 300,
  crates: 500,
  grave: 400,
  cairn: 600,
  hut: 1800,
  wreck: 1500,
  gallows: 600,
  runestone: 300,
  boat: 1000,
  slag: 800,
  rails: 900,
  hides: 1000,
  beacon: 1500,
  chest: 300,
  banner: 300,
  statue: 600,
  herb: 200,
  bones: 500,
  den: 300,
};

/** Os tipos de achados e marcos (peças que só existem fora das construções clássicas). */
const NEW_KINDS: readonly StructureKind[] = [
  "grave",
  "cairn",
  "hut",
  "wreck",
  "gallows",
  "runestone",
  "boat",
  "slag",
  "rails",
  "hides",
  "beacon",
  "chest",
  "banner",
  "statue",
  "herb",
  "bones",
  "den",
];

const KINDS = Object.keys(STRUCTURE_SIZE) as StructureKind[];
// peças baixas e leves, que só se enterram um pouco (o resto leva alicerce fundo)
const NO_DEEP_FOUNDATION: readonly StructureKind[] = ["campfire", "signpost", "crates", "cart", "grave", "wreck", "boat", "rails", "chest", "herb", "bones", "den"];

function make(kind: StructureKind, seed = 1): Structure {
  const { w, d, h } = STRUCTURE_SIZE[kind];
  return { kind, x: 0, y: 0, z: 0, rot: 0, w, d, h, seed };
}

function valid(geo: THREE.BufferGeometry): void {
  const pos = geo.getAttribute("position");
  const nor = geo.getAttribute("normal");
  const col = geo.getAttribute("color");
  expect(geo.index).toBeNull();
  expect(geo.getAttribute("uv")).toBeUndefined();
  expect(pos.itemSize).toBe(3);
  expect(col.itemSize).toBe(3);
  expect(nor.count).toBe(pos.count);
  expect(col.count).toBe(pos.count);
  expect(pos.count % 3).toBe(0);
  expect(pos.count).toBeGreaterThan(0);
  for (const a of [pos, nor, col]) {
    for (const v of a.array) if (!Number.isFinite(v)) throw new Error("NaN/Infinity no atributo");
  }
  for (const v of col.array) expect(v).toBeGreaterThanOrEqual(0);
  for (const v of col.array) expect(v).toBeLessThanOrEqual(1);
}

describe("buildStructure", () => {
  it("cobre todos os tipos com tamanho padrão", () => {
    expect(KINDS.length).toBe(25 + NEW_KINDS.length);
    expect(Object.keys(BUDGET).sort()).toEqual([...KINDS].sort());
  });

  for (const kind of KINDS) {
    describe(kind, () => {
      const s = make(kind);
      const { solid, glow } = buildStructure(s);

      it("tem atributos coerentes e sem NaN", () => {
        valid(solid);
        if (glow) valid(glow);
      });

      it("respeita o orçamento de triângulos", () => {
        const tris = solid.getAttribute("position").count / 3;
        expect(tris).toBeLessThanOrEqual(BUDGET[kind]);
        if (glow) expect(glow.getAttribute("position").count / 3).toBeLessThanOrEqual(200);
      });

      it("fica dentro da planta e da altura, com alicerce", () => {
        solid.computeBoundingBox();
        const b = solid.boundingBox as THREE.Box3;
        expect(b.min.x).toBeGreaterThanOrEqual(-s.w / 2 - 0.7);
        expect(b.max.x).toBeLessThanOrEqual(s.w / 2 + 0.7);
        expect(b.min.z).toBeGreaterThanOrEqual(-s.d / 2 - 0.7);
        expect(b.max.z).toBeLessThanOrEqual(s.d / 2 + 0.7);
        expect(b.max.y).toBeLessThanOrEqual(s.h + 1.5);
        expect(b.min.y).toBeLessThanOrEqual(-0.25);
        expect(b.min.y).toBeGreaterThanOrEqual(-3.5);
        if (!["bridge", "dock", ...NO_DEEP_FOUNDATION].includes(kind)) expect(b.min.y).toBeLessThanOrEqual(-2.4);
        if (kind === "bridge" || kind === "dock") expect(b.min.y).toBeLessThanOrEqual(-2.9);
        // altura: o modelo não pode ficar muito abaixo do pedido
        expect(b.max.y).toBeGreaterThanOrEqual(s.h * 0.6);
        if (glow) {
          glow.computeBoundingBox();
          const gb = glow.boundingBox as THREE.Box3;
          expect(gb.max.y).toBeLessThanOrEqual(s.h + 1.5);
          expect(gb.min.x).toBeGreaterThanOrEqual(-s.w / 2 - 0.7);
          expect(gb.max.x).toBeLessThanOrEqual(s.w / 2 + 0.7);
        }
      });

      it("é determinístico pela seed", () => {
        const again = buildStructure(make(kind));
        expect(Array.from(again.solid.getAttribute("position").array)).toEqual(Array.from(solid.getAttribute("position").array));
      });
    });
  }

  it("tipos com fogo têm o modelo que brilha", () => {
    for (const k of ["campfire", "forge", "brazier", "shrine", "mineEntrance"] as const) {
      expect(buildStructure(make(k)).glow).not.toBeNull();
    }
    expect(buildStructure(make("house")).glow).toBeNull();
  });

  it("várias seeds continuam dentro da planta e do orçamento", () => {
    for (const kind of KINDS) {
      const s0 = make(kind);
      for (let seed = 2; seed <= 9; seed++) {
        const { solid } = buildStructure({ ...s0, seed });
        solid.computeBoundingBox();
        const b = solid.boundingBox as THREE.Box3;
        expect(solid.getAttribute("position").count / 3, `${kind}#${seed}`).toBeLessThanOrEqual(BUDGET[kind]);
        expect(b.max.x, `${kind}#${seed}`).toBeLessThanOrEqual(s0.w / 2 + 0.7);
        expect(b.min.x, `${kind}#${seed}`).toBeGreaterThanOrEqual(-s0.w / 2 - 0.7);
        expect(b.max.z, `${kind}#${seed}`).toBeLessThanOrEqual(s0.d / 2 + 0.7);
        expect(b.min.z, `${kind}#${seed}`).toBeGreaterThanOrEqual(-s0.d / 2 - 0.7);
        expect(b.max.y, `${kind}#${seed}`).toBeLessThanOrEqual(s0.h + 1.5);
      }
    }
  });

  it("seeds diferentes mudam os detalhes da casa", () => {
    const a = Array.from(buildStructure(make("house", 1)).solid.getAttribute("position").array);
    const b = Array.from(buildStructure(make("house", 2)).solid.getAttribute("position").array);
    expect(a).not.toEqual(b);
  });

  it("repete elementos em vez de esticar (palisada e cerca mais longas)", () => {
    const base = STRUCTURE_SIZE.palisade;
    const long = buildStructure({ ...make("palisade"), w: base.w * 2 }).solid.getAttribute("position").count;
    const short = buildStructure(make("palisade")).solid.getAttribute("position").count;
    expect(long).toBeGreaterThan(short * 1.6);
    const fence = buildStructure({ ...make("fence"), w: 12 }).solid.getAttribute("position").count;
    expect(fence).toBeGreaterThan(buildStructure(make("fence")).solid.getAttribute("position").count * 1.5);
  });

  it("aceita tamanhos fora do padrão", () => {
    const tall = buildStructure({ ...make("pillar"), h: 14 }).solid;
    tall.computeBoundingBox();
    expect((tall.boundingBox as THREE.Box3).max.y).toBeGreaterThan(12);
    const bridge = buildStructure({ ...make("bridge"), d: 24 }).solid;
    bridge.computeBoundingBox();
    expect((bridge.boundingBox as THREE.Box3).max.z).toBeGreaterThan(11);
  });
});

describe("peças novas (achados e marcos)", () => {
  const bbox = (g: THREE.BufferGeometry): THREE.Box3 => {
    g.computeBoundingBox();
    return g.boundingBox as THREE.Box3;
  };

  it("o tamanho padrão do desenho é o mesmo do mapa (SIZE de sites.ts)", () => {
    for (const k of KINDS) expect(STRUCTURE_SIZE[k], k).toEqual(SIZE[k]);
  });

  for (const kind of NEW_KINDS) {
    it(`${kind}: geometria válida, normais unitárias e tamanho declarado ±20%`, () => {
      const s = make(kind);
      const { solid, glow } = buildStructure(s);
      valid(solid);
      const nor = solid.getAttribute("normal");
      for (let i = 0; i < nor.count; i++) expect(Math.hypot(nor.getX(i), nor.getY(i), nor.getZ(i))).toBeCloseTo(1, 4);
      const b = bbox(solid);
      // altura acima do chão e planta (sem o que está enterrado) dentro de ±20% do declarado
      expect(b.max.y, "altura").toBeGreaterThanOrEqual(s.h * 0.8);
      expect(b.max.y, "altura").toBeLessThanOrEqual(s.h * 1.2);
      expect(b.max.x - b.min.x, "largura").toBeLessThanOrEqual(s.w * 1.2);
      expect(b.max.z - b.min.z, "profundidade").toBeLessThanOrEqual(s.d * 1.2);
      if (glow) {
        valid(glow);
        expect(bbox(glow).max.y).toBeLessThanOrEqual(s.h + 1.5);
      }
    });
  }

  it("só hut, runestone e beacon têm o que brilha", () => {
    for (const kind of NEW_KINDS) {
      const glow = buildStructure(make(kind)).glow;
      if (kind === "hut" || kind === "runestone" || kind === "beacon") expect(glow, kind).not.toBeNull();
      else expect(glow, kind).toBeNull();
    }
  });

  it("o farol cresce com a altura pedida (24 m na torre)", () => {
    const tall = bbox(buildStructure({ ...make("beacon"), h: 24 }).solid);
    expect(tall.max.y).toBeGreaterThan(22);
    expect(tall.max.y).toBeLessThanOrEqual(24 + 1.5);
  });

  it("o bote par vira emborcado (quilha pra cima) e o ímpar fica de pé, sem a mesma silhueta", () => {
    const up = bbox(buildStructure(make("boat", 1)).solid);
    const down = bbox(buildStructure(make("boat", 2)).solid);
    expect(up.max.y).toBeGreaterThan(1.1);
    expect(down.max.y).toBeGreaterThan(0.9);
    const a = Array.from(buildStructure(make("boat", 1)).solid.getAttribute("position").array);
    const b = Array.from(buildStructure(make("boat", 2)).solid.getAttribute("position").array);
    expect(a).not.toEqual(b);
  });

  it("a estátua de seed múltipla de 5 vem quebrada (sem a cabeça no alto)", () => {
    const whole = bbox(buildStructure(make("statue", 1)).solid).max.y;
    const broken = bbox(buildStructure(make("statue", 5)).solid).max.y;
    expect(whole).toBeGreaterThan(3.8);
    expect(broken).toBeLessThan(3.4);
    expect(broken).toBeGreaterThan(STRUCTURE_SIZE.statue.h * 0.6);
  });
});

describe("Builder (enrolamento das faces)", () => {
  /** Toda face da peça aponta pra fora do centro dela. */
  function outward(build: (b: Builder) => void, center: [number, number, number]): void {
    const b = new Builder();
    build(b);
    const geo = b.build();
    const pos = geo.getAttribute("position");
    const nor = geo.getAttribute("normal");
    for (let t = 0; t < pos.count; t += 3) {
      const c = new THREE.Vector3();
      for (let k = 0; k < 3; k++) c.add(new THREE.Vector3().fromBufferAttribute(pos, t + k));
      c.divideScalar(3).sub(new THREE.Vector3(...center));
      const n = new THREE.Vector3().fromBufferAttribute(nor, t);
      expect(n.dot(c)).toBeGreaterThan(0);
    }
  }

  it("caixa, tronco, cilindro e cone", () => {
    outward((b) => b.box(1, 2, 3, 0, 0, 0, 0.5), [0, 1, 0]);
    outward((b) => b.prism(2, 2, 1, 1, 2, 0, 0, 0, 0.5), [0, 1, 0]);
    outward((b) => b.cyl(1, 1, 2, 7, 0, 0, 0, 0.5), [0, 1, 0]);
    outward((b) => b.cyl(1, 0, 2, 7, 0, 0, 0, 0.5), [0, 0.6, 0]);
  });

  it("caixa girada e barra", () => {
    outward((b) => b.box(1, 2, 3, 0, 0, 0, 0.5, { rx: 0.4, ry: 1.1, rz: -0.7 }), [0, 1, 0]);
    outward((b) => b.bar([0, 0, 0], [1, 2, 3], 0.2, 0.5), [0.5, 1, 1.5]);
  });
});

// Rodada 17 (Kenji): a barra de osso sem tampa mostrava o oco a menos de 2 m. A ponta livre voltada pra cima ou pro lado leva tampa; a face de
// baixo das barras deitadas, que nunca se vê, saiu: o saldo de triângulos só desce (a cena do dragão está com 0,2% de folga).
describe("esqueleto (ossada de viajante e alforje caído)", () => {
  /** Triângulos da peça `bones` antes de a barra ganhar tampa na ponta livre (medido na rodada 16, w = 1,6 e seed 1). */
  const BONES_TRIS_BEFORE = 294;
  const tris = (kind: StructureKind, seed: number): THREE.BufferGeometry => buildStructure(make(kind, seed)).solid;

  it("a peça bones gasta menos triângulos que antes, em qualquer semente", () => {
    for (const seed of [1, 2, 3, 7, 11]) expect(tris("bones", seed).getAttribute("position").count / 3, `seed ${seed}`).toBeLessThanOrEqual(BONES_TRIS_BEFORE);
  });

  it("a traseira da espinha tem tampa (dois triângulos num plano só, que fecha o oco)", () => {
    const pos = tris("bones", 1).getAttribute("position");
    // a espinha vai de z = -0,95 a 0,25 (skeleton(m, r, 0, -0,3)); a tampa é o plano z = 0,25
    let caps = 0;
    for (let t = 0; t < pos.count; t += 3) {
      const zs = [0, 1, 2].map((k) => pos.getZ(t + k));
      const ys = [0, 1, 2].map((k) => pos.getY(t + k));
      const xs = [0, 1, 2].map((k) => pos.getX(t + k));
      if (zs.every((z) => Math.abs(z - 0.25) < 0.01) && Math.max(...ys) < 0.2 && Math.abs(Math.max(...xs) - Math.min(...xs)) < 0.1 && Math.abs(Math.min(...xs)) < 0.06) caps++;
    }
    expect(caps, "triângulos da tampa da espinha").toBeGreaterThanOrEqual(2);
  });

  it("nenhuma face de baixo das barras deitadas fica de fora do que se vê: o esqueleto continua com a mesma altura e planta", () => {
    const g = tris("bones", 1);
    g.computeBoundingBox();
    const b = g.boundingBox as THREE.Box3;
    expect(b.max.y).toBeGreaterThanOrEqual(0.2);
    expect(b.max.z - b.min.z).toBeGreaterThanOrEqual(2);
  });
});
