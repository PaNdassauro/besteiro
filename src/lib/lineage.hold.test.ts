import { afterEach, describe, expect, it } from "vitest";
import { MEDIAN_BOT, SLOW_BOT, TELL_SENSE } from "./bot";
import { holdMaxFor } from "./dragon";
import { botDuel, DUEL_DAMAGE_BUDGET, loadoutAt, measureRound, valleyXp } from "./duelBot";
import { createOverworld } from "./overworld";
import { T } from "./tuning";

/**
 * Provas da rodada 12 sobre a ESPERA VARIÁVEL depois do aviso (`holdMaxFor`, evento `snap`), o fogo evitável andando e o
 * desacoplamento da economia. Separado de `lineage.test.ts` (que mede a linhagem inteira) pra rodar em paralelo.
 */
const BASE_XP = valleyXp(createOverworld().combat.actors.map((a) => a.kind));
const seedsOf = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);
const holdMax = T.holdMax;
const slope = TELL_SENSE.slope;
const sense = TELL_SENSE as { slope: number };

afterEach(() => {
  Object.assign(T, { holdMax }); // os testes que mexem na espera ou no sentido do aviso devolvem o valor
  sense.slope = slope;
});

describe("a espera depois do aviso não vira alvo grátis (A3)", () => {
  // Cada medida é um `it` (uma rodada com e sem espera, 24 sementes: uns segundos); o teste de baixo soma o que elas guardaram.
  type Sum = { seconds: number; head: number; holdHead: number; longest: number; n: number };
  const sums = new Map<number, Sum>();
  const cells = [0, holdMax].flatMap((hold) => [7, 8, 9].map((round) => [hold, round] as const));
  it.each(cells)("mede com espera máxima %f s, rodada %i (bot mediano, 24 sementes)", (hold, round) => {
    Object.assign(T, { holdMax: hold });
    const load = loadoutAt(round, BASE_XP);
    const sum = sums.get(hold) ?? { seconds: 0, head: 0, holdHead: 0, longest: 0, n: 0 };
    sums.set(hold, sum);
    for (const seed of seedsOf(24)) {
      const r = botDuel(round, seed, load, MEDIAN_BOT);
      sum.seconds += r.seconds;
      sum.head += r.headDamage;
      sum.holdHead += r.holdHeadDamage;
      if (r.won) sum.longest = Math.max(sum.longest, r.seconds);
      sum.n++;
    }
    expect(sum.n).toBeGreaterThan(0);
  }, 240000);

  it("rodadas 7 a 9, bot mediano, 24 sementes: com a espera a luta dura no máximo 10% a mais e só ~5% do dano na cabeça cai com o dragão parado", () => {
    const mean = (hold: number): { seconds: number; head: number; holdHead: number; longest: number } => {
      const x = sums.get(hold);
      if (!x) throw new Error(`sem medida pra espera ${hold}`);
      return { seconds: x.seconds / x.n, head: x.head / x.n, holdHead: x.holdHead / x.n, longest: x.longest };
    };
    const before = mean(0); // sem espera (o dragão de antes)
    const after = mean(holdMax);
    const msg = `antes ${before.seconds.toFixed(1)}s cabeça ${before.head.toFixed(0)}; depois ${after.seconds.toFixed(1)}s cabeça ${after.head.toFixed(0)}, na espera ${after.holdHead.toFixed(0)}`;
    expect(before.holdHead, "sem espera nada cai na espera").toBe(0);
    expect(after.seconds, msg).toBeLessThanOrEqual(before.seconds * 1.1);
    expect(after.holdHead / after.head, msg).toBeLessThan(0.05);
    expect(after.longest, msg).toBeLessThanOrEqual(150);
  });
});

