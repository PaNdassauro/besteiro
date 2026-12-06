import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { PROP_KINDS, type PropKind } from "../lib/world/types";
import { RULES } from "../lib/world/scatter";
import { PROP_BLOCK } from "../lib/world/world";
import { T } from "../lib/tuning";
import { buildProp, buildPropFar, PROP_FAR_BUDGET, PROP_FAR_KINDS, PROP_VARIANTS } from "./props";

/** Orçamento de triângulos por tipo. */
const BUDGET: Record<PropKind, number> = {
  pine: 260,
  pineTall: 260,
  birch: 220,
  deadTree: 200,
  rock: 80,
  boulder: 120,
  bush: 100,
  fern: 80,
  log: 90,
  stump: 70,
  grass: 30,
  flowers: 40,
  reeds: 60,
};

/** Tamanho esperado: altura (topo) e/ou maior largura horizontal, em metros. */
const SIZE: Record<PropKind, { h?: number; w?: number }> = {
  pine: { h: 9 },
  pineTall: { h: 14 },
  birch: { h: 8 },
  deadTree: { h: 6 },
  rock: { w: 1 },
  boulder: { w: 3, h: 2 },
  bush: { w: 1.2, h: 1 },
  fern: { w: 0.7 },
  log: { w: 4 },
  stump: { w: 0.6, h: 0.5 },
  grass: { h: 0.4 },
  flowers: { h: 0.3 },
  reeds: { h: 1.2 },
};

const cases = PROP_KINDS.flatMap((kind) =>
  Array.from({ length: PROP_VARIANTS[kind] }, (_, v) => [kind, v] as const),
);

describe("buildProp", () => {
  it("cobre todos os tipos com pelo menos uma variante", () => {
    for (const k of PROP_KINDS) expect(PROP_VARIANTS[k]).toBeGreaterThanOrEqual(1);
  });

  it.each(cases)("%s #%i: atributos, orçamento e tamanho", (kind, variant) => {
    const g = buildProp(kind, variant);
    const pos = g.getAttribute("position");
    const nor = g.getAttribute("normal");
    const col = g.getAttribute("color");
    expect(pos.itemSize).toBe(3);
    expect(nor.count).toBe(pos.count);
    expect(col.count).toBe(pos.count);
    expect(g.index).toBeNull();
    expect(pos.count % 3).toBe(0);
    for (const a of [pos, nor, col]) {
      for (const x of a.array) expect(Number.isFinite(x)).toBe(true);
    }
    for (const x of col.array) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(1);
    }

    expect(pos.count / 3).toBeLessThanOrEqual(BUDGET[kind]);

    g.computeBoundingBox();
    const box = g.boundingBox as THREE.Box3;
    expect(box.min.y).toBeGreaterThanOrEqual(-1);
    const size = box.getSize(new THREE.Vector3());
    const want = SIZE[kind];
    if (want.h !== undefined) {
      expect(box.max.y).toBeGreaterThan(want.h * 0.5);
      expect(box.max.y).toBeLessThan(want.h * 1.5);
    }
    if (want.w !== undefined) {
      const w = Math.max(size.x, size.z);
      expect(w).toBeGreaterThan(want.w * 0.5);
      expect(w).toBeLessThan(want.w * 1.5);
    }
    // centrado em x/z (folga: copas tortas e galhos deslocam)
    expect(Math.abs((box.min.x + box.max.x) / 2)).toBeLessThan(Math.max(1.5, size.x * 0.4));
    expect(Math.abs((box.min.z + box.max.z) / 2)).toBeLessThan(Math.max(1.5, size.z * 0.4));
  });

  it.each(cases)("%s #%i: determinístico", (kind, variant) => {
    const a = buildProp(kind, variant).getAttribute("position").array;
    const b = buildProp(kind, variant).getAttribute("position").array;
    expect(Array.from(b)).toEqual(Array.from(a));
  });

  it("normais unitárias e faces apontando pra fora do sólido (pedras)", () => {
    const g = buildProp("boulder", 0);
    const nor = g.getAttribute("normal");
    const pos = g.getAttribute("position");
    for (let i = 0; i < nor.count; i++) {
      expect(Math.hypot(nor.getX(i), nor.getY(i), nor.getZ(i))).toBeCloseTo(1, 4);
    }
    // o topo (y mais alto) tem que ter normal pra cima
    let top = 0;
    for (let i = 1; i < pos.count; i++) if (pos.getY(i) > pos.getY(top)) top = i;
    expect(nor.getY(top)).toBeGreaterThan(0);
  });

  it("variantes diferentes dão malhas diferentes", () => {
    const a = buildProp("pine", 0).getAttribute("position").array;
    const b = buildProp("pine", 1).getAttribute("position").array;
    expect(Array.from(a)).not.toEqual(Array.from(b));
  });
});

