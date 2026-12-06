import { describe, expect, it } from "vitest";
import { MEDIAN_BOT } from "./bot";
import { botDuel, loadoutAt, valleyXp } from "./duelBot";
import { createOverworld } from "./overworld";
import { T } from "./tuning";

/**
 * Evidência POR GOLPE de que esquivar por contagem custa (rodadas 15 e 16, respostas à crítica de Dário): a meta por vitória
 * ("quem conta perde 4 de 16 duelos a mais") ficou `it.fails` em `lineage.hold.test.ts` (medido 2,5 a 2,75 de 16). Aqui a
 * régua é o rasante: cada golpe é um rasante do duelo (`DuelResult.swoops`), e acertou se o corpo do dragão levou o bot.
 * O bot mediano reage à partida; o contador toca a esquiva `countAfter` s depois do fim do aviso e ignora a espera. Gente
 * não conta igual, então a contagem varia de 0,15 a 0,3 s (quatro valores). 64 sementes por rodada e por bot.
 *
 * Rodada 16: o crítico retirou a exigência de a diferença CRESCER da rodada 3 à 9 ("métrica ruim": quem reage também leva mais golpe
 * a cada rodada) e pediu o dobro em CADA rodada de 5 a 9, separada, com cada contagem. Com a espera sorteada de 0 a `holdMax` isso falhava
 * nas rodadas 8 e 9 (1,65 a 2,1 vezes, todos os golpes): um terço dos rasantes saía quase sem espera e a contagem os esquivava. Com o piso
 * `T.holdFloor` 0,4 (a espera vai de 0,4 a 1 vez `holdMax`) o mínimo medido é 2,45 vezes (rodada 6, contagem 0,3 s), e nas rodadas 8 e 9
 * de 2,45 a 3,13. A curva da linhagem (`lineage.test.ts`) segue passando.
 *
 * Medido antes do piso (64 sementes, bot mediano, 0,15 / 0,2 / 0,25 / 0,3 s), golpes com espera >= 0,3 s, rodadas 5 a 9 somadas:
 *   quem reage leva 19,5% dos golpes; quem conta, 46,4%, 46,0%, 56,0% e 56,2%: de 2,4 a 2,9 vezes mais.
 */
const BASE_XP = valleyXp(createOverworld().combat.actors.map((a) => a.kind));
const SEEDS = Array.from({ length: 64 }, (_, i) => i + 1);
/** Cada `it` joga uma fatia das sementes (nenhum passa de uns 20 s); o resultado se soma no cache de `tally`. */
const CHUNK = 16;
const CHUNKS = Array.from({ length: SEEDS.length / CHUNK }, (_, i) => i);
const COUNTS = [0.15, 0.2, 0.25, 0.3] as const;
const ROUNDS = [5, 6, 7, 8, 9] as const;
const HOLD_MIN = 0.3;
/** Quantas vezes mais golpes leva quem conta do que quem reage, em cada rodada de 5 a 9, separada. */
const MIN_RATIO = 2;

/** Golpes (rasantes) e acertos de um bot numa rodada, todos e só os com espera >= `HOLD_MIN`; `seeds` é quantas sementes já entraram. */
type Tally = { swoops: number; hits: number; holdSwoops: number; holdHits: number; seeds: number };
const cache = new Map<string, Tally>();

/** A chave do cache: a rodada, o jeito de esquivar e se o dragão esperou (`noHold`: o controle com `T.holdMax` 0, sem espera nenhuma). */
const keyOf = (round: number, count: number | null, noHold = false): string => `${round}|${count}|${noHold ? "sem espera" : "com espera"}`;

/** `count` null = esquiva pela partida (reage); um número = esquiva por contagem, tocando `count` s depois do aviso. */
function tallyChunk(round: number, count: number | null, chunk: number, noHold = false): void {
  const key = keyOf(round, count, noHold);
  const t = cache.get(key) ?? { swoops: 0, hits: 0, holdSwoops: 0, holdHits: 0, seeds: 0 };
  cache.set(key, t);
  const load = loadoutAt(round, BASE_XP);
  const saved = T.holdMax;
  Object.assign(T, { holdMax: noHold ? 0 : saved });
  try {
    for (const seed of SEEDS.slice(chunk * CHUNK, (chunk + 1) * CHUNK)) {
      const r = botDuel(round, seed, load, MEDIAN_BOT, count === null ? {} : { countAfter: count });
      t.seeds++;
      for (const sw of r.swoops) {
        t.swoops++;
        if (sw.hit) t.hits++;
        if (sw.hold >= HOLD_MIN) {
          t.holdSwoops++;
          if (sw.hit) t.holdHits++;
        }
      }
    }
  } finally {
    Object.assign(T, { holdMax: saved });
  }
}

/** O resumo de uma rodada e de um jeito de esquivar, depois que todas as fatias entraram. */
function tally(round: number, count: number | null, noHold = false): Tally {
  const t = cache.get(keyOf(round, count, noHold));
  if (!t || t.seeds !== SEEDS.length) throw new Error(`rodada ${round} contagem ${count}${noHold ? " sem espera" : ""}: ${t?.seeds ?? 0} de ${SEEDS.length} sementes jogadas`);
  return t;
}

