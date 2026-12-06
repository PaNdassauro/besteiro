import { describe, expect, it } from "vitest";
import { barrowDoor, CRYPT_ENV, CRYPT_MAP, CRYPT_Y, crypt, TILE } from "./crypt";
import { place } from "./layout";
import { world } from "./world";

const count = (ch: string): number => CRYPT_MAP.join("").split(ch).length - 1;
const isFloor = (cx: number, cz: number): boolean => crypt().tile(cx, cz) === "floor";

function find(ch: string): { cx: number; cz: number } {
  for (let cz = 0; cz < CRYPT_MAP.length; cz++) {
    const cx = CRYPT_MAP[cz].indexOf(ch);
    if (cx >= 0) return { cx, cz };
  }
  throw new Error(`sem ${ch}`);
}

/** Anda em passos de 0,5 m com o corpo de raio 0,4 e devolve tudo que alcança. */
function walk(from: { x: number; z: number }): Set<string> {
  const c = crypt();
  const step = 0.5;
  const key = (i: number, j: number): string => `${i},${j}`;
  const seen = new Set<string>([key(0, 0)]);
  const reach = new Set<string>();
  const queue: [number, number][] = [[0, 0]];
  while (queue.length) {
    const [i, j] = queue.pop() as [number, number];
    const x = from.x + i * step;
    const z = from.z + j * step;
    reach.add(`${x},${z}`);
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const k = key(i + di, j + dj);
      if (seen.has(k)) continue;
      const nx = x + di * step;
      const nz = z + dj * step;
      if (c.colliders.blocked(nx, nz, 0.4)) continue;
      seen.add(k);
      queue.push([i + di, j + dj]);
    }
  }
  return reach;
}

describe("cripta: mapa", () => {
  it("é retangular e tem as peças certas", () => {
    for (const row of CRYPT_MAP) expect(row.length).toBe(CRYPT_MAP[0].length);
    expect(crypt().cols).toBe(CRYPT_MAP[0].length);
    expect(crypt().rows).toBe(CRYPT_MAP.length);
    expect(count("S")).toBe(1);
    expect(count("A")).toBe(1);
    expect(count("M")).toBe(1);
    expect(count("m")).toBeGreaterThanOrEqual(9);
    expect(count("m")).toBeLessThanOrEqual(12);
    expect(count("X")).toBeGreaterThanOrEqual(4);
    expect(count("X")).toBeLessThanOrEqual(6);
    const c = crypt();
    expect(c.chests.length).toBe(count("X"));
    expect(c.enemies.filter((e) => e.kind === "morto").length).toBe(count("m"));
    expect(c.enemies.filter((e) => e.kind === "guardiao").length).toBe(1);
  });

  it("fora da grade é parede e tudo cabe em |x|, |z| <= 70", () => {
    const c = crypt();
    expect(c.tile(-1, 0)).toBe("wall");
    expect(c.tile(0, c.rows)).toBe("wall");
    expect(c.tile(999, -999)).toBe("wall");
    for (const [cx, cz] of [[0, 0], [c.cols - 1, c.rows - 1]] as const) {
      const p = c.centre(cx, cz);
      expect(Math.abs(p.x)).toBeLessThanOrEqual(70);
      expect(Math.abs(p.z)).toBeLessThanOrEqual(70);
    }
    expect(c.centre(1, 0).x - c.centre(0, 0).x).toBe(TILE);
  });

  it("todo ladrilho de chão é alcançável da entrada (4 vizinhos)", () => {
    const c = crypt();
    const s = find("S");
    const seen = new Set<number>([s.cz * c.cols + s.cx]);
    const queue = [s];
    while (queue.length) {
      const { cx, cz } = queue.pop() as { cx: number; cz: number };
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (!isFloor(nx, nz) || seen.has(nz * c.cols + nx)) continue;
        seen.add(nz * c.cols + nx);
        queue.push({ cx: nx, cz: nz });
      }
    }
    let floors = 0;
    for (let cz = 0; cz < c.rows; cz++) for (let cx = 0; cx < c.cols; cx++) if (isFloor(cx, cz)) floors++;
    expect(seen.size).toBe(floors);
  });

  it("andando de verdade (passos de 0,5 m, corpo 0,4) chega à saída, aos baús e ao altar", () => {
    const c = crypt();
    const reach = [...walk(c.entry)].map((k) => k.split(",").map(Number) as [number, number]);
    const near = (x: number, z: number, r: number): boolean => reach.some(([px, pz]) => Math.hypot(px - x, pz - z) <= r);
    expect(near(c.exit.x, c.exit.z, c.exit.r)).toBe(true);
    expect(near(c.altar.x, c.altar.z, c.altar.r)).toBe(true);
    for (const ch of c.chests) expect(near(ch.x, ch.z, 1.6)).toBe(true);
    for (const e of c.enemies) expect(near(e.x, e.z, 0.5)).toBe(true);
  });

  it("a entrada e os inimigos pisam em chão livre", () => {
    const c = crypt();
    const onFloor = (x: number, z: number): boolean => {
      const cx = Math.floor(x / TILE + c.cols / 2);
      const cz = Math.floor(z / TILE + c.rows / 2);
      return isFloor(cx, cz);
    };
    expect(onFloor(c.entry.x, c.entry.z)).toBe(true);
    expect(c.colliders.blocked(c.entry.x, c.entry.z, 0.4)).toBe(false);
    for (const e of c.enemies) {
      expect(onFloor(e.x, e.z)).toBe(true);
      expect(c.colliders.blocked(e.x, e.z, 0.4)).toBe(false);
    }
    expect(c.altar.x).toBe(c.centre(find("A").cx, find("A").cz).x);
  });

  it("tochas ficam na altura certa e todo T tem parede ao lado", () => {
    const c = crypt();
    expect(c.torches.length).toBeGreaterThanOrEqual(count("T"));
    for (const t of c.torches) {
      expect(t.y).toBeGreaterThan(CRYPT_Y);
      expect(t.y).toBeLessThan(CRYPT_Y + c.ceiling);
    }
    expect(c.things.filter((t) => t.kind === "torch").length).toBe(count("T"));
  });
});

