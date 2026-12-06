import { describe, expect, it } from "vitest";
import { ringBlocks } from "./dragon";
import { insideStone, MOVES, swoopAt, withoutRing } from "./dragon.swoop.testkit";
import { T } from "./tuning";
import { peakRing } from "./world/peakRing";

/**
 * O dragão não atravessa os menires do cume. Ele DESVIA em planta (a cabeça desliza rente à pedra e o corpo é empurrado
 * pra fora dela), em vez de subir por cima como antes (uma altura mínima a 12 m além do raio da arena, que estalava e
 * fazia da borda um abrigo: `dragon.rim.test.ts` mede isso).
 */

/** O jogador em: centro, 0,7 R e na borda (a regra o segura em `T.arenaR`), em rumos variados. */
const SPOTS: ReadonlyArray<readonly [number, number]> = (() => {
  const pts: Array<[number, number]> = [[0, 0]];
  for (const a of [0, 1.1, 2.3, 3.9, 5.2]) {
    pts.push([Math.cos(a) * 0.7 * T.arenaR, Math.sin(a) * 0.7 * T.arenaR]);
    pts.push([Math.cos(a) * (T.arenaR - 0.5), Math.sin(a) * (T.arenaR - 0.5)]);
  }
  return pts;
})();

describe("o rasante não atravessa os menires do cume", () => {
  it("os obstáculos saem do anel de verdade: toda pedra alta vira um, a baixa da encosta não, e nenhum fica dentro da arena", () => {
    const ring = peakRing();
    const blocks = ringBlocks();
    const tall = ring.stones.filter((st) => st.h >= 1.2);
    // um por pedra alta (mais o lintel, se ele estiver baixo o bastante pra barrar o voo rasante)
    expect(blocks.length).toBeGreaterThanOrEqual(tall.length);
    expect(blocks.length).toBeLessThanOrEqual(tall.length + 1);
    expect(tall.length).toBeGreaterThan(0);
    for (const b of blocks) {
      // a planta da pedra mais a folga do dragão fica fora do raio da jogada: o jogador (que a regra segura em `arenaR`) não é barrado
      const nearest = Math.min(Math.hypot(b.x1, b.z1), Math.hypot(b.x2, b.z2));
      expect(nearest, "obstáculo").toBeGreaterThan(T.arenaR);
      expect(b.top).toBeGreaterThan(0);
    }
    expect(Number.isFinite(T.ringInside)).toBe(true);
    expect(T.ringInside).toBeGreaterThanOrEqual(0);
  });

  it("em rasantes semeados (várias rodadas, jogador no centro, a 0,7 R e na borda) nenhum ponto da espinha cai dentro de uma pedra, e a esfera do corpo entra no máximo `T.ringInside` na caixa dela", () => {
    let passes = 0;
    let farthest = 0;
    let deepest = 0;
    for (const level of [1, 5, 9]) {
      for (const seed of [1, 2, 3]) {
        for (const [px, pz] of SPOTS) {
          const r = swoopAt(level, seed, px, pz);
          passes++;
          farthest = Math.max(farthest, r.peakR);
          deepest = Math.max(deepest, r.maxInside);
          expect(r.clash, `rodada ${level} semente ${seed} jogador (${px.toFixed(1)}, ${pz.toFixed(1)})`).toBeNull();
        }
      }
    }
    expect(passes).toBe(3 * 3 * SPOTS.length);
    // a esfera (`spineRadius`, até 1,5 m), não só o centro da vértebra: a medida do crítico da rodada 16
    expect(deepest, `a esfera do corpo entrou ${deepest.toFixed(3)} m na pedra`).toBeLessThanOrEqual(T.ringInside);
    // o teste só vale se o rasante realmente chega ao anel: sem o desvio ele passaria do raio das pedras
    expect(farthest).toBeGreaterThan(T.arenaR);
  }, 60000);

  it("sem o desvio o mesmo teste pega o atravessamento (a trava não é decorativa)", () => {
    withoutRing(() => {
      let clashes = 0;
      for (const [px, pz] of SPOTS) if (swoopAt(5, 1, px, pz).clash) clashes++;
      expect(clashes).toBeGreaterThan(0);
    });
  });

  it("o desvio é de graça longe do anel: com o jogador no centro o rasante é o mesmo, com e sem anel", () => {
    for (const level of [1, 9]) {
      const com = swoopAt(level, 3, 0, 0);
      const sem = withoutRing(() => swoopAt(level, 3, 0, 0));
      expect(com.hit, `rodada ${level}`).toEqual(sem.hit);
    }
  });

  // uma rodada por `it` (a rodada inteira passava de 35 s numa máquina carregada); o resultado se soma no objeto de baixo
  const damage = { hits: 0, total: 0, inside: 0 };
  it.each([1, 5, 9])("o dano dentro da arena não muda: mesmo golpe, no mesmo instante, com e sem o anel, rodada %i (jogador a mais de 3 m da borda: parado, correndo de lado e esquivando)", (level) => {
    for (const [px, pz] of SPOTS) {
      for (const move of MOVES) {
        const whole = swoopAt(level, 1, px, pz, move);
        const plain = withoutRing(() => swoopAt(level, 1, px, pz, move));
        damage.total++;
        if (plain.hit) damage.hits++;
        // a borda (jogador a menos de 3 m do raio) tem a sua régua em `dragon.rim.test.ts`: aqui só o miolo
        if (whole.playerR < T.arenaR - 3) {
          damage.inside++;
          expect(whole.hit, `rodada ${level} jogador (${px.toFixed(1)}, ${pz.toFixed(1)}) ${JSON.stringify(move)}`).toEqual(plain.hit);
        }
      }
    }
  }, 120000);

  it("e o teste do dano diz algo: há golpes e esquivas nele, e boa parte dos rasantes ficou no miolo", () => {
    expect(damage.hits).toBeGreaterThan(damage.total * 0.2);
    expect(damage.hits).toBeLessThan(damage.total);
    expect(damage.inside).toBeGreaterThan(damage.total * 0.3);
  });

  it("o ponto de teste da pedra enxerga as pedras: um ponto no meio de uma delas, abaixo do topo, está dentro; um acima do topo, não", () => {
    const ring = peakRing();
    const tall = ring.stones.find((st) => st.h >= 1.2);
    expect(tall).toBeDefined();
    if (!tall) return;
    const x = tall.x - ring.cx;
    const z = tall.z - ring.cz;
    expect(insideStone(x, tall.h / 2, z)).not.toBeNull();
    expect(insideStone(x, tall.h + 1, z)).toBeNull();
  });
});
