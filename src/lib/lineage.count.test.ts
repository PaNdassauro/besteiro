import { beforeEach, describe, expect, it } from "vitest";
import { MEDIAN_BOT } from "./bot";
import { botDuel, loadoutAt, valleyXp } from "./duelBot";
import { createOverworld } from "./overworld";

// Cada teste daqui é uma conta síncrona de dezenas de segundos. Sem devolver a vez ao laço de eventos entre um e
// outro, o worker do vitest não responde ao processo pai por mais de 60 s e a corrida sai com erro mesmo com tudo
// passando ("Timeout calling onTaskUpdate"). Um setTimeout antes de cada teste devolve a vez.
beforeEach(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

/**
 * Evidência POR GOLPE de que esquivar por contagem custa (rodada 15, resposta à crítica de Dário): a meta por vitória
 * ("quem conta perde 4 de 16 duelos a mais") ficou `it.fails` em `lineage.hold.test.ts` (medido 2,5 a 2,75 de 16). Aqui a
 * régua é o rasante: cada golpe é um rasante do duelo (`DuelResult.swoops`), e acertou se o corpo do dragão levou o bot.
 * O bot mediano reage à partida; o contador toca a esquiva `countAfter` s depois do fim do aviso e ignora a espera. Gente
 * não conta igual, então a contagem varia de 0,15 a 0,3 s (quatro valores). 64 sementes por rodada e por bot.
 *
 * Medido (64 sementes, bot mediano, 0,15 / 0,2 / 0,25 / 0,3 s), golpes com espera >= 0,3 s, rodadas 5 a 9 somadas:
 *   quem reage leva 19,5% dos golpes; quem conta, 46,4%, 46,0%, 56,0% e 56,2%: de 2,4 a 2,9 vezes mais.
 * Por rodada o 2x só vale a partir da 5 até a 7 (r8 e r9 ficam em 1,7 a 2,4 conforme a contagem: quem reage
 * também leva mais golpe nas rodadas altas), então a prova é a das cinco rodadas juntas, como o crítico pediu.
 * NÃO medido a favor: a diferença por golpe (quem conta menos quem reage) NÃO cresce da rodada 3 à 9: sobe até a 5 e cai
 * depois (média das quatro contagens: 0,23 na r3, 0,27, 0,33, 0,28, 0,26, 0,21 e 0,21 na r9), porque quem reage também
 * leva mais golpe a cada rodada (15% na r3, 27% na r9) e quem conta já estava perto de 45%. Fica `it.fails` com o número.
 */
const BASE_XP = valleyXp(createOverworld().combat.actors.map((a) => a.kind));
const SEEDS = Array.from({ length: 64 }, (_, i) => i + 1);
const COUNTS = [0.15, 0.2, 0.25, 0.3] as const;
const ROUNDS = [3, 4, 5, 6, 7, 8, 9] as const;
const HOLD_MIN = 0.3;

/** Golpes (rasantes) e acertos de um bot numa rodada, todos e só os com espera >= `HOLD_MIN`. */
type Tally = { swoops: number; hits: number; holdSwoops: number; holdHits: number };
const cache = new Map<string, Tally>();

/** `count` null = esquiva pela partida (reage); um número = esquiva por contagem, tocando `count` s depois do aviso. */
function tally(round: number, count: number | null): Tally {
  const key = `${round}|${count}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const load = loadoutAt(round, BASE_XP);
  const t: Tally = { swoops: 0, hits: 0, holdSwoops: 0, holdHits: 0 };
  for (const seed of SEEDS) {
    const r = botDuel(round, seed, load, MEDIAN_BOT, count === null ? {} : { countAfter: count });
    for (const sw of r.swoops) {
      t.swoops++;
      if (sw.hit) t.hits++;
      if (sw.hold >= HOLD_MIN) {
        t.holdSwoops++;
        if (sw.hit) t.holdHits++;
      }
    }
  }
  cache.set(key, t);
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

/** Quanto mais acertos por golpe (todos os golpes) tem quem conta do que quem reage, rodada a rodada. */
const gapByRound = (count: number): number[] => ROUNDS.map((r) => rate(tally(r, count).hits, tally(r, count).swoops) - rate(tally(r, null).hits, tally(r, null).swoops));

describe("quem esquiva por contagem leva mais golpe, por golpe", () => {
  // cada rodada é um `it` (uns minutos de duelo no total): o resultado fica em cache pros testes de baixo
  it.each(ROUNDS)("mede a rodada %i (quem reage e as quatro contagens)", (round) => {
    for (const c of [null, ...COUNTS]) {
      const t = tally(round, c);
      expect(t.swoops, `rodada ${round} contagem ${c}`).toBeGreaterThan(100);
    }
  }, 240000);

  it.each(COUNTS)("golpes com espera >= 0,3 s, rodadas 5 a 9: quem conta com %f s leva ao menos o dobro dos acertos de quem reage", (count) => {
    const rounds = [5, 6, 7, 8, 9];
    const reacts = holdRate(null, rounds);
    const counts = holdRate(count, rounds);
    const msg = `reage ${(reacts.rate * 100).toFixed(1)}% de ${reacts.swoops} golpes; conta ${(counts.rate * 100).toFixed(1)}% de ${counts.swoops}; razão ${(counts.rate / reacts.rate).toFixed(2)}`;
    // a amostra é grande o bastante pra a razão dizer algo (centenas de golpes com espera, nos dois lados)
    expect(reacts.swoops, msg).toBeGreaterThan(300);
    expect(counts.swoops, msg).toBeGreaterThan(300);
    expect(counts.rate, msg).toBeGreaterThanOrEqual(2 * reacts.rate);
  });

  it("a espera é o que pune a contagem: com espera >= 0,3 s quem conta leva mais golpe do que sem ela (as quatro contagens, rodadas 5 a 9)", () => {
    for (const c of COUNTS) {
      let hits = 0;
      let swoops = 0;
      for (const r of [5, 6, 7, 8, 9]) {
        const t = tally(r, c);
        hits += t.hits - t.holdHits;
        swoops += t.swoops - t.holdSwoops;
      }
      const withHold = holdRate(c, [5, 6, 7, 8, 9]).rate;
      expect(withHold, `contagem ${c}: ${(withHold * 100).toFixed(1)}% com espera contra ${((100 * hits) / swoops).toFixed(1)}% sem`).toBeGreaterThan(rate(hits, swoops));
    }
  });

  // META (não atingida): a diferença por golpe cresce da rodada 3 à 9 sem nunca cair. Medido: não cresce, cai da 5 em diante.
  it.fails("META (não atingida, medido 0,23 na r3, 0,33 na r5 e 0,21 na r9): a diferença por golpe, quem conta menos quem reage, cresce da rodada 3 à 9 sem nunca cair", () => {
    for (const c of COUNTS) {
      const gap = gapByRound(c);
      for (let i = 1; i < gap.length; i++) expect(gap[i], `contagem ${c}, rodadas ${ROUNDS[i - 1]} a ${ROUNDS[i]}: ${gap.map((g) => g.toFixed(2)).join(" ")}`).toBeGreaterThanOrEqual(gap[i - 1]);
    }
  });
});
