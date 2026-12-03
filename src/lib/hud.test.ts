import { describe, expect, it } from "vitest";
import { gridFor } from "../render/ascii";
import { bar } from "./hud";

describe("bar", () => {
  it("desenha a fração com largura fixa", () => {
    expect(bar(0.5, 10)).toBe("[#####.....]");
    expect(bar(1, 4)).toBe("[####]");
    expect(bar(0, 4)).toBe("[....]");
  });

  it("corta fora de 0..1 e aguenta NaN", () => {
    expect(bar(-2, 4)).toBe("[....]");
    expect(bar(7, 4)).toBe("[####]");
    expect(bar(Number.NaN, 4)).toBe("[....]");
  });

  it("só fica vazia com zero: um fio de vida ainda aparece", () => {
    expect(bar(0.001, 20)).toBe(`[#${".".repeat(19)}]`);
  });
});

describe("gridFor", () => {
  it("célula 3:5 — full hd com glifo de 16px", () => {
    expect(gridFor(1920, 1080, 16)).toEqual({ cols: 200, rows: 67 });
  });

  it("glifo maior, menos células; nunca degenera", () => {
    const small = gridFor(1280, 720, 12);
    const big = gridFor(1280, 720, 24);
    expect(big.cols).toBeLessThan(small.cols);
    expect(big.rows).toBeLessThan(small.rows);
    expect(gridFor(1, 1, 32)).toEqual({ cols: 8, rows: 4 });
  });
});
