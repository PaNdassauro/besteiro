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

  it("os marcos postos depois (12 em diante) estão em chão pisável e seco, a 25 m ou mais de outro marco ou lugar, e os de 12 a 17 fora de mata densa (os faróis ficam no miolo dela)", () => {
    const reach = reachFromRoad();
    for (const [i, m] of WAYMARKS.entries()) {
      if (i < 12) continue;
      const at = `marco ${i} ${m.x},${m.z}`;
      // o próprio marco é colisor: basta haver chão alcançável a 4 m dele
      let ok = false;
      for (let dx = -4; dx <= 4 && !ok; dx += 1) for (let dz = -4; dz <= 4 && !ok; dz += 1) ok = Math.hypot(dx, dz) <= 4 && reach(m.x + dx, m.z + dz);
      expect(ok, `${at}: alcançável`).toBe(true);
      expect(waterLevel(m.x, m.z), `${at}: seco`).toBeNull();
      if (!m.beacon) expect(sample(field().forest, m.x, m.z), `${at}: fora de mata densa`).toBeLessThanOrEqual(FOREST_DENSE);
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
    expect(n.count).toBe(11 + 21 + 3 + WAYMARKS.length + 144);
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

  it("só sinal FIXO conta: um por coisa que paga, menos bicho e gente (que andam), mais as trilhas, os faróis e o cenário alto", () => {
    const fixos = payoffs().filter((t) => t.type !== "bicho" && t.type !== "gente");
    const guias = signs().filter((x) => x.type === "trilha" || x.type === "farol" || x.type === "cenario");
    expect(signs().filter((x) => x.type === "cenario")).toHaveLength(6);
    expect(guias.length).toBeGreaterThan(0);
    expect(signs(false, false)).toHaveLength(fixos.length);
    expect(v.count).toBe(fixos.length + guias.length);
    expect(signs(false, false).some((x) => x.type === "bicho" || x.type === "gente")).toBe(false);
    expect(signs(true, false)).toHaveLength(payoffs().length);
  });

  // número real de agora (mata de 12 m, só sinal fixo, miúdo legível a 12 m, a copa só tapa o raio abaixo de CANOPY_BLOCK, alcances
  // de silhueta de 4 colunas por medida em print, mais 2.486 m de trilha na mata (bordas e 106 vias de caçador), os 6 faróis,
  // as 6 peças de cenário alto em campo aberto e os 144 miúdos, 46 deles acrescentados nos buracos que a medida ainda tinha, só
  // de pedra, alforje, laço de caçador e marca de batedor, que não rendem ouro, frasco nem virote): mediana 22,4 m, p90 71 m,
  // 5,03% do chão sem nada à vista (1,24% em aberto, 3,79% dentro de mata densa) e, de onde não se vê nada, até 14 m a pé.
  // Sem as trilhas: 10,2% (1,58% / 8,62%). Antes dos 16 miúdos de mata: 6,17% (1,24% / 4,93%) e 12,9% sem trilha. Antes dos 30
  // anteriores: 9,0% e 17,3%. Antes de tudo isso: mediana 39 m, p90 "nada", 23,1% sem nada (4,3% / 18,7%), 28 m a pé.
  // As travas só apertam em relação a esses números de antes.
  it("de metade do chão pisável se vê algo a menos de 23 m (a meta do Ragnar é 30 m)", () => {
    expect(v.median).toBeLessThanOrEqual(23);
    // e a trava não é frouxa: miúdo não chama de longe, a mediana não é a de quando eles se liam a 24–32 m
    expect(v.median).toBeGreaterThan(21);
  });

  it("de nove décimos do chão se vê algo a menos de 73 m, e onde se vê algo nunca é mais longe que 196 m (o fogo de farol)", () => {
    expect(v.p90).toBeLessThanOrEqual(73);
    expect(v.max).toBeLessThanOrEqual(196);
  });

  it("sem nada à vista: no máximo 5,2% do chão pisável (a meta é ≤ 8%), 1,3% em aberto (a meta é ≤ 1,5%) e 3,9% dentro de mata densa", () => {
    expect(v.nothing).toBeLessThanOrEqual(0.052);
    expect(v.nothingOpen).toBeLessThanOrEqual(0.013);
    expect(v.nothingForest).toBeLessThanOrEqual(0.039);
    expect(v.nothingOpen + v.nothingForest).toBeCloseTo(v.nothing, 10);
  });

  it("de onde não se vê nada se anda pouco até ver algo: mediana 10 m, p90 10 m, no máximo 15 m", () => {
    expect(v.walkToSee.median).toBeLessThanOrEqual(10);
    expect(v.walkToSee.p90).toBeLessThanOrEqual(10);
    expect(v.walkToSee.max).toBeLessThanOrEqual(15);
  });

  it("a trilha é sinal rasteiro, então o vale não pode depender só dela: sem as trilhas, com faróis e cenário, são no máximo 10,2% sem nada (1,6% em aberto)", () => {
    // antes dos 30 miúdos de pedra e alforje: 17,3% (2,58% em aberto, 14,76% na mata); antes dos 16 de laço e marca: 12,9%. Esse é o chão de quem não enxerga a trilha no pé.
    const semTrilha = visibleReport(75, signs().filter((x) => x.type !== "trilha"));
    expect(semTrilha.nothing).toBeLessThanOrEqual(0.102);
    expect(semTrilha.nothingOpen).toBeLessThanOrEqual(0.016);
    expect(semTrilha.nothing).toBeGreaterThan(v.nothing + 0.045);
  });

  it("as trilhas, os faróis e o cenário pesam: sem eles a medida é a de antes (mais chão sem nada à vista e p90 sem fim)", () => {
    const sem = visibleReport(75, signs(false, false));
    expect(sem.nothing).toBeGreaterThan(v.nothing * 2);
    expect(Number.isFinite(sem.p90)).toBe(false);
    expect(signs().filter((x) => x.type === "farol")).toHaveLength(WAYMARKS.filter((m) => m.beacon).length);
    expect(signs().filter((x) => x.type === "trilha").length).toBeGreaterThan(600);
  });

  // Os 30 miúdos de pedra e alforje tinham baixado esta trava (de 2 m a 0,7 m): tapavam os mesmos buracos em aberto que as seis
  // peças de cenário. Os 16 de mata de agora ficam na mata, então o cenário voltou a pesar (+2,64 m na mediana, 1,71% em aberto
  // e +1,04 ponto sem ele) e a trava volta a subir.
  it("o cenário alto paga a mediana: sem as seis peças ela sobe mais de 2,2 m, o chão em aberto sem nada passa de 1,6% e o total sobe mais de 0,95 ponto", () => {
    const sem = visibleReport(75, signs().filter((x) => x.type !== "cenario"));
    expect(sem.median - v.median).toBeGreaterThan(2.2);
    expect(sem.nothingOpen).toBeGreaterThan(0.016);
    expect(sem.nothing).toBeGreaterThan(v.nothing + 0.0095);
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
