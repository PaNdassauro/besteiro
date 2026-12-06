import { describe, expect, it } from "vitest";
import { FAR_MERGE, flipNeed, mergeCells, type MergeCell } from "./farMerge";

const BAR = 7;
/** Grade a partir de linhas de texto (a primeira é a de cima): `#` tinta, `.` papel; tudo solto e liso. */
function grid(rows: string[], loose: 0 | 1 | 2 = 1): { cells: MergeCell[]; cols: number; rows: number } {
  const cols = rows[0].length;
  const cells: MergeCell[] = [];
  // linha 0 embaixo
  for (let y = rows.length - 1; y >= 0; y--) for (let x = 0; x < cols; x++) cells.push({ glyph: 0, paper: rows[y][x] !== "#", loose });
  return { cells, cols, rows: rows.length };
}
const show = (cells: readonly MergeCell[], cols: number, rows: number): string[] => {
  const out: string[] = [];
  for (let y = rows - 1; y >= 0; y--) out.push(Array.from({ length: cols }, (_, x) => (cells[y * cols + x].paper ? "." : cells[y * cols + x].glyph === BAR ? "|" : "#")).join(""));
  return out;
};
const run = (rows: string[], loose: 0 | 1 | 2 = 1): string[] => {
  const g = grid(rows, loose);
  return show(mergeCells(g.cells, g.cols, g.rows, BAR), g.cols, g.rows);
};

describe("maioria ao longe", () => {
  it("ilha de 1 e de 2 células some no papel, e buraco de 1 some na tinta", () => {
    expect(run([".....", "..#..", "....."])).toEqual([".....", ".....", "....."]);
    expect(run(["......", "..##..", "......"])).toEqual(["......", "......", "......"]);
    expect(run(["#####", "##.##", "#####"])).toEqual(["#####", "#####", "#####"]);
  });

  it("bloco de 2 x 2 fica", () => {
    expect(run(["......", "..##..", "..##..", "......"])).toEqual(["......", "..##..", "..##..", "......"]);
  });

  it("dente de 1 célula na beira de uma massa fica: tem 5 vizinhas opostas, e com 5 a regra comeria toda quina", () => {
    expect(run(["......", "...#..", "######", "######"])).toEqual(["......", "...#..", "######", "######"]);
    // a quina de um bloco (5 opostas) também fica
    expect(run(["......", ".###..", ".###..", "......"])).toEqual(["......", ".###..", ".###..", "......"]);
  });

  it("célula presa (perto, figura, acento) não troca", () => {
    expect(run([".....", "..#..", "....."], 0)).toEqual([".....", "..#..", "....."]);
  });

  it("quem tem traço guarda o traço ao trocar; a marca de tom some", () => {
    const g = grid([".....", "..#..", "....."]);
    g.cells[1 * 5 + 2] = { glyph: 9, paper: false, loose: 2 };
    expect(mergeCells(g.cells, 5, 3, BAR)[1 * 5 + 2]).toEqual({ glyph: 9, paper: true, loose: 2 });
    g.cells[1 * 5 + 2] = { glyph: 3, paper: false, loose: 1 };
    expect(mergeCells(g.cells, 5, 3, BAR)[1 * 5 + 2]).toEqual({ glyph: 0, paper: true, loose: 1 });
  });

  it(`reta vertical de ${FAR_MERGE.straight} linhas ganha o traço do lado da tinta; mais curta, não`, () => {
    const tall = Array.from({ length: 6 }, () => "###...");
    expect(run(tall)).toEqual(Array.from({ length: 6 }, () => "##|..."));
    // escada: a fronteira muda de coluna a cada 2 linhas
    expect(run(["##....", "##....", "###...", "###...", "####..", "####.."])).toEqual(["##....", "##....", "###...", "###...", "####..", "####.."]);
  });

  it("na beira e no canto da tela a maioria é a mesma fração das vizinhas que existem: canto troca com 3 de 3, beira com 4 de 5", () => {
    expect(flipNeed(8)).toBe(FAR_MERGE.flip);
    expect(flipNeed(5)).toBe(4);
    expect(flipNeed(3)).toBe(3);
    const cell = (paper: boolean): MergeCell => ({ glyph: 0, paper, loose: 1 });
    // ilha de tinta de uma célula no canto de baixo à esquerda, num campo de papel: some (antes ficava pra sempre)
    const corner = Array.from({ length: 4 * 4 }, (_, i) => cell(i !== 0));
    expect(mergeCells(corner, 4, 4, 9)[0].paper).toBe(true);
    // a mesma ilha no meio da beira de baixo: some
    const edge = Array.from({ length: 5 * 4 }, (_, i) => cell(i !== 2));
    expect(mergeCells(edge, 5, 4, 9)[2].paper).toBe(true);
    // bloco de 2 x 2 encostado no canto fica, como no miolo (o canto tem 0 de 3 opostas, as outras 2 de 5 ou 5 de 8)
    const block = Array.from({ length: 4 * 4 }, (_, i) => cell(![0, 1, 4, 5].includes(i)));
    const kept = mergeCells(block, 4, 4, 9);
    for (const i of [0, 1, 4, 5]) expect(kept[i].paper, `célula ${i}`).toBe(false);
    expect(FAR_MERGE.passes % 2).toBe(0);
  });
});
