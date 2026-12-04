import { describe, expect, it } from "vitest";
import { ColliderGrid, type Shape } from "./collide";
import { rand } from "../vec";

describe("ColliderGrid sem alocação", () => {
  const shapes: Shape[] = [];
  const g = new ColliderGrid();
  let seed = 7;
  const r = (): number => {
    const [v, n] = rand(seed);
    seed = n;
    return v;
  };
  for (let i = 0; i < 300; i++) {
    const s: Shape =
      i % 3 === 0
        ? { kind: "box", x: r() * 100, z: r() * 100, hw: 1 + r() * 12, hd: 0.5 + r() * 3, rot: r() * 6 }
        : { kind: "circle", x: r() * 100, z: r() * 100, r: 0.3 + r() * 2 };
    shapes.push(s);
    g.add(s);
  }

  it("near devolve cada forma uma só vez e todas as que tocam o círculo", () => {
    for (let i = 0; i < 200; i++) {
      const x = r() * 100;
      const z = r() * 100;
      const rad = 0.3 + r() * 3;
      const got = g.near(x, z, rad);
      expect(new Set(got).size).toBe(got.length);
      for (const s of shapes) {
        const ext = s.kind === "circle" ? s.r : Math.hypot(s.hw, s.hd);
        // alcance exato (sem folga de célula): precisa estar no resultado
        if (Math.hypot(s.x - x, s.z - z) <= ext + rad - 1e-6) expect(got).toContain(s);
      }
    }
  });

  it("blocked e resolve concordam sobre quem encosta", () => {
    let blockedN = 0;
    for (let i = 0; i < 500; i++) {
      const p = { x: r() * 100, z: r() * 100 };
      const rad = 0.3 + r() * 0.6;
      const was = g.blocked(p.x, p.z, rad);
      const hit = g.resolve(p, rad);
      expect(hit).toBe(was);
      if (was) blockedN++;
    }
    expect(blockedN).toBeGreaterThan(0);
  });

  it("consultas seguidas não vazam estado (mesma resposta duas vezes)", () => {
    const a = g.near(50, 50, 6).length;
    g.blocked(10, 10, 2);
    g.resolve({ x: 20, z: 20 }, 1);
    expect(g.near(50, 50, 6).length).toBe(a);
  });
});
