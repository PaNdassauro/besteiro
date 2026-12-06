import { describe, expect, it } from "vitest";
import { FIND_CLEAR, finds, type Find, type FindKind } from "./finds";
import { groundAt, slopeField, waterLevel } from "./field";
import { HALF, PLACES, roadDist } from "./layout";
import { allSites, rectsOverlap, type Site } from "./sites";
import { waterAt } from "./terrain";
import type { StructureKind } from "./types";

const list = finds();
const bySite = (f: Find): Site[] => allSites().filter((s) => s.find === f.id);

/** Quantos lugares de PLACES se veem do ponto (olho a 2 m, alvo a 6 m acima do chão dele). */
function visiblePlaces(x: number, z: number): number {
  const eye = groundAt(x, z) + 2;
  let n = 0;
  for (const p of PLACES) {
    if (p.id === "estrada") continue;
    const target = groundAt(p.x, p.z) + 6;
    const d = Math.hypot(p.x - x, p.z - z);
    let clear = true;
    for (let s = 6; s < d - 4 && clear; s += 4) {
      const k = s / d;
      if (groundAt(x + (p.x - x) * k, z + (p.z - z) * k) > eye + (target - eye) * k) clear = false;
    }
    if (clear) n++;
  }
  return n;
}

/** As peças temáticas de cada tipo de achado (o baú vem sempre, à parte). */
const THEME: Record<FindKind, readonly StructureKind[]> = {
  cova: ["grave", "cairn"],
  eremita: ["hut", "campfire", "rack"],
  carroca: ["wreck", "crates"],
  mirante: ["cairn", "banner"],
  ruina: ["ruinWall", "statue"],
  bote: ["boat", "dock"],
  esconderijo: ["tent", "crates"],
  altar: ["runestone", "standingStone"],
};

describe("finds()", () => {
  it("devolve de 18 a 22 achados, sempre os mesmos (em cache e determinístico)", () => {
    expect(list.length).toBeGreaterThanOrEqual(18);
    expect(list.length).toBeLessThanOrEqual(22);
    expect(finds()).toBe(list);
    expect(list.map((f) => f.id)).toEqual(list.map((_, i) => i + 1));
  });

  it("cada achado tem nome próprio, pista em português e baú perto do centro", () => {
    const names = new Set<string>();
    for (const f of list) {
      expect(f.name.length, f.name).toBeGreaterThan(5);
      expect(f.hint.length, f.name).toBeGreaterThan(30);
      expect(f.hint.length, f.name).toBeLessThan(140);
      expect(names.has(f.name), `nome repetido: ${f.name}`).toBe(false);
      names.add(f.name);
      const d = Math.hypot(f.loot.x - f.x, f.loot.z - f.z);
      expect(d, f.name).toBeGreaterThan(2.5);
      expect(d, f.name).toBeLessThan(6);
    }
  });

  it("fica a mais de 45 m de qualquer estrada e a mais de 60 m do centro de qualquer lugar", () => {
    for (const f of list) {
      expect(roadDist(f.x, f.z), `${f.name}: estrada`).toBeGreaterThan(45);
      expect(roadDist(f.loot.x, f.loot.z), `${f.name}: estrada (baú)`).toBeGreaterThan(40);
      for (const p of PLACES) expect(Math.hypot(p.x - f.x, p.z - f.z), `${f.name} x ${p.name}`).toBeGreaterThan(60);
      expect(Math.abs(f.x)).toBeLessThan(HALF - 20);
      expect(Math.abs(f.z)).toBeLessThan(HALF - 20);
    }
  });

  it("fica em chão seco e quase plano (inclinação < 0,5), o baú também", () => {
    for (const f of list) {
      for (const [x, z, what] of [[f.x, f.z, "centro"], [f.loot.x, f.loot.z, "baú"]] as const) {
        expect(waterLevel(x, z), `${f.name}: ${what} n'água`).toBeNull();
        expect(waterAt(x, z), `${f.name}: ${what} n'água (exata)`).toBeNull();
        expect(slopeField(x, z), `${f.name}: ${what} inclinado`).toBeLessThan(0.5);
      }
      // e o baú não está num degrau em relação ao centro
      expect(Math.abs(groundAt(f.loot.x, f.loot.z) - groundAt(f.x, f.z)), f.name).toBeLessThan(1.5);
    }
  });

  it("estão a pelo menos 40 m um do outro", () => {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        expect(Math.hypot(list[i].x - list[j].x, list[i].z - list[j].z), `${list[i].name} x ${list[j].name}`).toBeGreaterThanOrEqual(40);
      }
    }
  });

  it("espalham-se pelo vale: pelo menos 3 em cada quadrante", () => {
    const q = { NO: 0, NE: 0, SO: 0, SE: 0 };
    for (const f of list) q[`${f.z < 0 ? "N" : "S"}${f.x < 0 ? "O" : "E"}` as keyof typeof q]++;
    for (const [name, n] of Object.entries(q)) expect(n, `quadrante ${name}`).toBeGreaterThanOrEqual(3);
  });

  it("pelo menos 4 mirantes, em pontos altos com vista, cada um com marco de pedras (cairn)", () => {
    const miradouros = list.filter((f) => f.kind === "mirante");
    expect(miradouros.length).toBeGreaterThanOrEqual(4);
    for (const f of miradouros) {
      // bem acima do fundo do vale (6 a 12 m) e com vários lugares à vista
      expect(groundAt(f.x, f.z), `${f.name}: altura`).toBeGreaterThan(12);
      expect(visiblePlaces(f.x, f.z), `${f.name}: vista`).toBeGreaterThanOrEqual(4);
      expect(bySite(f).some((s) => s.kind === "cairn"), `${f.name}: cairn`).toBe(true);
    }
  });

  it("usa todos os tipos de achado", () => {
    const kinds = new Set(list.map((f) => f.kind));
    for (const k of Object.keys(THEME)) expect(kinds.has(k as FindKind), k).toBe(true);
  });
});

