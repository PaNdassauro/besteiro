import { describe, expect, it } from "vitest";
import { densityReport, DENSITY_STEP, namedPayoffs, namedReport, payoffReport, payoffs, reachFromRoad, signs, things, visibleReport } from "./density";
import { FIND_RANGE_TALL, FIND_TOP, findSign, FOREST_DENSE, FOREST_MAX, FOREST_MAX_OLD, seen, type Sign } from "./world/signReach";
import { finds } from "./world/finds";
import { SIGN_MIN_TOP } from "../render/world/findSigns";
import { MARCO_NOTES } from "./rpg/lore";
import { minors } from "./world/minor";
import { WAYMARKS } from "./world/sites";
import { field, sample, waterLevel } from "./world/field";
import { PLACES } from "./world/layout";

describe("mapa médio porém ultra denso", () => {
  const r = densityReport();

  it("é médio: uns 30 hectares de chão pisável num vale de 41", () => {
    expect(r.walkableHa).toBeGreaterThan(25);
    expect(r.walkableHa).toBeLessThan(41);
  });

  it("é denso de mato: mais de mil plantas e pedras por hectare", () => {
    expect(r.propsPerHa).toBeGreaterThan(1000);
  });

  it("é denso de coisa: de metade do chão pisável há algo a menos de 30 m, e de nove décimos, a menos de 50 m", () => {
    expect(r.things).toBeGreaterThanOrEqual(350);
    expect(r.median).toBeLessThanOrEqual(30);
    expect(r.p90).toBeLessThanOrEqual(50);
  });

  it("não tem buraco: de nenhum ponto pisável se anda mais de 80 m sem achar nada", () => {
    expect(r.holes).toEqual([]);
    expect(r.max).toBeLessThanOrEqual(80);
  });

  it("os marcos de beira de vale ficam em chão seco e contam como coisa", () => {
    const all = things();
    for (const m of WAYMARKS) {
      expect(waterLevel(m.x, m.z), `${m.kind} ${m.x},${m.z}`).toBeNull();
      expect(all.some((t) => t.type === "obra" && Math.hypot(t.x - m.x, t.z - m.z) < 0.01)).toBe(true);
    }
  });

  it("os marcos postos depois (12 em diante) estão em chão pisável e seco, fora de mata densa, e a 25 m ou mais de outro marco ou lugar", () => {
    const reach = reachFromRoad();
    for (const [i, m] of WAYMARKS.entries()) {
      if (i < 12) continue;
      const at = `marco ${i} ${m.x},${m.z}`;
      // o próprio marco é colisor: basta haver chão alcançável a 4 m dele
      let ok = false;
      for (let dx = -4; dx <= 4 && !ok; dx += 1) for (let dz = -4; dz <= 4 && !ok; dz += 1) ok = Math.hypot(dx, dz) <= 4 && reach(m.x + dx, m.z + dz);
      expect(ok, `${at}: alcançável`).toBe(true);
      expect(waterLevel(m.x, m.z), `${at}: seco`).toBeNull();
      expect(sample(field().forest, m.x, m.z), `${at}: fora de mata densa`).toBeLessThanOrEqual(FOREST_DENSE);
      for (const [j, o] of WAYMARKS.entries()) if (j !== i) expect(Math.hypot(o.x - m.x, o.z - m.z), `${at} e marco ${j}`).toBeGreaterThanOrEqual(25);
      for (const p of PLACES) expect(Math.hypot(p.x - m.x, p.z - m.z), `${at} e lugar ${p.id}`).toBeGreaterThanOrEqual(25);
    }
  });

  it("os marcos têm inscrição: uma nota de lore para cada um", () => {
    expect(MARCO_NOTES).toHaveLength(WAYMARKS.length);
    expect(new Set(MARCO_NOTES.map((n) => n.text)).size).toBe(WAYMARKS.length);
  });
});

describe("mapa denso de conteúdo que paga (e não só de cenário)", () => {
  const p = payoffReport();

  it("conta só o que se interage e rende algo: peça de construção e mato ficam de fora", () => {
    const all = payoffs();
    expect(all.length).toBe(p.count);
    expect(p.count).toBeLessThan(things().length);
    expect(Object.keys(p.byType).sort()).toEqual(["achado", "bicho", "gente", "lugar", "marco", "miudo", "santuario"]);
    expect(p.byType.marco).toBe(WAYMARKS.length);
    expect(p.byType.miudo).toBe(minors().length);
    expect(p.byType.achado).toBe(21);
  });

  // com os miúdos o vale fecha bem melhor que o piso de 30/50/75 m; trava os números de agora com pequena folga
  it("de metade do chão pisável há algo que paga a menos de 23 m, de nove décimos a menos de 33 m, e de qualquer ponto a menos de 47 m", () => {
    expect(p.median).toBeLessThanOrEqual(23);
    expect(p.p90).toBeLessThanOrEqual(33);
    expect(p.max).toBeLessThanOrEqual(47);
    expect(p.holes).toEqual([]);
  });

  it("sem os miúdos o piso antigo não fecha (por isso eles existem): a máxima passa de 75 m", () => {
    const semMiudos = payoffReport(75, payoffs().filter((t) => t.type !== "miudo"));
    expect(semMiudos.max).toBeGreaterThan(75);
  });

  it("cada marco se alcança a pé: há chão alcançável a menos de 3 m dele", () => {
    const reach = reachFromRoad();
    for (const m of WAYMARKS) {
      let ok = false;
      for (let dx = -3; dx <= 3 && !ok; dx += 1) for (let dz = -3; dz <= 3 && !ok; dz += 1) ok = Math.hypot(dx, dz) <= 2.8 && reach(m.x + dx, m.z + dz);
      expect(ok, `${m.kind} ${m.x},${m.z}`).toBe(true);
    }
    expect(DENSITY_STEP).toBe(10);
  });
});

