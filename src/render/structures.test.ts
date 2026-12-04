import * as THREE from "three";
import { describe, expect, it } from "vitest";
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
};

const KINDS = Object.keys(STRUCTURE_SIZE) as StructureKind[];
const NO_DEEP_FOUNDATION: readonly StructureKind[] = ["campfire", "signpost", "crates", "cart"];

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
    expect(KINDS.length).toBe(25);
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
