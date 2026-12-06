import { describe, expect, it } from "vitest";
import { FAR_MERGE, mergeCells, type MergeCell } from "./farMerge";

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
});
