import { describe, expect, it } from "vitest";
import { dodgeMissFor, MEDIAN_BOT, PERFECT_BOT, SLOW_BOT, TELL_SENSE } from "./bot";
import { ARRIVAL_FLASKS_SPENT, armorTiers, botDuel, loadoutAt, mainOnlyLoad, MAIN_ONLY_XP, measureLoad, measureRound, type RoundStats, valleyXp } from "./duelBot";
import { createDragon, damageMult, haste, strongestBlow, tellScale } from "./dragon";
import { createOverworld } from "./overworld";
import { duelBoltDamage, PEDRA_BOLT_BONUS, SCALE_DEBT_MAX } from "./rpg/story";
import { T } from "./tuning";
import { baseStats } from "./upgrades";

/**
 * A linhagem de dragões (rodadas 1 a 9), jogada por TRÊS bots da arena, uma rodada depois da outra, com o que o
 * besteiro teria na rodada: nível pelo XP de quem fechou o vale, uma vantagem por nível, os 3 reforços de Bram, a
 * Manopla e uma escama por dragão gasta em couraça (menos as perdidas nas derrotas anteriores: cada derrota esperada
 * custa uma escama, ou vira dívida). O besteiro chega como `beginDuel` o recebe de um jogador típico: vida cheia e um
 * frasco a menos que a bolsa (`ARRIVAL_FLASKS_SPENT`). Sementes 1 a 16.
 *  - perfeito (`PERFECT_BOT`): mira e esquiva sem erro. É o TETO: tem de vencer sempre, em todas as rodadas.
 *  - mediano (`MEDIAN_BOT`): reação de 0,25 s, erra 1 esquiva e 1 pulo em 5, erra a mira e o adiantamento, troca de
 *    lado fora do metrônomo (valores em `bot.ts`).
 *  - lento (`SLOW_BOT`): os mesmos erros, reação de 0,4 s.
 *
 * Alvos (mediano e lento, perfil "vale fechado"):
 *  - rodada 1 (o clímax da missão principal): o mediano vence ao menos 14 de 16 e o lento ao menos 12 de 16; a luta
 *    do mediano dura ao menos 30 s e ele perde ao menos 25% da vida máxima em média (dano de verdade, não passeio);
 *  - a taxa de vitória cai aos poucos: a do mediano é não crescente, com folga de +1 vitória entre vizinhas (ruído de
 *    16 sementes), e nunca cai mais de 6/16 de uma vez; a do lento, +2 de folga. O erro de esquiva cresce quando o aviso
 *    do dragão encolhe abaixo da reação do bot (`dodgeMissFor`), então o lento sente o aviso curto das rodadas finais;
 *  - rodada 9: o mediano vence entre 1/16 e 8/16 e o lento ao menos 2/16;
 *  - nenhum golpe do dragão tira, sozinho, mais de 60% da vida cheia do besteiro equipado (40% nas rodadas 1 e 2);
 *  - nenhuma luta vencida passa de 150 s.
 *
 * Perfil "só a missão principal" (`mainOnlyLoad`, rodada 1): o perfeito vence sempre, o mediano vence entre 8 e 13 de 16
 * e nenhuma luta vencida passa de 110 s.
 */
const SEEDS = Array.from({ length: 16 }, (_, i) => i + 1);
const BASE_XP = valleyXp(createOverworld().combat.actors.map((a) => a.kind));
const ROUNDS = 9;