describe("mapa denso do que tem nome e história", () => {
  const n = namedReport();

  it("só conta lugar, achado, santuário, marco e miúdo com texto próprio e consequência: bicho e gente ficam de fora", () => {
    const list = namedPayoffs();
    expect(list.some((t) => t.type === "bicho" || t.type === "gente")).toBe(false);
    expect(n.byType.bicho + n.byType.gente).toBe(0);
    expect(n.byType.miudo).toBe(minors().length); // todos têm texto próprio
    expect(n.count).toBe(11 + 21 + 3 + WAYMARKS.length + 98);
  });

  // sem bicho nem gente a medida é mais dura que a de "paga": trava o número real de agora, com pequena folga
  it("de metade do chão pisável há algo com nome a menos de 24 m, de nove décimos a menos de 37 m, e de qualquer ponto a menos de 63 m", () => {
    expect(n.median).toBeLessThanOrEqual(24);
    expect(n.p90).toBeLessThanOrEqual(37);
    expect(n.max).toBeLessThanOrEqual(63);
    expect(n.holes).toEqual([]);
  });

  it("sem os miúdos o que tem nome fica muito mais longe (a mediana passa de 28 m): eles são conteúdo, não enchimento", () => {
    const semMiudos = payoffReport(75, namedPayoffs().filter((t) => t.type !== "miudo"));
    expect(semMiudos.median).toBeGreaterThan(28);
  });
});

describe("o que se VÊ de onde estou (sinal visível, não só o que existe)", () => {
  const v = visibleReport();

  it("só sinal FIXO conta: um por coisa que paga, menos bicho e gente, que andam", () => {
    const fixos = payoffs().filter((t) => t.type !== "bicho" && t.type !== "gente");
    expect(v.count).toBe(fixos.length);
    expect(signs()).toHaveLength(fixos.length);
    expect(signs().some((x) => x.type === "bicho" || x.type === "gente")).toBe(false);
    expect(signs(true)).toHaveLength(payoffs().length);
  });

  // número real de agora (mata de 12 m, só sinal fixo, 98 miúdos e 18 marcos, miúdo legível a 12 m — `MINOR_READ`):
  // mediana 39 m, 23,1% do chão sem nada à vista (4,3% em aberto e 18,7% dentro de mata densa), e por isso o p90 é
  // "nada". Com os miúdos a 24–32 m (o que se queria, não o que os prints mostram) dava 22 m e 15,5%: era a medida inflada.
  it("de metade do chão pisável se vê algo a menos de 41 m", () => {
    expect(v.median).toBeLessThanOrEqual(41);
    // e a trava não é frouxa: miúdo não chama de longe, a mediana não é a de antes
    expect(v.median).toBeGreaterThan(24);
  });

  it("onde se vê algo, nunca é mais longe que 160 m", () => {
    expect(v.max).toBeLessThanOrEqual(160);
  });

  it("sem nada à vista: no máximo 24% do chão pisável, 4,6% em aberto (o resto é dentro de mata densa)", () => {
    expect(v.nothing).toBeLessThanOrEqual(0.24);
    expect(v.nothingOpen).toBeLessThanOrEqual(0.046);
    expect(v.nothingForest).toBeLessThanOrEqual(0.195);
    expect(v.nothingOpen + v.nothingForest).toBeCloseTo(v.nothing, 10);
  });

  it("de onde não se vê nada se anda pouco até ver algo: mediana 10 m, p90 20 m, no máximo 30 m", () => {
    expect(v.walkToSee.median).toBeLessThanOrEqual(11);
    expect(v.walkToSee.p90).toBeLessThanOrEqual(22);
    expect(v.walkToSee.max).toBeLessThanOrEqual(30);
  });

  it("a mata densa no caminho pesa: com 12 m se vê menos que com os 25 m de antes", () => {
    expect(FOREST_MAX).toBe(12);
    expect(visibleReport(75, signs(), FOREST_MAX_OLD).nothing).toBeLessThan(v.nothing);
  });

  it("ver é um modelo com regra: fora do alcance não se vê, em cima se vê, e topo mais alto nunca esconde", () => {
    const s: Sign = { x: 0, z: 0, top: 6, range: 50, type: "teste" };
    expect(seen(0, 0, s)).toBe(0);
    expect(seen(60, 0, s)).toBeNull();
    for (const [x, z] of [[20, 5], [-30, 15], [10, -40], [45, 0]]) {
      const baixo = seen(x, z, { ...s, top: 1 });
      const alto = seen(x, z, { ...s, top: 40 });
      if (baixo !== null) expect(alto).not.toBeNull();
    }
  });

  it("a cópia dos topos dos achados bate com a de render/world/findSigns.ts", () => {
    expect(FIND_TOP).toEqual(SIGN_MIN_TOP);
  });

  it("achado: o topo vem do tipo, e quem solta fumaça ou tem mastro alto se vê de 200 m", () => {
    for (const f of finds()) {
      const sg = findSign(f);
      expect(sg.top).toBe(FIND_TOP[f.kind]);
      if (f.kind === "mirante") expect(sg.range).toBe(FIND_RANGE_TALL);
      if (f.kind === "cova") expect(sg.range).toBeLessThan(FIND_RANGE_TALL);
    }
  });
});
