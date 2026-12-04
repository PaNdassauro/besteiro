import { describe, expect, it } from "vitest";
import { HALF, LAKE, PLACES, ROADS, place, type PlaceId } from "../world/layout";
import { mapLegend, renderMap, terrainLayer } from "./map";

const COLS = 96;
const ROWS = 44;
const P = Math.PI;

/** Célula esperada de um ponto do mundo (esquerda→direita = oeste→leste, cima→baixo = norte→sul). */
const cell = (x: number, z: number): [number, number] => [
  Math.min(COLS - 1, Math.max(0, Math.floor(((x + HALF) / (2 * HALF)) * COLS))),
  Math.min(ROWS - 1, Math.max(0, Math.floor(((z + HALF) / (2 * HALF)) * ROWS))),
];
const at = (rows: readonly string[], x: number, z: number): string => {
  const [c, r] = cell(x, z);
  return rows[r][c];
};
const run = (player: { x: number; z: number; yaw: number }, discovered: readonly PlaceId[] = []): string[] =>
  renderMap({ cols: COLS, rows: ROWS, discovered, player });

describe("terrainLayer", () => {
  const layer = terrainLayer(COLS, ROWS);

  it("é guardada por tamanho e determinística", () => {
    expect(terrainLayer(COLS, ROWS)).toBe(layer);
    expect(terrainLayer(40, 20)).not.toBe(layer);
    expect(terrainLayer(40, 20)).toBe(terrainLayer(40, 20));
  });

  it("água no centro do lago e neve ou rocha no cume", () => {
    expect(at(layer, LAKE.x, LAKE.z)).toBe("~");
    const peak = place("pico");
    let found = false;
    for (let dx = -20; dx <= 20 && !found; dx += 5) {
      for (let dz = -20; dz <= 20; dz += 5) {
        if ("^A".includes(at(layer, peak.x + dx, peak.z + dz))) found = true;
      }
    }
    expect(found).toBe(true);
  });

  it("estrada: o meio do primeiro trecho é um dos glifos de estrada", () => {
    const [a, b] = [ROADS[0][1], ROADS[0][2]];
    expect("=|/\\").toContain(at(layer, (a.x + b.x) / 2, (a.z + b.z) / 2));
    // trecho vertical e trecho horizontal
    expect(at(layer, 25, -60)).toBe("|");
    expect(at(layer, 150, 72)).toBe("=");
  });

  it("estradas não deixam buracos entre os vértices (a célula ou uma vizinha é estrada)", () => {
    for (const road of ROADS) {
      for (let i = 0; i < road.length - 1; i++) {
        for (let t = 0; t <= 1; t += 0.02) {
          const x = road[i].x + (road[i + 1].x - road[i].x) * t;
          const z = road[i].z + (road[i + 1].z - road[i].z) * t;
          const [c, r] = cell(x, z);
          let near = false;
          for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) near ||= "=|/\\".includes(layer[r + dr]?.[c + dc] ?? " ");
          }
          expect(near).toBe(true);
        }
      }
    }
  });
});

describe("renderMap", () => {
  it("toda linha tem exatamente `cols` caracteres, só ASCII imprimível", () => {
    const rows = run({ x: 0, z: 0, yaw: 0 }, PLACES.map((p) => p.id));
    expect(rows).toHaveLength(ROWS);
    expect(rows.every((r) => r.length === COLS && /^[\x20-\x7e]*$/.test(r))).toBe(true);
  });

  it("a seta do jogador aparece uma vez, na célula certa, pelos 4 quadrantes de yaw", () => {
    const cases: [number, string][] = [
      [0, "^"],
      [0.3, "^"],
      [P / 2, "<"],
      [P, "v"],
      [-P, "v"],
      [-P / 2, ">"],
      [-2, ">"],
      [2 * P + P / 2, "<"],
    ];
    for (const [yaw, glyph] of cases) {
      const rows = run({ x: -100, z: -100, yaw });
      expect(at(rows, -100, -100)).toBe(glyph);
    }
    // uma só seta onde o terreno não tem '^': perto do Vau, sem lugares nem neve por perto
    const rows = run({ x: 10, z: 100, yaw: P / 2 });
    expect(at(rows, 10, 100)).toBe("<");
    expect(rows.join("").split("<")).toHaveLength(2);
  });

  it("os cantos ficam presos dentro do mapa", () => {
    const corners: [number, number][] = [
      [-HALF, -HALF],
      [HALF, -HALF],
      [-HALF, HALF],
      [HALF, HALF],
      [-9999, 9999],
    ];
    for (const [x, z] of corners) {
      const rows = run({ x, z, yaw: P / 2 });
      expect(rows).toHaveLength(ROWS);
      expect(rows.every((r) => r.length === COLS)).toBe(true);
      expect(at(rows, x, z)).toBe("<");
    }
    expect(run({ x: -HALF, z: -HALF, yaw: 0 })[0][0]).toBe("^");
    expect(run({ x: HALF, z: HALF, yaw: 0 })[ROWS - 1][COLS - 1]).toBe("^");
  });

  it("lugar descoberto vira a letra; o que não foi, `?`; a estrada do sul sempre aparece", () => {
    const vau = place("vau");
    expect(at(run({ x: 0, z: 0, yaw: 0 }, ["vau"]), vau.x, vau.z)).toBe("V");
    expect(at(run({ x: 0, z: 0, yaw: 0 }), vau.x, vau.z)).toBe("?");
    const south = place("estrada");
    expect(at(run({ x: 0, z: 0, yaw: 0 }), south.x, south.z)).toBe("S");
    const all = run({ x: 0, z: 0, yaw: 0 }, PLACES.map((p) => p.id));
    expect(at(all, place("pico").x, place("pico").z)).toBe("C");
    expect(at(all, place("tumulo").x, place("tumulo").z)).toBe("O");
  });

  it("marcadores vencem o terreno e o jogador vence os marcadores", () => {
    const rows = renderMap({
      cols: COLS,
      rows: ROWS,
      discovered: [],
      player: { x: 100, z: 100, yaw: 0 },
      markers: [
        { x: -100, z: 120, glyph: "*" },
        { x: 100, z: 100, glyph: "!" },
        { x: 9999, z: 0, glyph: "#" },
      ],
    });
    expect(at(rows, -100, 120)).toBe("*");
    expect(at(rows, 100, 100)).toBe("^");
    expect(rows.join("")).not.toContain("#");
  });
});

describe("mapLegend", () => {
  it("uma linha por lugar com `discover > 0`, mais a largada", () => {
    const withDiscover = PLACES.filter((p) => p.discover > 0).length;
    const legend = mapLegend([]);
    expect(legend).toHaveLength(withDiscover + 1);
    expect(legend.filter((l) => l === "?  ???")).toHaveLength(withDiscover);
    expect(legend.some((l) => l.startsWith("S  "))).toBe(true);
  });

  it("revela o nome do que foi descoberto", () => {
    const legend = mapLegend(["vau"]);
    expect(legend).toContain("V  Vau do Corvo");
    expect(legend.filter((l) => l === "?  ???")).toHaveLength(PLACES.filter((p) => p.discover > 0).length - 1);
  });
});
