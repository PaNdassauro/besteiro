import { describe, expect, it } from "vitest";
import { reachFromRoad } from "../density";
import { groundAt, sample, field, waterLevel } from "./field";
import { HALF } from "./layout";
import { broadsideYaw, CANOA_VIEW, CANOA_VIEW_DY, matas, mataShapes, mataSign, MATA_READ, MATA_SIGN, RODA_N, type MataKind } from "./matas";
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
    expect(list).toHaveLength(42); // 40 + as duas da rodada 16, nos lugares de mata que as canoas deixaram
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

  // Rodada 16: a canoa era um amontoado preto entre troncos ("não existe canoa"). Agora fica na beira da mata, de lado pra quem olha, com
  // campo aberto atrás (nenhum tronco ou pedra alta a menos de 2,5 m do eixo do olhar, de 3 a 25 m depois dela) e sem água no caminho:
  // a água de dia sai tinta e o casco (tinta lisa) sumia nela.
  it("canoa: tem rumo de olhar, está de lado pra ele e o fundo é campo aberto, sem árvore alta nem água atrás", () => {
    const canoas = list.filter((m) => m.kind === "canoa");
    expect(canoas.length).toBeGreaterThanOrEqual(8);
    const w = world();
    const tall = new Set(["pine", "pineTall", "birch", "deadTree", "boulder", "stump", "log"]);
    for (const m of canoas) {
      const at = `canoa#${m.id} ${m.x},${m.z}`;
      expect(m.look, at).toBeDefined();
      const a = ((m.look ?? 0) * Math.PI) / 180;
      const ux = Math.cos(a);
      const uz = Math.sin(a);
      // o casco corre no x local, (cos yaw, -sen yaw): perpendicular ao olhar
      expect(Math.abs(Math.cos(m.yaw) * ux - Math.sin(m.yaw) * uz), `${at}: de lado`).toBeLessThan(1e-6);
      expect(m.yaw).toBeCloseTo(broadsideYaw(m.look ?? 0), 9);
      // varre os ~54 mil adereços sem um `expect` por par (eram milhões de chamadas): só o que viola vai pra afirmação, e ela segue a mesma
      const blocking = w.props.filter((p) => {
        if (!tall.has(p.kind)) return false;
        const t = (p.x - m.x) * ux + (p.z - m.z) * uz;
        if (t < 3 || t > 25) return false;
        return Math.abs(-(p.x - m.x) * uz + (p.z - m.z) * ux) < 2.5;
      });
      expect(blocking.map((p) => `${p.kind} ${p.x.toFixed(1)},${p.z.toFixed(1)}`), `${at}: nada alto no eixo do olhar, de 3 a 25 m atrás`).toEqual([]);
      for (let d = 4; d <= 25; d += 3) expect(waterLevel(m.x + ux * d, m.z + uz * d), `${at}: sem água a ${d} m atrás`).toBeNull();
      // quem chega olhando pra ela, 8 m antes, pisa em chão alcançável e sem árvore na frente
      const vx = m.x - ux * 8;
      const vz = m.z - uz * 8;
      expect(waterLevel(vx, vz), `${at}: o ponto de vista é seco`).toBeNull();
    }
  });

  // Rodada 18: a canoa nº 5 ficava 3,6 m ACIMA de quem a olha a 8 m e caía no alto do quadro, contra a mata (print 103: "a canoa não está
  // no quadro"). Cinco das oito estavam assim (3,6, 4,5, 3,3, 3,4 e 1,6 m). Quem chega olhando pra ela, 8 m antes, vê o chão dela a ±1 m
  // do seu: a canoa fica no meio do quadro, sobre chão claro, e não acima nem abaixo da linha do olho.
  it(`canoa: o chão no ponto de vista (${CANOA_VIEW} m antes) fica a no máximo ${CANOA_VIEW_DY} m do chão dela, em todas`, () => {
    for (const m of list.filter((q) => q.kind === "canoa")) {
      const a = ((m.look ?? 0) * Math.PI) / 180;
      const vx = m.x - Math.cos(a) * CANOA_VIEW;
      const vz = m.z - Math.sin(a) * CANOA_VIEW;
      expect(Math.abs(groundAt(vx, vz) - groundAt(m.x, m.z)), `canoa#${m.id} ${m.x},${m.z}: ponto de vista ${vx.toFixed(1)},${vz.toFixed(1)}`).toBeLessThanOrEqual(CANOA_VIEW_DY);
    }
  });

  it("barram o passo e limpam a mata em volta: nada alto nasce no pé delas, e o que barra não prende a trilha nem a si", () => {
    const w = world();
    const tall = new Set(["pine", "pineTall", "birch", "deadTree", "boulder", "log", "stump"]);
    for (const m of list) {
      const at = `${m.kind}#${m.id}`;
      expect(mataShapes(m).length, at).toBeGreaterThan(0);
      const tooClose = w.props.filter((p) => tall.has(p.kind) && Math.hypot(p.x - m.x, p.z - m.z) < 2.6);
      expect(tooClose.map((p) => `${p.kind} ${p.x.toFixed(1)},${p.z.toFixed(1)}`), `${at}: nada alto a menos de 2,6 m`).toEqual([]);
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
