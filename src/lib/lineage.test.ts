import { describe, expect, it } from "vitest";
import { MEDIAN_BOT, PERFECT_BOT } from "./bot";
import { ARRIVAL_FLASKS_SPENT, armorTiers, botDuel, loadoutAt, measureLineage, valleyXp } from "./duelBot";
import { createDragon, damageMult, haste, strongestBlow, tellScale } from "./dragon";
import { createOverworld } from "./overworld";
import { SCALE_DEBT_MAX } from "./rpg/story";
import { T } from "./tuning";
import { baseStats } from "./upgrades";

/**
 * A linhagem de dragões (rodadas 1 a 9), jogada por DOIS bots da arena, uma rodada depois da outra, com o que o
 * besteiro teria na rodada: nível pelo XP de quem fechou o vale, uma vantagem por nível, os 3 reforços de Bram, a
 * Manopla e uma escama por dragão gasta em couraça (menos as perdidas nas derrotas anteriores: cada derrota esperada
 * custa uma escama, ou vira dívida). O besteiro chega como `beginDuel` o recebe de um jogador típico: vida cheia e um
 * frasco a menos que a bolsa (`ARRIVAL_FLASKS_SPENT`). Sementes 1 a 16.
 *  - perfeito (`PERFECT_BOT`): mira e esquiva sem erro. É o TETO: tem de vencer sempre, em todas as rodadas.
 *  - mediano (`MEDIAN_BOT`): reação de 0,25 s, erra 1 esquiva e 1 pulo em 5, erra a mira e o adiantamento, troca de
 *    lado fora do metrônomo (valores em `bot.ts`).
 *
 * Alvos do mediano:
 *  - rodada 1 (o clímax da missão principal): vence ao menos 7 de 8 (14 de 16), a luta dura ao menos 30 s e ele perde
 *    ao menos 25% da vida máxima em média (dano de verdade, não passeio de 6 s);
 *  - a taxa de vitória nunca sobe mais de 1/8 de uma rodada pra seguinte e nunca cai mais de 3/8 (cai aos poucos);
 *  - rodada 9: vence entre 1/8 e 4/8;
 *  - nenhum golpe do dragão tira, sozinho, mais de 60% da vida cheia do besteiro equipado (40% nas rodadas 1 e 2);
 *  - nenhuma luta vencida passa de 150 s.
 */
const SEEDS = Array.from({ length: 16 }, (_, i) => i + 1);
const BASE_XP = valleyXp(createOverworld().combat.actors.map((a) => a.kind));
const ROUNDS = 9;

describe("a linhagem de dragões, rodadas 1 a 9: bot perfeito (o teto) e bot mediano", () => {
  const P = measureLineage(ROUNDS, SEEDS, BASE_XP, PERFECT_BOT);
  const M = measureLineage(ROUNDS, SEEDS, BASE_XP, MEDIAN_BOT);
  const table = [...Array(ROUNDS).keys()]
    .map((i) => `r${i + 1} P ${P[i].wins}/${P[i].n} ${P[i].seconds.toFixed(0)}s ${(P[i].lifeLost * 100).toFixed(0)}% | M ${M[i].wins}/${M[i].n} ${M[i].seconds.toFixed(0)}s ${(M[i].lifeLost * 100).toFixed(0)}%`)
    .join("\n");
  const rate = (i: number): number => M[i].wins / M[i].n;

  it("bot perfeito: vence todas as sementes em todas as rodadas de 1 a 9 (o teto; senão a linhagem é impossível)", () => {
    P.forEach((m, i) => expect(m.wins, `rodada ${i + 1}\n${table}`).toBe(SEEDS.length));
  });

  it("bot mediano, rodada 1: vence ao menos 7 de 8, a luta dura ao menos 30 s e ele perde ao menos 25% da vida máxima", () => {
    expect(rate(0), table).toBeGreaterThanOrEqual(7 / 8);
    expect(M[0].seconds, table).toBeGreaterThanOrEqual(30);
    expect(M[0].lifeLost, table).toBeGreaterThanOrEqual(0.25);
  });

  it("bot mediano: a taxa de vitória não sobe mais de 1/8 de uma rodada pra seguinte e não cai mais de 3/8 (cai aos poucos)", () => {
    for (let i = 1; i < ROUNDS; i++) {
      expect(rate(i) - rate(i - 1), `rodada ${i + 1} sobe demais\n${table}`).toBeLessThanOrEqual(1 / 8 + 1e-9);
      expect(rate(i - 1) - rate(i), `rodada ${i + 1} cai demais\n${table}`).toBeLessThanOrEqual(3 / 8 + 1e-9);
    }
  });

  it("bot mediano, rodada 9: vence entre 1/8 e 4/8 das vezes", () => {
    expect(rate(ROUNDS - 1), table).toBeGreaterThanOrEqual(1 / 8);
    expect(rate(ROUNDS - 1), table).toBeLessThanOrEqual(4 / 8);
  });

  it("nenhuma luta vencida passa de 150 s (os dois bots, rodadas 1 a 9)", () => {
    for (const [name, rows] of [["perfeito", P], ["mediano", M]] as const) {
      rows.forEach((m, i) => expect(m.longestWin, `${name} rodada ${i + 1}\n${table}`).toBeLessThanOrEqual(150));
    }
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

  it("mesma semente, mesmo duelo, pros dois bots (a medida é repetível)", () => {
    const load = loadoutAt(5, BASE_XP);
    for (const skill of [PERFECT_BOT, MEDIAN_BOT]) expect(botDuel(5, 3, load, skill)).toEqual(botDuel(5, 3, load, skill));
  });
});