describe("cripta: ambiente do jogador", () => {
  it("o chão é CRYPT_Y em todo ladrilho de chão", () => {
    const c = crypt();
    for (let cz = 0; cz < c.rows; cz++) {
      for (let cx = 0; cx < c.cols; cx++) {
        if (!isFloor(cx, cz)) continue;
        const p = c.centre(cx, cz);
        expect(CRYPT_ENV.ground(p.x, p.z, CRYPT_Y)).toBe(CRYPT_Y);
      }
    }
    expect(CRYPT_ENV.water(0, 0)).toBeNull();
    expect(CRYPT_ENV.maxSlope).toBe(Infinity);
  });

  it("clampXZ mantém um ponto distante dentro da grade e collide tira o corpo das paredes", () => {
    const c = crypt();
    const p = { x: 9999, z: -9999 };
    CRYPT_ENV.clampXZ(p);
    expect(Math.abs(p.x)).toBeLessThanOrEqual((c.cols * TILE) / 2);
    expect(Math.abs(p.z)).toBeLessThanOrEqual((c.rows * TILE) / 2);
    // dentro de uma parede: sai pro chão
    const w = c.centre(14, 22);
    const q = { x: w.x, z: w.z };
    CRYPT_ENV.collide(q, 0.4);
    expect(c.colliders.blocked(q.x, q.z, 0.39)).toBe(false);
  });

  it("poucos colisores (paredes em caixas longas)", () => {
    expect(crypt().colliders.count).toBeLessThan(260);
  });
});

describe("cripta: porta no mundo aberto", () => {
  it("fica livre e perto do lugar do túmulo", () => {
    const d = barrowDoor();
    expect(world().colliders.blocked(d.x, d.z, 0.4)).toBe(false);
    const t = place("tumulo");
    expect(Math.hypot(d.x - t.x, d.z - t.z)).toBeLessThanOrEqual(30);
    expect(d.r).toBe(3.2);
  });
});
