import { beforeEach, describe, expect, it } from "vitest";
import { MOVES, swoopAt, withoutRing } from "./dragon.swoop.testkit";
import { T } from "./tuning";

// Cada teste daqui é uma conta síncrona de dezenas de segundos. Sem devolver a vez ao laço de eventos entre um e
// outro, o worker do vitest não responde ao processo pai por mais de 60 s e a corrida sai com erro mesmo com tudo
// passando ("Timeout calling onTaskUpdate"). Um setTimeout antes de cada teste devolve a vez.
beforeEach(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

/**
 * A borda da arena não pode ser abrigo (crítica da rodada 14, Dário). Antes, o rasante subia a 12 m ao passar do raio da
 * arena, e o corpo que já estava além do raio (colado no jogador na borda) subia junto: perdia 7% dos golpes com o jogador
 * a 0,7 do raio, 9% a 0,9 e 17% na borda, e uma vértebra saltava até 6 m num quadro ao cruzar 34,3 m. Agora o dragão DESVIA
 * das pedras em planta (cabeça e corpo, sem subir), então o corpo continua passando por onde o jogador está.
 *
 * A grade é a do crítico: rodadas 3 a 9, 8 rumos, 2 sementes, 7 jeitos de mover, jogador começando a 0,7, 0,9 e 1,0 (33,5 m)
 * do raio. Perdido = golpe que o mesmo rasante, sem o anel, dava, e com o anel não dá.
 *
 * Medido (784 rasantes por largada): a 0,7 do raio 12 de 630 golpes perdidos (1,9%, todos o mesmo rumo (2,4 rad, entre duas pedras) e a
 * mesma esquiva tardia, em 6 rodadas e 2 sementes), a 0,9 nenhum de 534 (e 16 golpes que antes não havia), na borda (33,5 m) nenhum de
 * 552; a maior subida de uma vértebra num quadro foi 0,44 m. Antes: 7,0%, 9,4% e 17,2% perdidos e saltos de 7 m num quadro.
 */
const LEVELS = [3, 4, 5, 6, 7, 8, 9];
const SEEDS = [1, 2];
const DIRECTIONS = Array.from({ length: 8 }, (_, k) => k * 0.8);
const STARTS = [0.7, 0.9, 33.5 / 34] as const;

/** O teto de golpes perdidos (fração dos golpes que o rasante sem anel dava) e de subida de uma vértebra por quadro (m). */
const MAX_LOST = 0.03;
const MAX_RISE = 1;

/** Soma dos rasantes de uma largada, rodada a rodada (cada rodada é um `it`: o teste não prende o processo por minutos de uma vez). */
type Tally = { passes: number; plainHits: number; lost: number; created: number; maxRise: number; clashes: number };
const emptyTally = (): Tally => ({ passes: 0, plainHits: 0, lost: 0, created: 0, maxRise: 0, clashes: 0 });

function tallyLevel(level: number, fraction: number, into: Tally): void {
  for (const seed of SEEDS) {
    for (const a of DIRECTIONS) {
      const px = Math.cos(a) * fraction * T.arenaR;
      const pz = Math.sin(a) * fraction * T.arenaR;
      for (const move of MOVES) {
        const withRing = swoopAt(level, seed, px, pz, move);
        const plain = withoutRing(() => swoopAt(level, seed, px, pz, move));
        into.passes++;
        if (plain.hit) into.plainHits++;
        if (plain.hit && !withRing.hit) into.lost++;
        if (!plain.hit && withRing.hit) into.created++;
        into.maxRise = Math.max(into.maxRise, withRing.maxRise);
        if (withRing.clash) into.clashes++;
      }
    }
  }
}

describe.each(STARTS)("a borda da arena não é abrigo do rasante: jogador começando a %f do raio", (fraction) => {
  const tally = emptyTally();
  it.each(LEVELS)("rodada %i", (level) => {
    tallyLevel(level, fraction, tally);
    expect(tally.passes).toBeGreaterThan(0);
  }, 240000);

  it("perde até 3% dos golpes e nenhuma vértebra sobe mais de 1 m num quadro (até 40 m do centro)", () => {
    const msg = `${tally.passes} rasantes, ${tally.plainHits} golpes sem anel, ${tally.lost} perdidos (${((100 * tally.lost) / tally.plainHits).toFixed(1)}%), ${tally.created} novos, subida máx ${tally.maxRise.toFixed(2)} m/quadro`;
    // a grade só diz algo se há golpe e esquiva nela (nem todos acertam, nem nenhum)
    expect(tally.passes, msg).toBe(LEVELS.length * SEEDS.length * DIRECTIONS.length * MOVES.length);
    expect(tally.plainHits, msg).toBeGreaterThan(tally.passes * 0.2);
    expect(tally.plainHits, msg).toBeLessThan(tally.passes);
    expect(tally.lost, msg).toBeLessThanOrEqual(Math.floor(tally.plainHits * MAX_LOST));
    expect(tally.maxRise, msg).toBeLessThanOrEqual(MAX_RISE);
    // e o desvio continua valendo: nenhum ponto da espinha entra numa pedra
    expect(tally.clashes, msg).toBe(0);
  });
});