describe("buildPropFar", () => {
  const farCases = cases.filter(([kind]) => PROP_FAR_KINDS.has(kind));
  const boxOf = (g: THREE.BufferGeometry): THREE.Box3 =>
    new THREE.Box3().setFromBufferAttribute(g.getAttribute("position") as THREE.BufferAttribute);
  const meanColor = (g: THREE.BufferGeometry): number => {
    const a = g.getAttribute("color").array;
    let sum = 0;
    for (const x of a) sum += x;
    return sum / a.length;
  };

  it("cobre só os tipos de alcance longo e recusa os outros", () => {
    expect([...PROP_FAR_KINDS].sort()).toEqual(["birch", "boulder", "deadTree", "pine", "pineTall"]);
    expect(() => buildPropFar("grass", 0)).toThrow(RangeError);
  });

  it.each(farCases)("%s #%i: orçamento de triângulos, atributos e caixa do modelo cheio", (kind, variant) => {
    const full = buildProp(kind, variant);
    const far = buildPropFar(kind, variant);
    const tris = far.getAttribute("position").count / 3;
    expect(tris).toBeGreaterThan(0);
    expect(tris).toBeLessThanOrEqual(kind === "boulder" ? PROP_FAR_BUDGET.boulder : PROP_FAR_BUDGET.tree);
    expect(Object.keys(far.attributes).sort()).toEqual(Object.keys(full.attributes).sort());
    expect(far.index).toBeNull();
    for (const name of Object.keys(far.attributes)) {
      const a = far.getAttribute(name);
      expect(a.count).toBe(far.getAttribute("position").count);
      expect(a.itemSize).toBe(full.getAttribute(name).itemSize);
      for (const x of a.array) expect(Number.isFinite(x)).toBe(true);
    }
    const nor = far.getAttribute("normal");
    for (let i = 0; i < nor.count; i++) expect(Math.hypot(nor.getX(i), nor.getY(i), nor.getZ(i))).toBeCloseTo(1, 4);

    const bf = boxOf(full);
    const bn = boxOf(far);
    const sf = bf.getSize(new THREE.Vector3());
    const sn = bn.getSize(new THREE.Vector3());
    // altura (topo e pé) dentro de 15% da altura do modelo cheio
    const h = bf.max.y - bf.min.y;
    expect(Math.abs(bn.max.y - bf.max.y)).toBeLessThanOrEqual(h * 0.15);
    expect(Math.abs(bn.min.y - bf.min.y)).toBeLessThanOrEqual(h * 0.15);
    // largura (a maior entre x e z) dentro de 25%
    const wf = Math.max(sf.x, sf.z);
    const wn = Math.max(sn.x, sn.z);
    expect(Math.abs(wn - wf)).toBeLessThanOrEqual(wf * 0.25);
    // cor média parecida: o mesmo material não pode mudar o tom da árvore
    expect(Math.abs(meanColor(far) - meanColor(full))).toBeLessThan(0.15);
    for (const x of far.getAttribute("color").array) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(1);
    }
  });

  it.each(farCases)("%s #%i: determinístico", (kind, variant) => {
    const a = buildPropFar(kind, variant).getAttribute("position").array;
    const b = buildPropFar(kind, variant).getAttribute("position").array;
    expect(Array.from(b)).toEqual(Array.from(a));
  });

  it("variantes dão volta como no modelo cheio", () => {
    const a = buildPropFar("pine", 1).getAttribute("position").array;
    const b = buildPropFar("pine", 1 + PROP_VARIANTS.pine).getAttribute("position").array;
    expect(Array.from(b)).toEqual(Array.from(a));
  });

  it("pedregulho distante: faces apontam pra fora e o topo tem musgo (escuro)", () => {
    const g = buildPropFar("boulder", 0);
    const pos = g.getAttribute("position");
    const nor = g.getAttribute("normal");
    const col = g.getAttribute("color");
    const box = boxOf(g);
    const mid = box.getCenter(new THREE.Vector3());
    for (let i = 0; i < pos.count; i += 3) {
      const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3 - mid.x;
      const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3 - mid.y;
      const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3 - mid.z;
      expect(nor.getX(i) * cx + nor.getY(i) * cy + nor.getZ(i) * cz).toBeGreaterThan(0);
    }
    let top = 0;
    for (let i = 1; i < pos.count; i++) if (pos.getY(i) > pos.getY(top)) top = i;
    expect(nor.getY(top)).toBeGreaterThan(0);
    expect(col.getX(top)).toBeLessThan(0.5);
  });
});

