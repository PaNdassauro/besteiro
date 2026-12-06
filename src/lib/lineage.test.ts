import { describe, expect, it } from "vitest";
import { MEDIAN_BOT, PERFECT_BOT } from "./bot";
import { botDuel, loadoutAt, measureRound, pressure, valleyXp } from "./duelBot";
import { createDragon, damageMult, haste, strongestBlow, tellScale } from "./dragon";
import { createOverworld } from "./overworld";
import { T } from "./tuning";
import { baseStats } from "./upgrades";

/**
 * A linhagem de dragões, jogada por DOIS bots da arena, com o que o besteiro teria na rodada (nível pelo XP de quem
 * fechou o vale, uma vantagem por nível, os 3 reforços de Bram, a Manopla e uma escama por dragão gasta em couraça).
 * Sementes 1 a 8.
 *  - perfeito (`PERFECT_BOT`): mira e esquiva sem erro. É o TETO: tem de vencer sempre até a rodada 9, senão é impossível.
 *  - mediano (`MEDIAN_BOT`): reage em 0,25 s, erra 1 esquiva em 5 e mira com ~3° de erro (valores declarados em `bot.ts`).
 *
 * Pressão = dano levado ÷ (vida máxima + cura dos frascos). Faixas do mediano (vitórias de 8):
 *  - rodada 2: vence ao menos 7 com folga (pressão até 0,25);
 *  - rodada 5: vence de 4 a 8 e sua (pressão entre 0,30 e 0,80);
 *  - rodada 9: perde parte das vezes sem ser sempre: vence de 1 a 5.
 * E nenhum golpe do dragão tira, sozinho, mais de 60% da vida do besteiro equipado (40% no segundo dragão).
 */
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const BASE_XP = valleyXp(createOverworld().combat.actors.map((a) => a.kind));

describe("a linhagem de dragões: bot perfeito (o teto) e bot mediano", () => {
  const P = { 1: measureRound(1, SEEDS, BASE_XP, PERFECT_BOT), 2: measureRound(2, SEEDS, BASE_XP, PERFECT_BOT), 5: measureRound(5, SEEDS, BASE_XP, PERFECT_BOT), 9: measureRound(9, SEEDS, BASE_XP, PERFECT_BOT) };
  const M = { 2: measureRound(2, SEEDS, BASE_XP, MEDIAN_BOT), 5: measureRound(5, SEEDS, BASE_XP, MEDIAN_BOT), 9: measureRound(9, SEEDS, BASE_XP, MEDIAN_BOT) };
  const note = JSON.stringify({ P, M });

  it("bot perfeito: vence as 8 sementes nas rodadas 1, 2, 5 e 9 (o teto; senão a linhagem é impossível)", () => {
    for (const r of [1, 2, 5, 9] as const) expect(P[r].wins, `rodada ${r} ${note}`).toBe(SEEDS.length);
  });

  it("bot mediano, rodada 2: vence ao menos 7 de 8, com folga (pressão até 0,25)", () => {
    expect(M[2].wins, note).toBeGreaterThanOrEqual(7);
    expect(M[2].pressure, note).toBeLessThanOrEqual(0.25);
  });

  it("bot mediano, rodada 5: vence de 4 a 8 e sua (pressão entre 0,30 e 0,80)", () => {
    expect(M[5].wins, note).toBeGreaterThanOrEqual(4);
    expect(M[5].pressure, note).toBeGreaterThanOrEqual(0.3);
    expect(M[5].pressure, note).toBeLessThanOrEqual(0.8);
  });

  it("bot mediano, rodada 9: perde parte das vezes sem ser sempre (vence de 1 a 5 de 8)", () => {
    expect(M[9].wins, note).toBeGreaterThanOrEqual(1);
    expect(M[9].wins, note).toBeLessThanOrEqual(5);
  });

  it("a pressão do mediano e a duração crescem de rodada em rodada", () => {
    expect(M[2].pressure, note).toBeLessThan(M[5].pressure);
    expect(M[5].pressure, note).toBeLessThan(M[9].pressure);
    expect(M[2].seconds, note).toBeLessThan(M[9].seconds);
  });

  it("nenhum golpe do dragão mata de uma vez: de 1 a 9, o maior golpe tira no máximo 60% da vida do besteiro equipado (40% no segundo dragão)", () => {
    for (let round = 1; round <= 9; round++) {
      const load = loadoutAt(round, BASE_XP);
      const blow = Math.round(strongestBlow(createDragon(round)) * load.dmgTaken);
      const cap = round === 2 ? 0.4 : 0.6;
      expect(blow / load.stats.maxHp, `rodada ${round}: golpe ${blow} de ${load.stats.maxHp}`).toBeLessThanOrEqual(cap);
    }
    // sem vantagem nem couraça (vida 100, dano inteiro) o primeiro e o segundo ainda não matam num golpe, nem tiram mais de 40%
    for (const round of [1, 2]) expect(strongestBlow(createDragon(round)) / baseStats().maxHp, `rodada ${round}`).toBeLessThanOrEqual(0.4);
  });

  it("e na prática: o maior golpe visto no duelo do mediano (rodadas 2, 5 e 9) respeita o mesmo teto", () => {
    for (const round of [2, 5, 9]) {
      const load = loadoutAt(round, BASE_XP);
      for (const seed of SEEDS) {
        const r = botDuel(round, seed, load, MEDIAN_BOT);
        expect(r.maxHit / load.stats.maxHp, `rodada ${round} semente ${seed}`).toBeLessThanOrEqual(round === 2 ? 0.4 : 0.6);
      }
    }
  });

  it("o primeiro dragão não mudou: 520 de vida, dano, pressa e aviso inteiros (as rodadas novas só valem do segundo em diante)", () => {
    const d = createDragon(1);
    expect(d.maxHp).toBe(T.dragonHp);
    expect(damageMult(d)).toBe(1);
    expect(haste(d)).toBe(1);
    expect(tellScale(d)).toBe(1);
    expect(tellScale(createDragon(9))).toBeGreaterThanOrEqual(T.minTell); // o aviso nunca some: mínimo legível
  });

  it("o equipamento da rodada vem da regra: mais couraça (dano menor) e vida adiante", () => {
    const a = loadoutAt(2, BASE_XP);
    const b = loadoutAt(9, BASE_XP);
    expect(b.dmgTaken).toBeLessThan(a.dmgTaken);
    expect(b.dmgTaken).toBeGreaterThan(0.5);
    expect(b.stats.maxHp).toBeGreaterThanOrEqual(a.stats.maxHp);
  });

  it("mesma semente, mesmo duelo, pros dois bots (a medida é repetível)", () => {
    const load = loadoutAt(5, BASE_XP);
    for (const skill of [PERFECT_BOT, MEDIAN_BOT]) {
      const x = botDuel(5, 3, load, skill);
      expect(x).toEqual(botDuel(5, 3, load, skill));
      expect(pressure(x, load)).toBe(pressure(botDuel(5, 3, load, skill), load));
    }
  });
});
