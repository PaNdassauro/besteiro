import { describe, expect, it } from "vitest";
import { MOVES, swoopAt, withoutRing } from "./dragon.swoop.testkit";
import { T } from "./tuning";

/**
 * A borda da arena não pode ser abrigo (crítica da rodada 14, Dário). Antes, o rasante subia a 12 m ao passar do raio da
 * arena, e o corpo que já estava além do raio (colado no jogador na borda) subia junto: perdia 7% dos golpes com o jogador
 * a 0,7 do raio, 9% a 0,9 e 17% na borda, e uma vértebra saltava até 6 m num quadro ao cruzar 34,3 m. Agora o dragão DESVIA
 * das pedras em planta (cabeça e corpo, sem subir), então o corpo continua passando por onde o jogador está.
 *
 * A grade é a do crítico: rodadas 3 a 9, 8 rumos, 2 sementes, 7 jeitos de mover, jogador começando a 0,7, 0,9 e 1,0 (33,5 m)
 * do raio. Perdido = golpe que o mesmo rasante, sem o anel, dava, e com o anel não dá.
 *
 * Medido (rodada 16, 448 rasantes por largada na grade de rodadas 3, 5, 7 e 9, `ringMargin` 0,3): a 0,7 do raio nenhum golpe perdido de 356 (e nenhum
 * novo), a 0,9 nenhum de 304 (e 24 que antes não havia), na borda (33,5 m) 6 de 320 (1,9%); a maior subida de uma vértebra num quadro 0,42 m e o maior
 * salto em planta 0,38 m (`dragon.step.test.ts` trava os 0,6 m). Antes do desvio em planta (rodada 14): 7,0%, 9,4% e 17,2% perdidos e saltos de 7 m
 * num quadro; com ele na rodada 15 (`ringMargin` 1): 2,2% a 0,7 do raio e saltos de 2,3 m (que vinham da descida da cabeça, não da pedra).
 */
const LEVELS = [3, 4, 5, 6, 7, 8, 9];
const SEEDS = [1, 2];
const DIRECTIONS = Array.from({ length: 8 }, (_, k) => k * 0.8);
const STARTS = [0.7, 0.9, 33.5 / 34] as const;

/** O teto de golpes perdidos (fração dos golpes que o rasante sem anel dava) e de subida de uma vértebra por quadro (m). */
const MAX_LOST = 0.03;
const MAX_RISE = 1;

/** Soma dos rasantes de uma largada, rodada a rodada (cada rodada é um `it`: o teste não prende o processo por minutos de uma vez). */
type Tally = { passes: number; plainHits: number; lost: number; created: number; maxRise: number; clashes: number; maxInside: number };
const emptyTally = (): Tally => ({ passes: 0, plainHits: 0, lost: 0, created: 0, maxRise: 0, clashes: 0, maxInside: 0 });

/** Os rumos de uma metade (`half` 0 ou 1: um sim, um não): cada `it` leva meia rodada, e nenhum passa de uns 10 s. */
const HALVES = [0, 1] as const;
const LEVEL_HALVES = LEVELS.flatMap((level) => HALVES.map((half) => [level, half] as const));

function tallyLevel(level: number, half: number, fraction: number, into: Tally): void {
  for (const seed of SEEDS) {
    for (const a of DIRECTIONS.filter((_, k) => k % 2 === half)) {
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
        into.maxInside = Math.max(into.maxInside, withRing.maxInside);
      }
    }
  }
}

describe.each(STARTS)("a borda da arena não é abrigo do rasante: jogador começando a %f do raio", (fraction) => {
  const tally = emptyTally();
  it.each(LEVEL_HALVES)("rodada %i, rumos %i", (level, half) => {
    tallyLevel(level, half, fraction, tally);
    expect(tally.passes).toBeGreaterThan(0);
  }, 240000);

  it("perde até 3% dos golpes e nenhuma vértebra sobe mais de 1 m num quadro (até 40 m do centro)", () => {
    const msg = `${tally.passes} rasantes, ${tally.plainHits} golpes sem anel, ${tally.lost} perdidos (${((100 * tally.lost) / tally.plainHits).toFixed(1)}%), ${tally.created} novos, subida máx ${tally.maxRise.toFixed(2)} m/quadro, esfera do corpo até ${tally.maxInside.toFixed(3)} m dentro da pedra`;
    // a grade só diz algo se há golpe e esquiva nela (nem todos acertam, nem nenhum)
    expect(tally.passes, msg).toBe(LEVELS.length * SEEDS.length * DIRECTIONS.length * MOVES.length);
    expect(tally.plainHits, msg).toBeGreaterThan(tally.passes * 0.2);
    expect(tally.plainHits, msg).toBeLessThan(tally.passes);
    expect(tally.lost, msg).toBeLessThanOrEqual(Math.floor(tally.plainHits * MAX_LOST));
    expect(tally.maxRise, msg).toBeLessThanOrEqual(MAX_RISE);
    // e o desvio continua valendo: nenhum ponto da espinha entra numa pedra
    expect(tally.clashes, msg).toBe(0);
    // e a ESFERA do corpo (`spineRadius`) entra no máximo `T.ringInside` na caixa de uma pedra, em todos os quadros
    expect(tally.maxInside, msg).toBeLessThanOrEqual(T.ringInside);
  });
});