describe("construções dos achados em allSites()", () => {
  it("cada achado monta de 2 a 6 construções, fora de qualquer lugar, com um baú em `loot`", () => {
    for (const f of list) {
      const ss = bySite(f);
      expect(ss.length, f.name).toBeGreaterThanOrEqual(2);
      expect(ss.length, f.name).toBeLessThanOrEqual(6);
      for (const s of ss) expect(s.place, f.name).toBeNull();
      const chests = ss.filter((s) => s.kind === "chest");
      expect(chests.length, f.name).toBe(1);
      expect(chests[0].x).toBeCloseTo(f.loot.x, 6);
      expect(chests[0].z).toBeCloseTo(f.loot.z, 6);
    }
  });

  it("leva as peças do tema do tipo", () => {
    for (const f of list) {
      const kinds = bySite(f).map((s) => s.kind);
      for (const k of THEME[f.kind]) expect(kinds.includes(k), `${f.name} (${f.kind}) sem ${k}`).toBe(true);
    }
  });

  it("as peças ficam em terra seca (fora o cais), dentro do vale e perto do centro", () => {
    for (const f of list) {
      for (const s of bySite(f)) {
        if (s.kind !== "dock") expect(waterAt(s.x, s.z), `${f.name}: ${s.kind} n'água`).toBeNull();
        expect(Math.abs(s.x)).toBeLessThan(HALF);
        expect(Math.abs(s.z)).toBeLessThan(HALF);
        // as peças cabem na clareira (cais e bote vão até a margem, que pode ficar mais longe)
        if (s.kind !== "dock" && s.kind !== "boat") expect(Math.hypot(s.x - f.x, s.z - f.z), `${f.name}: ${s.kind}`).toBeLessThan(FIND_CLEAR + 2);
      }
    }
  });

  it("os achados de bote têm o cais encostado na água", () => {
    for (const f of list.filter((a) => a.kind === "bote")) {
      const dock = bySite(f).find((s) => s.kind === "dock");
      expect(dock, f.name).toBeDefined();
      if (!dock) continue;
      // a ponta do cais (a +z local, rumo à água) já está molhada
      const tx = dock.x + Math.sin(dock.rot) * (dock.d / 2 - 0.3);
      const tz = dock.z + Math.cos(dock.rot) * (dock.d / 2 - 0.3);
      expect(waterLevel(tx, tz), f.name).not.toBeNull();
    }
  });

  it("nenhuma peça de achado cai em cima de outra construção (planta com folga zero)", () => {
    const all = allSites();
    const rect = (s: Site) => ({ x: s.x, z: s.z, rot: s.rot, hw: s.w / 2, hd: s.d / 2 });
    for (const s of all.filter((a) => a.find !== undefined)) {
      for (const o of all) {
        if (o === s) continue;
        expect(rectsOverlap(rect(s), rect(o)), `${s.kind} do achado ${s.find} x ${o.kind}`).toBe(false);
      }
    }
  });
});
