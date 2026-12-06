import { describe, expect, it } from "vitest";
import { reachFromRoad } from "../density";
import { PEDRA_NOTES } from "../rpg/lore";
import { groundAt, waterLevel } from "./field";
import { HALF } from "./layout";
import { MINOR_CYCLE, MINOR_PIECE, MINOR_REACH, minors } from "./minor";
import { allSites } from "./sites";
import { world } from "./world";

const list = minors();

describe("minors(): os dados dos miúdos", () => {
  it("são sempre os mesmos, em ordem, com id igual ao índice", () => {
    expect(minors()).toBe(list);
    expect(list.map((m) => m.id)).toEqual(list.map((_, i) => i));
    expect(list.length).toBeGreaterThanOrEqual(60);
  });

  it("os 77 primeiros não mudam (o save antigo guarda `minorsTaken` por id) e os 51 acrescentados não têm aljava (teto de virotes)", () => {
    expect(list).toHaveLength(128);
    expect(list.slice(0, 77).map((m) => m.kind)).toEqual(Array.from({ length: 77 }, (_, i) => MINOR_CYCLE[i % MINOR_CYCLE.length]));
    expect(list[0]).toMatchObject({ kind: "aljava", x: -60.2, z: -9 });
    expect(list[77]).toMatchObject({ kind: "pedra", x: 92, z: 200 });
    expect(list.slice(77).map((m) => m.kind)).not.toContain("aljava");
  });

  it("repartem os cinco tipos, e cada pedra riscada tem o seu texto", () => {
    const by = (k: string): number => list.filter((m) => m.kind === k).length;
    for (const k of new Set(MINOR_CYCLE)) expect(by(k), k).toBeGreaterThan(5);
    expect(by("pedra")).toBeLessThanOrEqual(PEDRA_NOTES.length);
  });

  it("ficam dentro do vale, em chão seco, plano e alcançável a pé", () => {
    const reach = reachFromRoad();
    for (const m of list) {
      const at = `${m.kind}#${m.id} ${m.x},${m.z}`;
      expect(Math.abs(m.x), at).toBeLessThan(HALF);
      expect(Math.abs(m.z), at).toBeLessThan(HALF);
      // a própria peça barra o centro: o que importa é ter chão alcançável ao alcance da tecla de interagir
      let near = false;
      for (let dx = -2; dx <= 2 && !near; dx += 1) for (let dz = -2; dz <= 2 && !near; dz += 1) near = Math.hypot(dx, dz) <= MINOR_REACH - 0.2 && reach(m.x + dx, m.z + dz);
      expect(near, `${at}: alcançável`).toBe(true);
      const g = groundAt(m.x, m.z);
      for (const [dx, dz] of [[0, 0], [1.6, 0], [-1.6, 0], [0, 1.6], [0, -1.6]] as const) {
        expect(waterLevel(m.x + dx, m.z + dz), `${at}: seco`).toBeNull();
        expect(Math.abs(groundAt(m.x + dx, m.z + dz) - g), `${at}: plano`).toBeLessThanOrEqual(1.1);
      }
    }
  });

  it("não nascem dentro de colisor nem de outra peça, nem colados uns nos outros", () => {
    const w = world();
    const mine = new Set(allSites().filter((s) => list.some((m) => m.x === s.x && m.z === s.z)));
    expect(mine.size).toBe(list.length);
    for (const m of list) {
      const at = `${m.kind}#${m.id}`;
      // o colisor da própria peça não conta: o raio de 0,5 m cabe dentro da menor (a ervinha não tem)
      for (const s of w.sites) {
        if (mine.has(s)) continue;
        expect(Math.hypot(s.x - m.x, s.z - m.z), `${at} perto de ${s.kind}`).toBeGreaterThan(Math.hypot(s.w, s.d) / 2 + 1);
      }
      for (const o of list) if (o.id > m.id) expect(Math.hypot(o.x - m.x, o.z - m.z), `${at} e #${o.id}`).toBeGreaterThanOrEqual(8);
    }
  });

  it("cada miúdo vira uma peça no mundo, do tamanho do seu tipo", () => {
    for (const m of list) {
      const { piece, w, d, h } = MINOR_PIECE[m.kind];
      const s = allSites().find((q) => q.x === m.x && q.z === m.z);
      expect(s, `${m.kind}#${m.id}`).toBeDefined();
      expect(s).toMatchObject({ kind: piece, w, d, h, place: null });
    }
  });
});
