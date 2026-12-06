import { describe, expect, it } from "vitest";
import { BLIND_BANDS, blindByBand, densityReport, DENSITY_STEP, namedPayoffs, namedReport, payingSigns, payoffReport, payoffs, reachFromRoad, RING_SIGN_RANGE, ringSigns, signs, things, visibleReport } from "./density";
import { denseTrees, FIND_RANGE_TALL, FIND_TOP, findSign, FOREST_DENSE, FOREST_MAX, FOREST_MAX_OLD, seen, TREE_CLEAR, TREE_WATER_CLEAR, type Sign } from "./world/signReach";
import { peakRing } from "./world/peakRing";
import { RULES } from "./world/scatter";
import { world } from "./world/world";
import { finds } from "./world/finds";
import { SIGN_MIN_TOP } from "../render/world/findSigns";
import { MARCO_NOTES } from "./rpg/lore";
import { matas } from "./world/matas";
import { minors } from "./world/minor";
import { WAYMARKS } from "./world/sites";
import { field, sample, waterLevel } from "./world/field";
import { PLACES } from "./world/layout";
import { waterLevel as waterAt } from "./world/field";

// Rodada 16 (higiene de teste): o mundo e as medidas que mais de um teste usa saem UMA vez por arquivo, não uma por `it`.
// `reachFromRoad` é guardada em `density.ts`; aqui, as listas de sinais e os relatórios que se repetiam.
const SIGNS = signs();
const PAYING = payingSigns();
const noCume = (l: readonly Sign[]): Sign[] => l.filter((s) => s.type !== "cume");
const FULL = visibleReport(75, SIGNS);
// o corte "só o que paga" é pedido por dois grupos de testes: uma medida só (cada `visibleReport` custa ~0,6 s de CPU)
const PAYING_REPORT = visibleReport(75, PAYING);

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
    expect(n.count).toBe(11 + 21 + 3 + WAYMARKS.length + 243); // 144 + os 18 usáveis de mata da rodada 14 + os 50 da rodada 15 (ids 162 a 211) + os 31 da rodada 16 (ids 212 a 242)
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
  const v = FULL;

  it("só sinal FIXO conta: um por coisa que paga, menos bicho e gente (que andam), mais as trilhas, os faróis e o cenário alto", () => {
    const fixos = payoffs().filter((t) => t.type !== "bicho" && t.type !== "gente");
    const guias = SIGNS.filter((x) => x.type === "trilha" || x.type === "farol" || x.type === "cenario" || x.type === "mata" || x.type === "cume");
    expect(SIGNS.filter((x) => x.type === "cume")).toHaveLength(peakRing().stones.length);
    expect(SIGNS.filter((x) => x.type === "cenario")).toHaveLength(6);
    expect(SIGNS.filter((x) => x.type === "mata")).toHaveLength(matas().length);
    expect(guias.length).toBeGreaterThan(0);
    expect(signs(false, false)).toHaveLength(fixos.length);
    expect(v.count).toBe(fixos.length + guias.length);
    expect(signs(false, false).some((x) => x.type === "bicho" || x.type === "gente")).toBe(false);
    expect(signs(true, false)).toHaveLength(payoffs().length);
  });

  // Rodada 15: mais 50 achados (17 árvores ocas, 17 ossadas, 9 tocas de ninho e 7 alforjes) postos pelo corte do crítico (`payingSigns`, abaixo):
  // o total sem nada caiu de 3,1% pra 2,5% (0,67% em aberto, 1,81% na mata), o p90 de 62 pra 58 m e sem trilhas de 4,4% pra 3,5%.
  // número real de antes (mata de 12 m, só sinal fixo, miúdo legível a 12 m, a copa só tapa o raio abaixo de CANOPY_BLOCK, alcances
  // de silhueta de 4 colunas por medida em print, mais 2.486 m de trilha na mata, os 6 faróis, as 6 peças de cenário alto em campo
  // aberto, 162 miúdos (os 18 usáveis de mata, jirau, árvore oca e ossada, ao pé de trilha que já existe, sem trilha nova) e 40 coisas
  // de mata que só se veem, de sinal fixo de 12 m): mediana 20,6 m, p90 62 m, 3,1% do chão sem nada à vista (0,87% em aberto, 2,18%
  // dentro de mata densa) e, de onde não se vê nada, até 14 m a pé. Sem as trilhas: 4,4% (1,14% / 3,29%) e p90 67 m. Antes da rodada
  // 14: 5,0% (1,24% / 3,72%), 10,0% sem trilha (1,58% / 8,46%) e p90 sem trilha "nada". Antes dos 16 miúdos de mata da rodada 12: 6,17% e
  // 12,9% sem trilha; antes dos 30 anteriores: 9,0% e 17,3%; antes de tudo isso: mediana 39 m, p90 "nada", 23,1% sem nada, 28 m a pé.
  // As travas só apertam em relação a esses números de antes.
  // Rodada 15, segunda parte: DUAS MUDANÇAS DE RÉGUA, não de mundo. (1) `seen` contava como mata densa todo chão de máscara alta, mas o
  // espalhador não põe pinheiro a menos de 4 m da água, de um lugar aplainado ou da estrada (`denseTrees`, `TREE_CLEAR`): o lago e o
  // largo do Vau "tapavam" o sinal com mata que não existe. (2) as 16 pedras do anel do cume entram como sinal fixo (`ringSigns`: os
  // menires e o portal se leem em print a 44 m e não contavam). Com as duas: mediana 18,0 m, p90 52 m, 0,74% sem nada (0,34% em aberto,
  // 0,40% na mata), 22 pontos cegos. Só com (1): 1,0%, 29 pontos. Os números de antes, acima, são da régua antiga.
  // Rodada 16: MUDANÇA DE RÉGUA, o portal do cume lê a 36 m e não a 60 (`RING_SIGN_RANGE.portal`; o Ragnar chamou os 60 de "meio maquiagem"):
  // 0,74% pra 0,84% sem nada, 22 pra 25 pontos cegos. E 31 achados novos (6 jiraus, 6 árvores ocas, 6 ossadas, 9 tocas de ninho, 4 alforjes) postos
  // nos cegos da régua SEM o cume: mediana 18,0 pra 17,1 m, p90 52 pra 51,5 m, 0,84% pra 0,50% sem nada (0,10% em aberto, 0,40% na mata),
  // 25 pra 15 pontos cegos. As travas abaixo são esses números.
  it("de metade do chão pisável se vê algo a menos de 17,3 m (a meta do Ragnar é 30 m; era 19 m na rodada 15, 17,2 m hoje)", () => {
    // A trava era 17,2 com 17,09 medidos. Subiu UM degrau da grade (17,09 → 17,20 m: a mediana é uma distância entre
    // pontos de 10 m, anda aos saltos) quando as 8 canoas saíram do miolo da mata e da beira d'água pra borda, onde
    // leem em print (tinta sobre tronco e sobre água não lia), e o topo delas na régua desceu de 2,6 pra 2,1 m, que é
    // a malha de verdade. A régua ficou mais dura, não a medida mais frouxa; o número vai escrito pros críticos.
    expect(v.median).toBeLessThanOrEqual(17.3);
    // e a trava não é frouxa: miúdo não chama de longe, a mediana não é a de quando eles se liam a 24–32 m
    // (com a régua consertada a mediana foi de 20,6 pra 18,0 m: o piso acompanha, sem passar de 16)
    expect(v.median).toBeGreaterThan(16);
  });

  it("de nove décimos do chão se vê algo a menos de 52 m (era 54), e onde se vê algo nunca é mais longe que 196 m (o fogo de farol)", () => {
    expect(v.p90).toBeLessThanOrEqual(52);
    expect(v.max).toBeLessThanOrEqual(196);
  });

  it("sem nada à vista: no máximo 0,55% do chão pisável, 0,12% em aberto e 0,42% dentro de mata densa (era 0,8%, 0,4% e 0,45% antes dos 31 da rodada 16; na régua antiga: 2,5%, 0,7% e 1,8%; antes da rodada 14, 5,2%, 1,3% e 3,9%)", () => {
    expect(v.nothing).toBeLessThanOrEqual(0.0055);
    expect(v.nothingOpen).toBeLessThanOrEqual(0.0012);
    expect(v.nothingForest).toBeLessThanOrEqual(0.0042);
    expect(v.nothingOpen + v.nothingForest).toBeCloseTo(v.nothing, 10);
  });

  it("de onde não se vê nada se anda pouco até ver algo: mediana 10 m, p90 10 m, no máximo 15 m", () => {
    expect(v.walkToSee.median).toBeLessThanOrEqual(10);
    expect(v.walkToSee.p90).toBeLessThanOrEqual(10);
    expect(v.walkToSee.max).toBeLessThanOrEqual(10);
  });

  it("a trilha é sinal rasteiro, então o vale não pode depender só dela: sem as trilhas, com faróis, cenário e coisas de mata, são no máximo 0,95% sem nada (0,2% em aberto, 0,78% na mata) e o p90 fica em 55 m (era 1,4%, 0,45%, 0,95% e 57 m; na régua antiga: 3,5% e 62 m; 4,4% e 67 m antes da rodada 15; 10,2% e p90 sem fim antes da 14)", () => {
    // antes dos 30 miúdos de pedra e alforje: 17,3% (2,58% em aberto, 14,76% na mata); antes dos 16 de laço e marca: 12,9%. Esse é o chão de quem não enxerga a trilha no pé.
    const semTrilha = visibleReport(75, SIGNS.filter((x) => x.type !== "trilha"));
    expect(semTrilha.nothing).toBeLessThanOrEqual(0.0095);
    expect(semTrilha.nothingOpen).toBeLessThanOrEqual(0.002);
    expect(semTrilha.nothingForest).toBeLessThanOrEqual(0.0078);
    expect(semTrilha.p90).toBeLessThanOrEqual(55);
    // a trilha ainda pesa, mas menos: na régua antiga tirá-la custava 1,0 ponto; com o raio que não é mais tapado por mata que não existe custava 0,57;
    // com os 31 da rodada 16 (que tapam os mesmos cegos que ela) custa 0,40 ponto (0,90% contra 0,50%). O piso desce de 0,4 pra 0,3 ponto POR CONTEÚDO
    // NOVO, não por régua: o vale melhorou sem a trilha (de 1,31% pra 0,90% sem nada), e a diferença encolhe junto
    expect(semTrilha.nothing).toBeGreaterThan(v.nothing + 0.003);
  });

  // Antes da rodada 15 o p90 sem eles era "sem fim" (mais de 10% do chão sem nada). Os 50 achados novos tapam parte desse chão (7,1% sem nada, p90
  // 101 m), então o p90 deixa de ser infinito: a trava passa a dizer o que o p90 dizia, que sem eles a medida piora muito (aqui, 1,25 vez o de agora).
  it("as trilhas, os faróis e o cenário pesam: sem eles a medida é a de antes (mais chão sem nada à vista e p90 muito maior)", () => {
    const sem = visibleReport(75, signs(false, false));
    expect(sem.nothing).toBeGreaterThan(v.nothing * 2);
    // sem eles: 3,05% sem nada e p90 de 68 m, contra 0,50% e 51,5 m (1,32 vez). Era "1,5 vez" na régua antiga (1,7 medido) e 1,4 na rodada 15 (1,497
    // medido); o piso desce de 1,4 pra 1,25 POR CONTEÚDO NOVO: os 31 achados da rodada 16 tapam também o "sem eles" (de 4,4% pra 3,05% sem nada,
    // p90 de 78 pra 68 m) e o p90 de agora caiu de 52 pra 51,5 m. O que as trilhas e os faróis pagam segue medido: 6 vezes o chão sem nada
    expect(sem.p90).toBeGreaterThan(v.p90 * 1.25);
    expect(SIGNS.filter((x) => x.type === "farol")).toHaveLength(WAYMARKS.filter((m) => m.beacon).length);
    expect(SIGNS.filter((x) => x.type === "trilha").length).toBeGreaterThan(600);
  });

  // Os 30 miúdos de pedra e alforje tinham baixado esta trava (de 2 m a 0,7 m): tapavam os mesmos buracos em aberto que as seis
  // peças de cenário. Os 16 de mata de agora ficam na mata, então o cenário voltou a pesar (+2,64 m na mediana, 1,71% em aberto
  // e +1,04 ponto sem ele) e a trava volta a subir. Na rodada 14, as 58 coisas de mata (algumas em chão aberto, onde a medida ainda
  // cegava) dividem esse trabalho com o cenário: sem as seis peças a mediana sobe 0,93 m (e não 2,64), então a trava desce pra
  // 0,8 m. Não é frouxidão: o resto da medida melhorou (o total sem nada caiu de 5,0% pra 3,1%).
  // Rodada 15: as 16 tocas e alforjes novos em chão aberto ou de mata rala dividem o trabalho com as seis peças: sem elas a mediana sobe 0,62 m (era 0,93)
  // e o total 0,90 ponto (era 1,0); o aberto sem nada sobe 0,44 ponto (igual). Travas descidas só até aí, de 0,8 pra 0,5 m e de 0,95 pra 0,85 ponto.
  // Rodada 15, régua consertada (`denseTrees`): sem as seis peças a mediana sobe 0,84 m (subiu), o aberto sem nada 0,27 ponto e o total 0,60 ponto.
  // Os dois últimos caíram porque metade do que o cenário "pagava" em aberto era chão que a régua antiga dava como cego por mata que não existe
  // (beira d'água e de estrada). Travas: mediana sobe de 0,5 pra 0,7 m; aberto desce de 0,4 pra 0,2 ponto e total de 0,85 pra 0,5 ponto.
  // Rodada 16: sem as seis peças a mediana sobe 0,94 m, o aberto 0,27 ponto e o total 0,60 ponto (as mesmas travas; o portal a 36 m não as mexe).
  it("o cenário alto paga a mediana: sem as seis peças ela sobe mais de 0,7 m, o chão em aberto sem nada sobe mais de 0,2 ponto e o total sobe mais de 0,5 ponto", () => {
    const sem = visibleReport(75, SIGNS.filter((x) => x.type !== "cenario"));
    expect(sem.median - v.median).toBeGreaterThan(0.7);
    expect(sem.nothingOpen).toBeGreaterThan(v.nothingOpen + 0.002);
    expect(sem.nothing).toBeGreaterThan(v.nothing + 0.005);
  });

  it("a mata densa no caminho pesa: com 12 m se vê menos que com os 25 m de antes", () => {
    expect(FOREST_MAX).toBe(12);
    expect(visibleReport(75, SIGNS, FOREST_MAX_OLD).nothing).toBeLessThan(v.nothing);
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

/**
 * O corte do crítico da rodada 14 (Ragnar, 9): só o que PAGA ou tem NOME, sem as trilhas (sinal rasteiro) e sem as 40 coisas de mata que só se veem.
 * Antes: 7,6% do chão sem nada à vista e p90 de 104 m (os dois números dele, reproduzidos por `tools/densidade.ts`). Metas dele pra dizer
 * "ultra denso": ≤ 5% e p90 ≤ 75 m. E, no corte completo, ≤ 8 pontos cegos nas faixas de x de -220..-140, -140..-60 e 100..180 (eram 18, 21 e 20) e
 * ≤ 50 no total (eram 91).
 */
describe("o corte do crítico: só o que paga ou tem nome (sem trilhas e sem coisas de mata)", () => {
  const cut = PAYING_REPORT;
  const full = FULL;

  it("tira só as trilhas e as coisas de mata: ficam lugar, achado, santuário, marco, miúdo, farol e cenário", () => {
    const tipos = new Set(PAYING.map((x) => x.type));
    expect(tipos.has("trilha")).toBe(false);
    expect(tipos.has("mata")).toBe(false);
    for (const t of ["lugar", "achado", "santuario", "marco", "miudo", "farol", "cenario", "cume"]) expect(tipos.has(t), t).toBe(true);
    expect(PAYING.length).toBe(SIGNS.length - SIGNS.filter((x) => x.type === "trilha" || x.type === "mata").length);
  });

  it("META ATINGIDA: no máximo 5% do chão sem nada à vista e p90 de no máximo 75 m (eram 7,6% e 104 m)", () => {
    // na régua antiga os 50 achados da rodada 15 deram 4,9% e 67 m (meta atingida já ali); com a régua consertada (`denseTrees`) e as
    // pedras do cume como sinal, 2,1% e 57 m; com o portal a 36 m e os 31 da rodada 16, 1,21% e 55,2 m. A trava aperta pro que se mede hoje
    expect(cut.nothing).toBeLessThanOrEqual(0.0125);
    expect(cut.p90).toBeLessThanOrEqual(56);
    // e não é enfeite de régua: sem os miúdos o corte volta a cegar em mais de 10% do chão
    const semMiudo = visibleReport(75, PAYING.filter((x) => x.type !== "miudo"));
    expect(semMiudo.nothing).toBeGreaterThan(0.1);
  });

  it("os pontos cegos por faixa de x do corte completo foram contados do mesmo jeito do crítico: 7 faixas de 80 m, de -300 a 260", () => {
    expect(BLIND_BANDS).toHaveLength(7);
    expect(BLIND_BANDS[0][0]).toBe(-300);
    for (let i = 1; i < BLIND_BANDS.length; i++) expect(BLIND_BANDS[i][0]).toBe(BLIND_BANDS[i - 1][1]);
    const b = blindByBand(full);
    expect(b.bands.reduce((a, c) => a + c, 0)).toBe(b.total);
  });

  // MUDANÇA DE RÉGUA da rodada 16: o portal do cume lê a 36 m e não a 60 (`RING_SIGN_RANGE.portal`). Antes disso a trava era 22 (5 · 7 · 3 · 1 · 0 · 0 · 6); a
  // régua nova dá 25 (5 · 7 · 6 · 1 · 0 · 0 · 6, os números do Ragnar). Depois, POR CONTEÚDO NOVO (31 achados, meta 2): 3 · 0 · 5 · 1 · 0 · 0 · 6 = 15.
  // Régua antiga, com os 50 achados da 15: 6 · 17 · 17 · 5 · 0 · 17 · 12 = 74 (antes deles, 9 · 18 · 21 · 7 · 1 · 20 · 15 = 91).
  it("o total de pontos cegos do corte completo é 15 (a régua honesta do portal a 36 m dava 25), e nenhuma faixa passa do que se mediu", () => {
    const b = blindByBand(full);
    expect(b.total).toBeLessThanOrEqual(15);
    const hoje = [3, 0, 5, 1, 0, 0, 6];
    b.bands.forEach((n, i) => expect(n, `faixa ${BLIND_BANDS[i].join("..")}`).toBeLessThanOrEqual(hoje[i]));
  });

  // META ATINGIDA na segunda parte da rodada 15, e é preciso dizer COMO: os 50 achados sozinhos deixavam 17 · 17 · 17 e 74 no total (não
  // atingida). O que fechou a conta foi a régua: dos 74, 16 estavam DENTRO d'água e 22 na área aplainada de um lugar, onde não há árvore
  // nenhuma e `seen` contava a máscara de mata como mata (`denseTrees` conserta); e as pedras do cume, que são o que se vê da encosta do
  // pico, não contavam como sinal. Quem julga se isso vale como "denso" é o crítico, com a conta inteira à vista.
  it("META ATINGIDA (com a régua consertada): no máximo 8 pontos cegos em -220..-140, -140..-60 e 100..180, e no máximo 50 no total", () => {
    const b = blindByBand(full);
    expect(b.bands[1]).toBeLessThanOrEqual(8);
    expect(b.bands[2]).toBeLessThanOrEqual(8);
    expect(b.bands[5]).toBeLessThanOrEqual(8);
    expect(b.total).toBeLessThanOrEqual(50);
  });

  it("nenhum ponto cego que sobra está d'água nem na área de um lugar (era onde a régua antiga cegava: 38 dos 74)", () => {
    const cegos = full.holes.filter((h) => !Number.isFinite(h.d));
    const fantasma = cegos.filter((h) => waterAt(h.x, h.z) !== null || PLACES.some((p) => p.r > 0 && Math.hypot(h.x - p.x, h.z - p.z) < p.r));
    expect(fantasma).toEqual([]);
  });

  it("a régua do raio segue a regra do espalhador: nenhuma árvore alta nasce onde `denseTrees` diz que não há mata (pinheiro, pinheiro alto e bétula)", () => {
    const altas = RULES.filter((r) => r.kind === "pine" || r.kind === "pineTall" || r.kind === "birch");
    expect(altas.map((r) => r.kind).sort()).toEqual(["birch", "pine", "pineTall"]);
    // da estrada e de lugar nenhuma delas chega a menos de `TREE_CLEAR` (a que mais se aproxima: pinheiro e bétula, 4 m; o pinheiro alto pede 5)
    expect(Math.min(...altas.map((r) => r.clear))).toBe(TREE_CLEAR);
    // da água, a que mais se aproxima é a bétula (3 m, o pinheiro pede 4 e o pinheiro alto 5): a distância mínima vem da própria `density` de cada regra,
    // com a máscara de mata cheia, chão plano e longe de tudo, varrendo a água de 0 a 10 m de 0,05 em 0,05
    const nasceMinimo = (r: (typeof RULES)[number]): number => {
      for (let w = 0; w <= 10; w += 0.05) if (r.density({ x: 0, z: 0, h: 10, slope: 0, forest: 1, road: 99, water: w, place: 99, rim: 0 }) > 0) return w;
      return Infinity;
    };
    const minimos = Object.fromEntries(altas.map((r) => [r.kind, nasceMinimo(r)]));
    expect(minimos.birch).toBeCloseTo(3, 1);
    expect(minimos.pine).toBeCloseTo(4, 1);
    expect(minimos.pineTall).toBeCloseTo(5, 1);
    expect(Math.min(...Object.values(minimos))).toBeCloseTo(TREE_WATER_CLEAR, 1);
    // e de fato não há árvore alta nenhuma onde `denseTrees` diz que não há mata (confere nas árvores de verdade do mundo). O pinheiro sozinho
    // escondia o furo da bétula (3 a 4 m da água); a árvore morta fica de fora: nasce solta (2% de chance no chão baixo), não faz mata
    const f = field();
    const trees = world().props.filter((p) => p.kind === "pine" || p.kind === "pineTall" || p.kind === "birch");
    expect(trees.filter((p) => p.kind === "pine" || p.kind === "pineTall").length).toBeGreaterThan(1000);
    expect(trees.filter((p) => p.kind === "birch").length).toBeGreaterThan(100);
    const fora = trees.filter((p) => sample(f.forest, p.x, p.z) > FOREST_DENSE && !denseTrees(f, p.x, p.z));
    expect(fora.map((p) => `${p.kind} ${p.x.toFixed(1)},${p.z.toFixed(1)}`)).toEqual([]);
    // a árvore morta (6 m, sem copa, 2% de chance) é a única alta que a régua NÃO acompanha: nasce até a 2,2 m da água. Medido: 1 de 88 em máscara de mata
    // fica fora. Seguir a regra dela devolvia a "mata" ao lago e ao largo do Vau (a regra pior que a do resto); o teto registra o furo, pra não crescer
    const mortas = world().props.filter((p) => p.kind === "deadTree" && sample(f.forest, p.x, p.z) > FOREST_DENSE && !denseTrees(f, p.x, p.z));
    expect(mortas.length).toBeLessThanOrEqual(1);
  });

  it("o portal do cume lê a 36 m (a maior distância em que ele lê em print) e os menires altos a 44 m: o alcance da régua é o que se vê, não o que se queria", () => {
    expect(RING_SIGN_RANGE.portal).toBe(36);
    expect(RING_SIGN_RANGE.tall).toBe(44);
    const portal = ringSigns().filter((s) => peakRing().stones.some((p) => p.portal && p.x === s.x && p.z === s.z));
    expect(portal.length).toBeGreaterThan(0);
    for (const s of portal) expect(s.range).toBe(36);
  });
});

/**
 * A régua honesta (rodada 16, Ragnar): `ringSigns` era "meio maquiagem": 16 pedras do mesmo lugar contavam como 16 sinais, então o cume tapava buracos do vale.
 * Três contagens de pontos cegos por faixa de x, nos dois cortes: com tudo, SEM o cume inteiro e só o que paga ou tem nome (com e sem o cume).
 * Metas dele, sem contar nenhuma pedra do cume: ≤ 8 em cada faixa e ≤ 25 no total; no corte "só o que paga ou tem nome", ≤ 10 em cada faixa e ≤ 50 no total.
 */
describe("a régua honesta: pontos cegos SEM o cume (sem maquiagem)", () => {
  const semCume = visibleReport(75, noCume(SIGNS));
  const pagaComCume = PAYING_REPORT;
  const pagaSemCume = visibleReport(75, noCume(PAYING));

  // antes dos 31 achados da rodada 16 (régua do portal a 36 m): sem o cume 5 · 10 · 7 · 1 · 0 · 0 · 6 = 29 e só o que paga, sem o cume, 11 · 24 · 15 · 7 · 3 · 9 · 11 = 80
  it("META ATINGIDA: sem o cume, no máximo 8 pontos cegos em cada faixa e 25 no total (eram 5 · 10 · 7 · 1 · 0 · 0 · 6 = 29; hoje 3 · 1 · 5 · 1 · 0 · 0 · 6 = 16)", () => {
    const b = blindByBand(semCume);
    for (const [i, n] of b.bands.entries()) expect(n, `faixa ${BLIND_BANDS[i].join("..")}`).toBeLessThanOrEqual(8);
    expect(b.total).toBeLessThanOrEqual(25);
    // a trava é o número medido
    expect(b.total).toBeLessThanOrEqual(16);
    const medido = [3, 1, 5, 1, 0, 0, 6];
    b.bands.forEach((n, i) => expect(n, `faixa ${BLIND_BANDS[i].join("..")}`).toBeLessThanOrEqual(medido[i]));
  });

  it("META ATINGIDA: só o que paga ou tem nome, sem o cume, no máximo 10 pontos cegos em cada faixa e 50 no total (eram 11 · 24 · 15 · 7 · 3 · 9 · 11 = 80; hoje 7 · 10 · 9 · 1 · 3 · 5 · 8 = 43)", () => {
    const b = blindByBand(pagaSemCume);
    for (const [i, n] of b.bands.entries()) expect(n, `faixa ${BLIND_BANDS[i].join("..")}`).toBeLessThanOrEqual(10);
    expect(b.total).toBeLessThanOrEqual(50);
    expect(b.total).toBeLessThanOrEqual(43);
    const medido = [7, 10, 9, 1, 3, 5, 8];
    b.bands.forEach((n, i) => expect(n, `faixa ${BLIND_BANDS[i].join("..")}`).toBeLessThanOrEqual(medido[i]));
  });

  it("só o que paga ou tem nome, com o cume: 7 · 4 · 8 · 1 · 3 · 5 · 8 = 36 (eram 11 · 16 · 12 · 7 · 3 · 9 · 11 = 69 com o portal a 36 m)", () => {
    const b = blindByBand(pagaComCume);
    expect(b.total).toBeLessThanOrEqual(36);
    const medido = [7, 4, 8, 1, 3, 5, 8];
    b.bands.forEach((n, i) => expect(n, `faixa ${BLIND_BANDS[i].join("..")}`).toBeLessThanOrEqual(medido[i]));
  });

  it("o cume paga o que sempre pagou e não mais: tirá-lo nunca diminui os cegos, e o corte sem o cume é o mesmo conjunto de sinais menos as pedras", () => {
    expect(noCume(SIGNS)).toHaveLength(SIGNS.length - peakRing().stones.length);
    expect(blindByBand(semCume).total).toBeGreaterThanOrEqual(blindByBand(FULL).total);
    expect(blindByBand(pagaSemCume).total).toBeGreaterThanOrEqual(blindByBand(pagaComCume).total);
  });
});
