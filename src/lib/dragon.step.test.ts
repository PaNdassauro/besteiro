import { describe, expect, it } from "vitest";
import { MOVES, swoopAt } from "./dragon.swoop.testkit";
import { T } from "./tuning";

/**
 * O corpo do dragão não teleporta (crítica da rodada 15, Dário): nenhuma vértebra anda mais de `MAX_STEP` num quadro durante o
 * rasante, nem em planta nem em altura, na grade do `dragon.rim.test.ts` (rodadas 3 a 9, 8 rumos, 2 sementes, 7 jeitos de mover,
 * jogador começando a 0,7, 0,9 e 1,0 do raio). A corrida da cabeça é 0,3 m por quadro.
 *
 * Medido antes: salto em planta de 2,32 m e de 9,7 m em altura num quadro, a 0,7 do raio. A causa NÃO era `pushOutOfRing` (os mesmos
 * números saem com o anel desligado): um rasante lançado de cima do jogador baixava a cabeça 9,7 m num quadro (`glideSwoop`) e as
 * vértebras de trás saltavam atrás dela. Agora a descida é limitada (`SWOOP_DROP_SPEED`) e, perto de uma pedra, a vértebra anda no
 * máximo `RING_BODY_SPEED` (contorna a pedra em vez de pular pro outro lado dela).
 */
const LEVELS = [3, 4, 5, 6, 7, 8, 9];
const SEEDS = [1, 2];
const DIRECTIONS = Array.from({ length: 8 }, (_, k) => k * 0.8);
const STARTS = [0.7, 0.9, 33.5 / 34] as const;
const MAX_STEP = 0.6;

type Tally = { passes: number; maxPlan: number; maxLift: number; worst: string };
const emptyTally = (): Tally => ({ passes: 0, maxPlan: 0, maxLift: 0, worst: "" });

const HALVES = [0, 1] as const;
const LEVEL_HALVES = LEVELS.flatMap((level) => HALVES.map((half) => [level, half] as const));

function tallyLevel(level: number, half: number, fraction: number, into: Tally): void {
  for (const seed of SEEDS) {
    for (const a of DIRECTIONS.filter((_, k) => k % 2 === half)) {
      const px = Math.cos(a) * fraction * T.arenaR;
      const pz = Math.sin(a) * fraction * T.arenaR;
      for (const move of MOVES) {
        const r = swoopAt(level, seed, px, pz, move);
        into.passes++;
        if (Math.max(r.maxPlan, r.maxLift) > Math.max(into.maxPlan, into.maxLift)) into.worst = `rodada ${level} semente ${seed} rumo ${a.toFixed(1)} ${JSON.stringify(move)}`;
        into.maxPlan = Math.max(into.maxPlan, r.maxPlan);
        into.maxLift = Math.max(into.maxLift, r.maxLift);
      }
    }
  }
}

describe.each(STARTS)("nenhuma vértebra anda mais de 0,6 m num quadro no rasante: jogador começando a %f do raio", (fraction) => {
  const tally = emptyTally();
  it.each(LEVEL_HALVES)("rodada %i, rumos %i", (level, half) => {
    tallyLevel(level, half, fraction, tally);
    expect(tally.passes).toBeGreaterThan(0);
  }, 240000);

  it("em planta e em altura, nenhuma vértebra passa de 0,6 m por quadro", () => {
    const msg = `${tally.passes} rasantes, planta máx ${tally.maxPlan.toFixed(2)} m, altura máx ${tally.maxLift.toFixed(2)} m (${tally.worst}); a corrida da cabeça é ${(T.swoopSpeed / 120).toFixed(2)} m`;
    expect(tally.passes, msg).toBe(LEVELS.length * SEEDS.length * DIRECTIONS.length * MOVES.length);
    expect(tally.maxPlan, msg).toBeLessThanOrEqual(MAX_STEP);
    expect(tally.maxLift, msg).toBeLessThanOrEqual(MAX_STEP);
    // a régua não é folgada: o corpo anda, ao menos a corrida da cabeça (senão ela não mediria nada)
    expect(tally.maxPlan, msg).toBeGreaterThan(T.swoopSpeed / 120 * 0.9);
  });
});
