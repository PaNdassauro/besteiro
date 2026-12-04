import { describe, expect, it } from "vitest";
import { ColliderGrid } from "./collide";
import { field, FIELD_EDGE, groundAt, waterLevel } from "./field";
import { FIND_CLEAR, finds } from "./finds";
import { HALF, LAKE, PLACES, place, roadDist } from "./layout";
import { faceTo, rectsOverlap, type Rect, type Site } from "./sites";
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

  /**
   * Busca em largura a pé, a partir da Estrada do Sul, numa grade de 2 m: anda se não bate em nada e a
   * subida não é parede. Devolve se um ponto cai numa célula alcançada.
   */
  function reachFromRoad(): (x: number, z: number) => boolean {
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
    return (x, z) => seen[idx(x, z)] === 1;
  }

  /** Algum ponto alcançável a pé em volta de (x, z), nos raios dados. */
  const nearReach = (reach: (x: number, z: number) => boolean, x: number, z: number, radii: readonly number[]): boolean => {
    for (let a = 0; a < 24; a++) {
      for (const r of radii) if (reach(x + Math.cos(a) * r, z + Math.sin(a) * r)) return true;
    }
    return false;
  };

  it("de pé na estrada do sul dá pra andar até todos os lugares", () => {
    const reach = reachFromRoad();
    for (const p of PLACES) {
      // perto do centro (raio de descoberta) algum ponto é alcançável
      expect(nearReach(reach, p.x, p.z, [0, 6, 12, 18]), p.name).toBe(true);
    }
  });

  it("o baú de cada achado fora da estrada é alcançável a pé a partir da Estrada do Sul", () => {
    const reach = reachFromRoad();
    for (const f of finds()) {
      // o baú é sólido: chega-se a ele por uma célula livre a até 3 m
      expect(nearReach(reach, f.loot.x, f.loot.z, [1.3, 2, 3]), `${f.id} ${f.name}`).toBe(true);
    }
  });

  it("nenhuma planta ou pedra nasce a menos de 7 m de um achado", () => {
    for (const f of finds()) {
      const near = w.props.filter((p) => Math.hypot(p.x - f.x, p.z - f.z) < FIND_CLEAR);
      expect(near.length, `${f.id} ${f.name}`).toBe(0);
    }
  });

  it("a vila não tem casa sobre a estrada, sobre outra construção nem sobre a paliçada", () => {
    const v = place("vau");
    const vila = w.sites.filter((s) => s.place === "vau");
    const homes = vila.filter((s) => s.kind === "house" || s.kind === "longhouse" || s.kind === "forge");
    expect(homes.length).toBeGreaterThanOrEqual(7);
    const rectOf = (s: Site): Rect => ({ x: s.x, z: s.z, rot: s.rot, hw: s.w / 2, hd: s.d / 2 });
    for (const h of homes) {
      const r = rectOf(h);
      const c = Math.cos(h.rot);
      const sn = Math.sin(h.rot);
      // os quatro cantos e o meio de cada lado: nenhum dentro da faixa da estrada (3,2 m de meia largura)
      for (const [lx, lz] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [1, 0], [0, 1], [-1, 0], [0, 0]] as const) {
        const x = h.x + lx * r.hw * c + lz * r.hd * sn;
        const z = h.z - lx * r.hw * sn + lz * r.hd * c;
        expect(roadDist(x, z), `${h.kind} em (${h.x.toFixed(0)}, ${h.z.toFixed(0)})`).toBeGreaterThan(3.2);
      }
      // as casas do anel ficam dentro da paliçada (raio 40); a da fazenda, ao sul, fica fora dela
      const d = Math.hypot(h.x - v.x, h.z - v.z);
      if (d < 45) expect(d + Math.hypot(r.hw, r.hd)).toBeLessThan(40);
      else expect(d - Math.hypot(r.hw, r.hd)).toBeGreaterThan(41);
      for (const o of vila) {
        if (o === h || o.kind === "bridge") continue;
        expect(rectsOverlap(r, rectOf(o)), `${h.kind} x ${o.kind}`).toBe(false);
      }
    }
  });

  it("a vila deixou de ser um anel perfeito: raios e giros variam", () => {
    const v = place("vau");
    const casas = w.sites.filter((s) => s.place === "vau" && s.kind === "house" && Math.hypot(s.x - v.x, s.z - v.z) < 40);
    expect(casas.length).toBeGreaterThanOrEqual(4);
    const raios = casas.map((s) => Math.hypot(s.x - v.x, s.z - v.z));
    expect(Math.max(...raios) - Math.min(...raios)).toBeGreaterThan(4);
    // alguma casa não olha pro centro (olha pra rua)
    const desvio = casas.map((s) => {
      const d = s.rot - faceTo(s.x, s.z, v.x, v.z);
      return Math.abs(Math.atan2(Math.sin(d), Math.cos(d)));
    });
    expect(Math.max(...desvio)).toBeGreaterThan(0.3);
  });

  it("cada lugar ganhou sua peça própria", () => {
    const has = (at: string, kind: string, n = 1) => w.sites.filter((s) => s.place === at && s.kind === kind).length >= n;
    expect(has("mina", "slag")).toBe(true);
    expect(has("mina", "rails")).toBe(true);
    expect(has("acampamento", "hides", 2)).toBe(true);
    expect(has("lago", "boat", 2)).toBe(true);
    expect(has("encruzilhada", "gallows")).toBe(true);
    expect(has("pedras", "runestone")).toBe(true);
    expect(has("forte", "banner", 2)).toBe(true);
    expect(has("forte", "statue")).toBe(true);
    expect(has("torre", "beacon")).toBe(true);
    expect(has("tumulo", "statue", 2)).toBe(true);
    expect(has("vau", "statue")).toBe(true);
    // os dois botes do lago: um emborcado (seed par) e um na margem (ímpar)
    const botes = w.sites.filter((s) => s.place === "lago" && s.kind === "boat");
    expect(botes.some((b) => b.seed % 2 === 0)).toBe(true);
    expect(botes.some((b) => b.seed % 2 === 1)).toBe(true);
    // a estátua do forte é a quebrada (seed múltipla de 5)
    expect(w.sites.find((s) => s.place === "forte" && s.kind === "statue")?.seed).toSatisfy((n: number) => n % 5 === 0);
    // o farol sobe mais que a torre
    const farol = w.sites.find((s) => s.kind === "beacon" && s.place === "torre");
    const torre = w.sites.find((s) => s.kind === "tower" && s.place === "torre");
    expect((farol?.h ?? 0) + (farol?.y ?? 0)).toBeGreaterThan((torre?.h ?? 0) + (torre?.y ?? 0));
  });
});