describe("copa acima do olho", () => {
  // Dá pra andar por baixo de árvore (o tronco só bloqueia um palmo). Se a saia de baixo cai na altura do
  // olho, quem encosta fica debaixo de um guarda-chuva fechado e a tela inteira vira folhagem.
  const WALK_UNDER: readonly PropKind[] = ["pine", "pineTall", "birch"];
  const BODY = 0.35; // raio de quem anda
  const LOW = T.eyeH - 0.35;
  const HIGH = T.eyeH + 0.35;

  /** Menor distância, em altura, de um ponto da malha (fora do tronco) à faixa do olho; 0 = dentro. */
  function inBand(g: THREE.BufferGeometry, block: number, s: number): number {
    const pos = g.getAttribute("position");
    const idx = g.getIndex();
    const n = idx ? idx.count : pos.count;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const p = new THREE.Vector3();
    let hits = 0;
    for (let t = 0; t < n; t += 3) {
      a.fromBufferAttribute(pos, idx ? idx.getX(t) : t);
      b.fromBufferAttribute(pos, idx ? idx.getX(t + 1) : t + 1);
      c.fromBufferAttribute(pos, idx ? idx.getX(t + 2) : t + 2);
      for (let i = 0; i <= 8; i++) {
        for (let j = 0; j <= 8 - i; j++) {
          p.set(0, 0, 0).addScaledVector(a, i / 8).addScaledVector(b, j / 8).addScaledVector(c, 1 - (i + j) / 8).multiplyScalar(s);
          if (Math.hypot(p.x, p.z) > block * s + BODY && p.y >= LOW && p.y <= HIGH) hits++;
        }
      }
    }
    return hits;
  }

  for (const kind of WALK_UNDER) {
    const rule = RULES.find((r) => r.kind === kind);
    it(`${kind}: nenhuma folhagem entre ${LOW.toFixed(2)} e ${HIGH.toFixed(2)} m, do menor ao maior`, () => {
      expect(rule).toBeDefined();
      if (!rule) return;
      const [lo, hi] = rule.scale;
      for (let v = 0; v < PROP_VARIANTS[kind]; v++) {
        const g = buildProp(kind, v);
        for (const s of [lo, (lo + hi) / 2, hi]) expect(inBand(g, PROP_BLOCK[kind], s), `${kind}#${v} em escala ${s}`).toBe(0);
      }
    });
  }

  it("o que se atravessa (moita, samambaia, capim, flor) não passa da altura do olho", () => {
    for (const kind of ["bush", "fern", "grass", "flowers"] as const) {
      const rule = RULES.find((r) => r.kind === kind);
      expect(rule).toBeDefined();
      if (!rule) continue;
      for (let v = 0; v < PROP_VARIANTS[kind]; v++) {
        const g = buildProp(kind, v);
        g.computeBoundingBox();
        expect((g.boundingBox?.max.y ?? 0) * rule.scale[1], `${kind}#${v}`).toBeLessThan(T.eyeH - 0.3);
      }
    }
  });
});
