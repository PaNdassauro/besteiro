import { describe, expect, it } from "vitest";
import { reachFromRoad } from "../density";
import { groundAt, sample, field, waterLevel } from "./field";
import { HALF } from "./layout";
import { matas, mataShapes, mataSign, MATA_READ, MATA_SIGN, RODA_N, type MataKind } from "./matas";
import { minors } from "./minor";
import { FOREST_DENSE } from "./signReach";
import { trailDist } from "./trails";
import { world } from "./world";

const list = matas();
const kinds: readonly MataKind[] = ["raiz", "roda", "canoa", "carvao"];

describe("matas(): as coisas de mata que só se veem", () => {
  it("são sempre as mesmas, em ordem, com id igual ao índice, e repartem os quatro tipos", () => {
    expect(matas()).toBe(list);
    expect(list.map((m) => m.id)).toEqual(list.map((_, i) => i));
    expect(list).toHaveLength(40);
    for (const k of kinds) expect(list.filter((m) => m.kind === k).length, k).toBeGreaterThanOrEqual(8);
  });

  it("não é papel de parede: nenhuma a menos de 18 m de outra", () => {
    for (const a of list) {
      for (const b of list) {
        if (b.id <= a.id) continue;
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        expect(d, `#${a.id} e #${b.id}`).toBeGreaterThanOrEqual(18);
      }
    }
  });

  it("ficam dentro do vale, em chão seco e plano, alcançável a pé, na mata, fora da trilha e longe dos miúdos", () => {
    const reach = reachFromRoad();
    for (const m of list) {
      const at = `${m.kind}#${m.id} ${m.x},${m.z}`;
      expect(Math.abs(m.x), at).toBeLessThan(HALF);
      expect(Math.abs(m.z), at).toBeLessThan(HALF);
      // a própria coisa barra o centro: o que importa é ter chão alcançável a até 5 m dela
      let near = false;
      for (let dx = -5; dx <= 5 && !near; dx += 1) for (let dz = -5; dz <= 5 && !near; dz += 1) near = Math.hypot(dx, dz) <= 5 && reach(m.x + dx, m.z + dz);
      expect(near, `${at}: alcançável`).toBe(true);
      const g = groundAt(m.x, m.z);
      for (const [dx, dz] of [[0, 0], [1.6, 0], [-1.6, 0], [0, 1.6], [0, -1.6]] as const) {
        expect(waterLevel(m.x + dx, m.z + dz), `${at}: seco`).toBeNull();
        expect(Math.abs(groundAt(m.x + dx, m.z + dz) - g), `${at}: plano`).toBeLessThanOrEqual(1.1);
      }
      // a trilha passa a mais de 4,6 m: a coisa não a tranca
      expect(trailDist(m.x, m.z), `${at}: fora da trilha`).toBeGreaterThanOrEqual(4.6);
      expect(sample(field().place, m.x, m.z), `${at}: fora de lugar aplainado`).toBeGreaterThan(2);
      for (const o of minors()) expect(Math.hypot(o.x - m.x, o.z - m.z), `${at} e miúdo #${o.id}`).toBeGreaterThanOrEqual(5.5);
    }
  });

  it("barram o passo e limpam a mata em volta: nada alto nasce no pé delas, e o que barra não prende a trilha nem a si", () => {
    const w = world();
    const tall = new Set(["pine", "pineTall", "birch", "deadTree", "boulder", "log", "stump"]);
    for (const m of list) {
      const at = `${m.kind}#${m.id}`;
      expect(mataShapes(m).length, at).toBeGreaterThan(0);
      for (const p of w.props) {
        if (!tall.has(p.kind)) continue;
        expect(Math.hypot(p.x - m.x, p.z - m.z), `${at} e ${p.kind} ${p.x.toFixed(1)},${p.z.toFixed(1)}`).toBeGreaterThanOrEqual(2.6);
      }
    }
    // a roda tem os oito pés, cada um um círculo pequeno
    expect(mataShapes(list.find((m) => m.kind === "roda")!)).toHaveLength(RODA_N);
  });

  it("contam como sinal fixo de 12 m, do tipo `mata` (a medida do que se vê), com o topo de cada tipo", () => {
    for (const m of list) {
      const s = mataSign(m);
      expect(s).toMatchObject({ x: m.x, z: m.z, type: "mata", range: MATA_READ, top: MATA_SIGN[m.kind].top });
      expect(s.range).toBe(12);
    }
    expect(sample(field().forest, list[0].x, list[0].z)).toBeGreaterThanOrEqual(0); // só pra usar o campo: a mata densa é o alvo, não a regra
    expect(FOREST_DENSE).toBe(0.5);
  });

  it("a maior parte mora em mata densa: é onde a medida cega", () => {
    const dense = list.filter((m) => sample(field().forest, m.x, m.z) > FOREST_DENSE).length;
    expect(dense).toBeGreaterThanOrEqual(list.length * 0.7);
  });
});