const rate = (hits: number, swoops: number): number => (swoops > 0 ? hits / swoops : 0);

/** Taxa de acerto por golpe de um bot nas rodadas dadas, só nos golpes com espera >= `HOLD_MIN`. */
function holdRate(count: number | null, rounds: readonly number[]): { rate: number; swoops: number } {
  let hits = 0;
  let swoops = 0;
  for (const r of rounds) {
    const t = tally(r, count);
    hits += t.holdHits;
    swoops += t.holdSwoops;
  }
  return { rate: rate(hits, swoops), swoops };
}

const pct = (x: number): string => `${(x * 100).toFixed(1)}%`;

describe("quem esquiva por contagem leva mais golpe, por golpe", () => {
  // cada fatia de sementes é um `it` (uns minutos de duelo no total): o resultado fica em cache pros testes de baixo
  const cells = ROUNDS.flatMap((round) => [null, ...COUNTS].flatMap((count) => CHUNKS.map((chunk) => [round, count, chunk] as const)));
  it.each(cells)("joga a rodada %i, esquiva por contagem %s, sementes da fatia %i", (round, count, chunk) => {
    tallyChunk(round, count, chunk);
    expect(cache.get(keyOf(round, count))?.seeds, `rodada ${round} contagem ${count}`).toBeGreaterThan(0);
  }, 240000);

  // o controle: o mesmo contador contra um dragão SEM espera nenhuma (`T.holdMax` 0), nas duas contagens das pontas
  const ABLATION_COUNTS = [0.15, 0.3] as const;
  const controls = ROUNDS.flatMap((round) => ABLATION_COUNTS.flatMap((count) => CHUNKS.map((chunk) => [round, count, chunk] as const)));
  it.each(controls)("controle sem espera: rodada %i, contagem %s, sementes da fatia %i", (round, count, chunk) => {
    tallyChunk(round, count, chunk, true);
    expect(cache.get(keyOf(round, count, true))?.seeds, `rodada ${round} contagem ${count} sem espera`).toBeGreaterThan(0);
  }, 240000);

  it.each(ROUNDS)("rodada %i, separada: quem conta leva ao menos o dobro dos golpes de quem reage, com cada uma das quatro contagens", (round) => {
    const reacts = tally(round, null);
    expect(reacts.swoops, `rodada ${round}: amostra de quem reage`).toBeGreaterThan(100);
    for (const c of COUNTS) {
      const counts = tally(round, c);
      const msg = `rodada ${round}, contagem ${c}: reage ${pct(rate(reacts.hits, reacts.swoops))} de ${reacts.swoops} golpes; conta ${pct(rate(counts.hits, counts.swoops))} de ${counts.swoops}; razão ${(rate(counts.hits, counts.swoops) / rate(reacts.hits, reacts.swoops)).toFixed(2)}`;
      expect(counts.swoops, msg).toBeGreaterThan(100);
      expect(rate(counts.hits, counts.swoops), msg).toBeGreaterThanOrEqual(MIN_RATIO * rate(reacts.hits, reacts.swoops));
    }
  });

  it.each(COUNTS)("golpes com espera >= 0,3 s, rodadas 5 a 9: quem conta com %f s leva ao menos o dobro dos acertos de quem reage", (count) => {
    const reacts = holdRate(null, ROUNDS);
    const counts = holdRate(count, ROUNDS);
    const msg = `reage ${pct(reacts.rate)} de ${reacts.swoops} golpes; conta ${pct(counts.rate)} de ${counts.swoops}; razão ${(counts.rate / reacts.rate).toFixed(2)}`;
    // a amostra é grande o bastante pra a razão dizer algo (centenas de golpes com espera, nos dois lados)
    expect(reacts.swoops, msg).toBeGreaterThan(300);
    expect(counts.swoops, msg).toBeGreaterThan(300);
    expect(counts.rate, msg).toBeGreaterThanOrEqual(MIN_RATIO * reacts.rate);
  });

  it("a espera é o que pune a contagem: contra o mesmo dragão SEM espera, quem conta leva menos golpe (nas duas contagens das pontas, rodadas 5 a 9 somadas)", () => {
    for (const c of ABLATION_COUNTS) {
      const sum = (noHold: boolean): { hits: number; swoops: number } =>
        ROUNDS.reduce((a, r) => ({ hits: a.hits + tally(r, c, noHold).hits, swoops: a.swoops + tally(r, c, noHold).swoops }), { hits: 0, swoops: 0 });
      const withHold = sum(false);
      const without = sum(true);
      expect(rate(withHold.hits, withHold.swoops), `contagem ${c}: ${pct(rate(withHold.hits, withHold.swoops))} com espera contra ${pct(rate(without.hits, without.swoops))} sem`).toBeGreaterThan(rate(without.hits, without.swoops));
    }
  });
});