describe("a linhagem de dragões, rodadas 1 a 9: bot perfeito (o teto), bot mediano e bot lento", () => {
  // Cada medida é um `it` (uma rodada de um bot, 16 sementes: uns segundos), não uma conta de minutos na hora de coletar os testes; as
  // asserções de baixo leem o que as medidas guardaram. A conta é a de `measureLineage` (cada derrota esperada vira escama perdida nas rodadas seguintes).
  const P: RoundStats[] = [];
  const M: RoundStats[] = [];
  const S: RoundStats[] = [];
  const BOTS = [["perfeito", PERFECT_BOT, P], ["mediano", MEDIAN_BOT, M], ["lento", SLOW_BOT, S]] as const;
  const deaths = new Map<string, number>(BOTS.map(([name]) => [name, 0]));
  const MAIN = mainOnlyLoad();
  const MAIN_ROWS: RoundStats[] = [];
  const MAIN_BOTS = [PERFECT_BOT, MEDIAN_BOT, SLOW_BOT] as const;
  const cells = BOTS.flatMap(([name]) => Array.from({ length: ROUNDS }, (_, i) => [name, i + 1] as const));
  it.each(cells)("mede a linhagem: bot %s, rodada %i", (name, round) => {
    const bot = BOTS.find(([n]) => n === name);
    if (!bot) throw new Error(name);
    const [, skill, rows] = bot;
    const m = measureRound(round, SEEDS, BASE_XP, skill, deaths.get(name) ?? 0);
    rows.push(m);
    const p = m.wins / m.n;
    deaths.set(name, (deaths.get(name) ?? 0) + (p > 0 ? (1 - p) / p : SCALE_DEBT_MAX));
    expect(rows).toHaveLength(round);
  }, 240000);
  it.each([0, 1, 2])("mede o perfil só a missão principal, rodada 1: bot %i (perfeito, mediano, lento)", (i) => {
    MAIN_ROWS.push(measureLoad(1, SEEDS, MAIN, MAIN_BOTS[i]));
    expect(MAIN_ROWS).toHaveLength(i + 1);
  }, 240000);
  const [MAIN_P, MAIN_M, MAIN_S] = [0, 1, 2].map((i) => ({ get v(): RoundStats { return MAIN_ROWS[i]; } }));
  const cell = (m: RoundStats): string => `${m.wins}/${m.n} ${m.seconds.toFixed(0)}s ${(m.lifeLost * 100).toFixed(0)}%`;
  const table = (): string =>
    [...Array(ROUNDS).keys()].map((i) => `r${i + 1} P ${cell(P[i])} | M ${cell(M[i])} | S ${cell(S[i])}`).join("\n") +
    `\nsó a missão principal, r1: P ${cell(MAIN_P.v)} (maior vitória ${MAIN_P.v.longestWin.toFixed(0)}s) | M ${cell(MAIN_M.v)} (${MAIN_M.v.longestWin.toFixed(0)}s) | S ${cell(MAIN_S.v)} (${MAIN_S.v.longestWin.toFixed(0)}s)`;
  const rates = (rows: readonly RoundStats[]): number[] => rows.map((m) => m.wins);

  it("bot perfeito: vence todas as sementes em todas as rodadas de 1 a 9 (o teto; senão a linhagem é impossível)", () => {
    P.forEach((m, i) => expect(m.wins, `rodada ${i + 1}\n${table()}`).toBe(SEEDS.length));
  });

  it("bot mediano, rodada 1: vence ao menos 14 de 16, a luta dura ao menos 30 s e ele perde ao menos 25% da vida máxima", () => {
    expect(M[0].wins, table()).toBeGreaterThanOrEqual(14);
    expect(M[0].seconds, table()).toBeGreaterThanOrEqual(30);
    expect(M[0].lifeLost, table()).toBeGreaterThanOrEqual(0.25);
  });

  it("bot lento (reação 0,4 s), rodada 1: vence ao menos 12 de 16", () => {
    expect(S[0].wins, table()).toBeGreaterThanOrEqual(12);
  });

  it("mediano: a sequência de vitórias é não crescente da rodada 1 à 9, com folga de no máximo +1 vitória entre vizinhas (ruído de 16 sementes), e não cai mais de 6/16 de uma vez", () => {
    const w = rates(M);
    for (let i = 1; i < ROUNDS; i++) {
      expect(w[i] - w[i - 1], `rodada ${i + 1} sobe mais que o ruído\n${table()}`).toBeLessThanOrEqual(1);
      expect(w[i - 1] - w[i], `rodada ${i + 1} cai demais\n${table()}`).toBeLessThanOrEqual(6);
    }
  });

  it("lento: cai aos poucos (sobe no máximo 2 e cai no máximo 6 entre rodadas vizinhas)", () => {
    const w = rates(S);
    for (let i = 1; i < ROUNDS; i++) {
      expect(w[i] - w[i - 1], `rodada ${i + 1} sobe demais\n${table()}`).toBeLessThanOrEqual(2);
      expect(w[i - 1] - w[i], `rodada ${i + 1} cai demais\n${table()}`).toBeLessThanOrEqual(6);
    }
  });

  it("o erro de esquiva sente o aviso: com aviso curto (menor que a reação + `TELL_SENSE.margin`) o lento erra mais que o mediano; com aviso longo os dois erram igual", () => {
    expect(dodgeMissFor(MEDIAN_BOT, 0.8)).toBe(MEDIAN_BOT.dodgeMiss);
    expect(dodgeMissFor(SLOW_BOT, 0.8)).toBe(SLOW_BOT.dodgeMiss);
    expect(dodgeMissFor(SLOW_BOT, 0.5)).toBeGreaterThan(dodgeMissFor(MEDIAN_BOT, 0.5));
    expect(dodgeMissFor(SLOW_BOT, 0.55)).toBeGreaterThan(dodgeMissFor(SLOW_BOT, 0.58)); // quanto mais curto, mais erra (antes do teto)
    expect(dodgeMissFor(SLOW_BOT, 0)).toBe(TELL_SENSE.cap); // com teto
    expect(dodgeMissFor(PERFECT_BOT, 0.8)).toBe(0); // (o perfeito nem passa por aqui: `makeBot` devolve o `botInput`)
  });

  it("ablação do erro de esquiva: mesmo bot, mesmo resto, esquiva perfeita (0% de erro) contra 60% de erro, rodada 9: a taxa de vitória cai ao menos 4 em 16", () => {
    const perfect = measureRound(9, SEEDS, BASE_XP, { ...MEDIAN_BOT, dodgeMiss: 0 });
    const sloppy = measureRound(9, SEEDS, BASE_XP, { ...MEDIAN_BOT, dodgeMiss: 0.6 });
    expect(perfect.wins - sloppy.wins, `esquiva perfeita ${perfect.wins}/16, 60% de erro ${sloppy.wins}/16\n${table()}`).toBeGreaterThanOrEqual(4);
  });

  // O aviso passou a pesar (rodada 11). Antes o rasante NUNCA acertava ninguém, nem quem ficava parado (a âncora ficava em
  // y=2 e a cabeça passava 6 m acima do jogador), então o aviso só entrava pelo termo de `dodgeMissFor`: com 64 sementes
  // o mediano vencia 136 e o lento 132. Com a descida em reta até a altura do jogador e a mira que corrige nos 40%
  // iniciais do voo (`dragon.ts`), e `roundDamage` 0,26 → 0,23, `roundHaste` 0,35 → 0,25 e `roundTell` 0,05 → 0,03
  // (`tools/calibra-dragao.ts`): mediano 155, lento 105 de 192. Rodada 12: espera variável depois do aviso (`holdMax`) e sopro
  // que antecipa só `fireLead` 0,2 do passo, com `roundHaste` 0,25 → 0,33: mediano 155, lento 109 de 192. Sementes 1 a 64 fixas, rodadas 7 a 9.
  // uma medida por `it` (64 duelos de um bot numa rodada: uns 10 s), o total fica no cache de baixo
  const SEEDS64 = Array.from({ length: 64 }, (_, i) => i + 1);
  const shortTell = new Map<string, number>();
  const shortCells = [7, 8, 9].flatMap((round) => ["mediano", "lento"].map((bot) => [round, bot] as const));
  it.each(shortCells)("aviso curto: mede a rodada %i, bot %s, sementes 1 a 64", (round, bot) => {
    shortTell.set(`${round}|${bot}`, measureRound(round, SEEDS64, BASE_XP, bot === "lento" ? SLOW_BOT : MEDIAN_BOT).wins);
    expect(shortTell.size).toBeGreaterThan(0);
  }, 240000);

  it("aviso curto: com 64 sementes fixas (1 a 64) nas rodadas 7 a 9, o lento vence ao menos 8 duelos a menos que o mediano", () => {
    const sum = (bot: string): number => [7, 8, 9].reduce((a, round) => a + (shortTell.get(`${round}|${bot}`) ?? 0), 0);
    expect(sum("lento"), `mediano ${sum("mediano")}/192, lento ${sum("lento")}/192`).toBeLessThanOrEqual(sum("mediano") - 8);
  });

  it("na rodada 9 o lento ainda vence ao menos 2 de 16", () => {
    expect(S[ROUNDS - 1].wins, table()).toBeGreaterThanOrEqual(2);
  });

  it("nenhuma luta vencida passa de 150 s (os três bots, rodadas 1 a 9)", () => {
    for (const [name, rows] of [["perfeito", P], ["mediano", M], ["lento", S]] as const) {
      rows.forEach((m, i) => expect(m.longestWin, `${name} rodada ${i + 1}\n${table()}`).toBeLessThanOrEqual(150));
    }
  });

  it("regra: a Pedra acordada soma 8 ao virote no duelo, por cima das vantagens e dos reforços de Bram (cada reforço continua valendo)", () => {
    expect(PEDRA_BOLT_BONUS).toBe(8);
    expect(duelBoltDamage(12, 0, true)).toBe(20); // besteiro de base, sem reforço
    expect(duelBoltDamage(12, 12, true)).toBe(32); // com os três reforços de Bram
    expect(duelBoltDamage(12, 0, false)).toBe(12); // sem a Pedra entregue, nada muda
    // cada reforço de Bram segue valendo o mesmo com ou sem a Pedra
    for (let n = 1; n <= 3; n++) expect(duelBoltDamage(12, 4 * n, true) - duelBoltDamage(12, 4 * (n - 1), true)).toBe(4);
    const closed = loadoutAt(1, BASE_XP);
    expect(duelBoltDamage(closed.stats.boltDamage, closed.boltBonus, true)).toBe(closed.stats.boltDamage + closed.boltBonus + 8);
  });

  it("perfil só a missão principal (sem Bram, sem Manopla, com a Pedra): perfeito vence 16/16, mediano vence entre 8 e 13 de 16, nenhuma vitória passa de 110 s", () => {
    expect(MAIN.boltBonus).toBe(0);
    expect(MAIN.dmgTaken).toBe(1);
    expect(MAIN.pedra).toBe(true);
    expect(MAIN_P.v.wins, table()).toBe(SEEDS.length);
    expect(MAIN_M.v.wins, table()).toBeGreaterThanOrEqual(8);
    expect(MAIN_M.v.wins, table()).toBeLessThanOrEqual(13);
    for (const m of [MAIN_P.v, MAIN_M.v, MAIN_S.v]) expect(m.longestWin, table()).toBeLessThanOrEqual(110);
    // e é mais difícil que o vale fechado, que segue com luta de verdade
    expect(MAIN_M.v.wins, table()).toBeLessThan(M[0].wins);
    expect(MAIN_M.v.seconds, table()).toBeGreaterThan(M[0].seconds);
    expect(MAIN_ONLY_XP, table()).toBeLessThan(BASE_XP);
  });

  it("nenhum golpe do dragão mata de uma vez: de 1 a 9, o maior golpe tira no máximo 60% da vida cheia do besteiro equipado (40% nas rodadas 1 e 2)", () => {
    for (let round = 1; round <= ROUNDS; round++) {
      const load = loadoutAt(round, BASE_XP);
      const blow = Math.round(strongestBlow(createDragon(round)) * load.dmgTaken);
      const cap = round <= 2 ? 0.4 : 0.6;
      expect(blow / load.stats.maxHp, `rodada ${round}: golpe ${blow} de ${load.stats.maxHp}`).toBeLessThanOrEqual(cap);
    }
    // sem vantagem nem couraça (vida 100, dano inteiro) as rodadas 1 e 2 também não tiram mais de 40%
    for (const round of [1, 2]) expect(strongestBlow(createDragon(round)) / baseStats().maxHp, `rodada ${round}`).toBeLessThanOrEqual(0.4);
  });

  it("e na prática: o maior golpe visto no duelo do mediano respeita o mesmo teto", () => {
    for (let round = 1; round <= ROUNDS; round++) {
      const load = loadoutAt(round, BASE_XP, { deaths: Math.round(M[round - 1].deathsBefore) });
      for (const seed of SEEDS.slice(0, 6)) {
        const r = botDuel(round, seed, load, MEDIAN_BOT);
        expect(r.maxHit / load.stats.maxHp, `rodada ${round} semente ${seed}`).toBeLessThanOrEqual(round <= 2 ? 0.4 : 0.6);
      }
    }
  });

  it("o primeiro dragão é o da tabela (vida-base, dano, pressa e aviso inteiros) e o aviso nunca some", () => {
    const d = createDragon(1);
    expect(d.maxHp).toBe(T.dragonHp);
    expect(damageMult(d)).toBe(1);
    expect(haste(d)).toBe(1);
    expect(tellScale(d)).toBe(1);
    expect(tellScale(createDragon(ROUNDS))).toBeGreaterThanOrEqual(T.minTell);
    expect(T.minTell).toBeGreaterThanOrEqual(0.75);
    // a dificuldade das rodadas seguintes vem mais de pressa e aviso do que de vida
    const lifeGrowth = createDragon(ROUNDS).maxHp / d.maxHp;
    expect(lifeGrowth).toBeLessThan(haste(createDragon(ROUNDS)));
  });

  it("a escama perdida entra na conta do equipamento: cada derrota esperada tira uma escama (ou vira dívida) e a couraça atrasa", () => {
    expect(armorTiers(9)).toBe(3);
    expect(armorTiers(9, 1)).toBe(2); // 8 escamas: 2 + 3, falta pra terceira (4)
    expect(armorTiers(5, 0)).toBe(2);
    expect(armorTiers(5, 4)).toBe(0);
    expect(armorTiers(2, 5)).toBe(0); // dívida: o que deve não compra camada
    expect(armorTiers(0, 99)).toBe(0); // e a dívida tem teto
    expect(armorTiers(3, SCALE_DEBT_MAX + 3)).toBe(0);
    const clean = loadoutAt(6, BASE_XP);
    const unlucky = loadoutAt(6, BASE_XP, { deaths: 3 });
    expect(unlucky.dmgTaken).toBeGreaterThan(clean.dmgTaken);
  });

  it("o besteiro chega ao duelo como um jogador típico: vida cheia e um frasco a menos que a bolsa", () => {
    const l = loadoutAt(1, BASE_XP);
    expect(ARRIVAL_FLASKS_SPENT).toBe(1);
    expect(l.flasks).toBe(l.stats.maxFlasks - ARRIVAL_FLASKS_SPENT);
  });

  it("mesma semente, mesmo duelo, pros três bots (a medida é repetível)", () => {
    const load = loadoutAt(5, BASE_XP);
    for (const skill of [PERFECT_BOT, MEDIAN_BOT, SLOW_BOT]) expect(botDuel(5, 3, load, skill)).toEqual(botDuel(5, 3, load, skill));
  });
});