describe("o bot esquiva pela partida, não pela contagem (A2)", () => {
  // Medido (64 sementes, bot mediano, `holdRamp` 4): reagir à partida 59 e 43 vitórias nas rodadas 8 e 9; esquivar por
  // contagem 49 e 32. Ou seja, o contador perde 10 e 11 duelos a mais de 64 (2,5 e 2,75 de 16). Com `holdRamp` 8 (antes) eram 10 e 11 também:
  // a espera de 0,6 s já estava inteira na rodada 9, e subi-la (`holdMax` 0,8 e 1,0, medido na calibragem da rodada 14) quebra a
  // linhagem (o dano das rodadas 1 a 3 cai de 322 e o lento deixa de cair de forma contínua) sem abrir a distância de forma estável.
  // uma medida por `it` (64 duelos de um jeito de esquivar numa rodada: uns 10 s); o resto lê o cache
  const SEEDS64 = seedsOf(64);
  const wins = new Map<string, number>();
  const gapCells = [8, 9].flatMap((round) => [null, 0.2].map((count) => [round, count] as const));
  it.each(gapCells)("mede a rodada %i, esquiva por contagem %s, 64 sementes", (round, count) => {
    wins.set(`${round}|${count}`, (count === null ? measureRound(round, SEEDS64, BASE_XP, MEDIAN_BOT) : measureRound(round, SEEDS64, BASE_XP, MEDIAN_BOT, 0, { countAfter: count })).wins);
    expect(wins.size).toBeGreaterThan(0);
  }, 240000);
  const gapOf = (round: number): number => (wins.get(`${round}|null`) ?? 0) - (wins.get(`${round}|0.2`) ?? 0);

  it("a espera já existe nas rodadas 3 a 5: 0 na primeira (honesta com quem nunca jogou), cresce e chega ao máximo na 5", () => {
    expect(holdMaxFor(1)).toBe(0);
    expect(holdMaxFor(3)).toBeGreaterThanOrEqual(0.25);
    expect(holdMaxFor(5)).toBeCloseTo(T.holdMax, 9);
  });

  it("rodadas 8 e 9, 64 sementes: o mediano que esquiva por contagem (um toque 0,2 s depois do aviso) vence ao menos 18 duelos a menos que o que reage à partida (os dois, somados)", () => {
    const gap = gapOf(8) + gapOf(9);
    expect(gap, `o contador perde ${gap} a mais de 128`).toBeGreaterThanOrEqual(18);
  });

  // A evidência POR GOLPE que o crítico aceitou no lugar desta meta (quem conta leva >= 2x os acertos de quem reage, nos golpes com espera
  // >= 0,3 s, com a contagem de 0,15 a 0,3 s) está em `lineage.count.test.ts`; a meta por vitória, abaixo, continua como estava.
  // A META era 4 de 16 por rodada (16 de 64, em cada uma das duas). Até a rodada 16 NÃO era atingida (medido 10 e 11) e ficava
  // como `it.fails`. Com a recalibragem da rodada 17 (`roundHaste`, `roundDamage`, `roundTell`, `PERK`) o medido é 16 e 24 de 64:
  // a meta virou o piso, como o comentário antigo prometia. A rodada 8 fecha SEM folga (16 de 16).
  it("META: o contador perde ao menos 4 de 16 (16 de 64) a mais em CADA uma das rodadas 8 e 9", () => {
    expect(gapOf(8)).toBeGreaterThanOrEqual(16);
    expect(gapOf(9)).toBeGreaterThanOrEqual(16);
  });
});

describe("quem pune o lento é a física do aviso, não a fórmula do erro (A7)", () => {
  // Medido (64 sementes, rodadas 7 a 9): com `TELL_SENSE.slope` 4, mediano 155 e lento 109 de 192; com 0, mediano 163 e lento 129.
  // Uma medida por `it` (64 duelos de um bot numa rodada); o `afterEach` de cima devolve o `slope`.
  const wins = new Map<string, number>();
  const cells = [7, 8, 9].flatMap((round) => ["mediano", "lento"].map((bot) => [round, bot] as const));
  it.each(cells)("com `TELL_SENSE.slope = 0`: mede a rodada %i, bot %s, 64 sementes", (round, bot) => {
    sense.slope = 0;
    wins.set(`${round}|${bot}`, measureRound(round, seedsOf(64), BASE_XP, bot === "lento" ? SLOW_BOT : MEDIAN_BOT).wins);
    expect(wins.size).toBeGreaterThan(0);
  }, 240000);

  it("com `TELL_SENSE.slope = 0` o lento (reação 0,4 s) ainda vence ao menos 20 duelos a menos que o mediano em 192", () => {
    const sum = (bot: string): number => [7, 8, 9].reduce((a, round) => a + (wins.get(`${round}|${bot}`) ?? 0), 0);
    expect(sum("mediano") - sum("lento"), `mediano ${sum("mediano")}/192, lento ${sum("lento")}/192`).toBeGreaterThanOrEqual(20);
  });
});

describe("o dano dos duelos 1 a 3: o fogo não é enfeite e a economia tem um orçamento fixo (A4, B)", () => {
  const seeds = seedsOf(32);
  const perRound = [1, 2, 3].map((round) => {
    const load = loadoutAt(round, BASE_XP);
    const damage = seeds.reduce((a, seed) => a + botDuel(round, seed, load, MEDIAN_BOT).damage, 0) / seeds.length;
    return { damage, life: damage / load.stats.maxHp };
  });
  // Medido (32 sementes): 61, 106 e 162 de dano = 47%, 82% e 124% da vida; antes do fogo evitável andando, 48%, 75% e 123%.
  it("o mediano perde ao menos 30%, 60% e 90% da vida máxima nas rodadas 1, 2 e 3 (o fogo evitável andando não deixou o começo trivial)", () => {
    const msg = perRound.map((r, i) => `r${i + 1} ${(r.life * 100).toFixed(0)}%`).join(", ");
    expect(perRound[0].life, msg).toBeGreaterThanOrEqual(0.3);
    expect(perRound[1].life, msg).toBeGreaterThanOrEqual(0.6);
    expect(perRound[2].life, msg).toBeGreaterThanOrEqual(0.9);
  });

  it("o dano do mediano nas rodadas 1 a 3 fica na faixa do orçamento de `economy.test.ts` (330, mais ou menos 10%)", () => {
    const total = perRound.reduce((a, r) => a + r.damage, 0);
    expect(total, `medido ${total.toFixed(1)}, orçamento ${DUEL_DAMAGE_BUDGET}`).toBeGreaterThanOrEqual(DUEL_DAMAGE_BUDGET * 0.9);
    expect(total, `medido ${total.toFixed(1)}, orçamento ${DUEL_DAMAGE_BUDGET}`).toBeLessThanOrEqual(DUEL_DAMAGE_BUDGET * 1.1);
  });
});
