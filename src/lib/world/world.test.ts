import { describe, expect, it } from "vitest";
import { ColliderGrid } from "./collide";
import { field, FIELD_EDGE, groundAt, waterLevel } from "./field";
import { HALF, LAKE, PLACES, place, roadDist } from "./layout";
import { heightAt, river, waterAt } from "./terrain";
import { RULES } from "./scatter";
import { world } from "./world";

describe("relevo", () => {
  it("é determinístico e finito no mapa inteiro", () => {
    for (let i = 0; i < 400; i++) {
      const x = ((i * 7919) % 1200) - 600;
      const z = ((i * 104729) % 1200) - 600;
      const h = heightAt(x, z);
      expect(Number.isFinite(h)).toBe(true);
      expect(heightAt(x, z)).toBe(h);
    }
  });

  it("o rio só desce, da nascente ao lago, e tem água em todo o curso", () => {
    const r = river();
    for (let i = 1; i < r.length; i++) expect(r[i].y).toBeLessThanOrEqual(r[i - 1].y + 1e-9);
    for (const p of r) {
      expect(waterAt(p.x, p.z)).not.toBeNull();
      // o leito fica abaixo do nível d'água
      expect(heightAt(p.x, p.z)).toBeLessThan((waterAt(p.x, p.z) ?? 0) - 0.3);
    }
    expect(waterAt(LAKE.x, LAKE.z)).toBe(LAKE.y);
  });

  it("os lugares são aplainados e o cume é o ponto mais alto do vale", () => {
    for (const p of PLACES) {
      if (p.r <= 0) continue;
      const h0 = groundAt(p.x, p.z);
      for (const [dx, dz] of [[p.r * 0.5, 0], [0, -p.r * 0.5], [-p.r * 0.4, p.r * 0.4]] as const) {
        expect(Math.abs(groundAt(p.x + dx, p.z + dz) - h0)).toBeLessThan(1.2);
      }
    }
    const pico = place("pico");
    const peak = groundAt(pico.x, pico.z);
    for (const p of PLACES) if (p.id !== "pico") expect(groundAt(p.x, p.z)).toBeLessThan(peak - 40);
  });

  it("a grade bate com a função exata nos nós e a água da grade bate com a exata", () => {
    const f = field();
    expect(f.height.length).toBeGreaterThan(1000);
    for (const [x, z] of [[0, 0], [-56, 150], [100, -100], [-170, -176]] as const) {
      expect(groundAt(x, z)).toBeCloseTo(heightAt(x, z), 5);
    }
    expect(waterLevel(LAKE.x, LAKE.z)).toBeCloseTo(LAKE.y, 3);
    expect(waterLevel(place("vau").x, place("vau").z)).toBeNull();
    expect(FIELD_EDGE).toBeGreaterThan(HALF);
  });
});

describe("colisão", () => {
  it("empurra pra fora de círculo e de caixa girada, e deixa passar quem não toca", () => {
    const g = new ColliderGrid();
    g.add({ kind: "circle", x: 0, z: 0, r: 1 });
    g.add({ kind: "box", x: 10, z: 0, hw: 2, hd: 0.5, rot: Math.PI / 2 });
    const p = { x: 0.5, z: 0 };
    expect(g.resolve(p, 0.4)).toBe(true);
    expect(Math.hypot(p.x, p.z)).toBeCloseTo(1.4, 5);
    // a caixa girada 90°: comprida em z, fina em x
    const q = { x: 10.6, z: 1.5 };
    expect(g.resolve(q, 0.4)).toBe(true);
    expect(q.x).toBeCloseTo(10.9, 5);
    expect(q.z).toBeCloseTo(1.5, 5);
    const far = { x: 10, z: 3 };
    expect(g.resolve(far, 0.4)).toBe(false);
    expect(g.blocked(10, 2.2, 0.4)).toBe(true);
  });

  it("piso de ponte só vale ao alcance dos pés", () => {
    const g = new ColliderGrid();
    g.floors.push({ x: 0, z: 0, hw: 2, hd: 8, rot: 0, top: 5 });
    expect(g.floorAt(0, 3, 4.8)).toBe(5);
    expect(g.floorAt(0, 3, 2)).toBeNull();
    expect(g.floorAt(3, 0, 5)).toBeNull();
  });
});

describe("mundo", () => {
  const w = world();

  it("é ultra denso: dezenas de milhares de plantas e pedras, de todos os tipos", () => {
    expect(w.props.length).toBeGreaterThan(40000);
    for (const r of RULES) expect(w.props.some((p) => p.kind === r.kind)).toBe(true);
    expect(w.sites.length).toBeGreaterThan(80);
  });

  it("nada nasce em cima da estrada nem dentro d'água (fora o junco)", () => {
    for (const p of w.props) {
      if (Math.abs(p.x) > HALF || Math.abs(p.z) > HALF) continue;
      expect(roadDist(p.x, p.z)).toBeGreaterThan(0.9);
      if (p.kind !== "reeds" && p.kind !== "rock") expect(waterAt(p.x, p.z)).toBeNull();
    }
  });

  it("nenhuma construção cai n'água, fora ponte e cais", () => {
    for (const s of w.sites) {
      if (s.kind === "bridge" || s.kind === "dock") continue;
      expect(waterAt(s.x, s.z)).toBeNull();
      expect(Math.abs(s.x)).toBeLessThan(HALF);
      expect(Math.abs(s.z)).toBeLessThan(HALF);
    }
  });

  it("de pé na estrada do sul dá pra andar até todos os lugares", () => {
    // busca em largura numa grade de 2 m: anda se não bate em nada e a subida não é parede
    const step = 2;
    const n = Math.floor((2 * HALF) / step);
    const idx = (x: number, z: number) => Math.round((z + HALF) / step) * n + Math.round((x + HALF) / step);
    const seen = new Uint8Array(n * n);
    const start = place("estrada");
    const queue: [number, number][] = [[start.x, start.z - 20]];
    seen[idx(start.x, start.z - 20)] = 1;
    while (queue.length) {
      const [x, z] = queue.shift() as [number, number];
      for (const [dx, dz] of [[step, 0], [-step, 0], [0, step], [0, -step]] as const) {
        const nx = x + dx;
        const nz = z + dz;
        if (Math.abs(nx) > HALF - 6 || Math.abs(nz) > HALF - 6) continue;
        const k = idx(nx, nz);
        if (seen[k]) continue;
        if (Math.abs(groundAt(nx, nz) - groundAt(x, z)) > 2.2 || w.colliders.blocked(nx, nz, 0.4)) continue;
        seen[k] = 1;
        queue.push([nx, nz]);
      }
    }
    for (const p of PLACES) {
      // perto do centro (raio de descoberta) algum ponto é alcançável
      let ok = false;
      for (let a = 0; a < 24 && !ok; a++) {
        for (const r of [0, 6, 12, 18]) {
          const x = p.x + Math.cos(a) * r;
          const z = p.z + Math.sin(a) * r;
          if (seen[idx(x, z)]) ok = true;
        }
      }
      expect(ok, p.name).toBe(true);
    }
  });
});
