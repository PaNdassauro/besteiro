import { describe, expect, it } from "vitest";
import { chestGold, createOverworld, respawnsAt } from "./overworld";
import { BESTA_PRICES, COIN_VALUE, lootFor, POTION_PRICE, QUEST_GOLD } from "./rpg/story";
import { crypt } from "./world/crypt";
import { finds } from "./world/finds";

/** Ouro médio que um tipo de inimigo solta (média de muitas sementes da tabela real). */
function avgDrop(kind: string): number {
  let sum = 0;
  const n = 2000;
  for (let i = 0; i < n; i++) sum += lootFor(kind, i * 7919 + 1).gold;
  return sum / n;
}

/** Tudo o que entra de ouro numa partida completa, com os números do jogo. */
function income(): { total: number; parts: Record<string, number> } {
  const avgChest = chestGold(0.5);
  const world = createOverworld();
  let kills = 0;
  for (const a of world.combat.actors) if (!respawnsAt(a.kind, a.home.x, a.home.z)) kills += avgDrop(a.kind);
  kills += 2 * avgDrop("bandido") + avgDrop("arqueiro"); // a emboscada da carta
  const parts = {
    // pelo caminho que mais paga (vender o selo ao Dago), as poções de Sága contadas só como ouro do troco
    missoes: QUEST_GOLD.linhagem + QUEST_GOLD.selovendido + QUEST_GOLD.peles + QUEST_GOLD.carta,
    achados: finds().length * avgChest,
    baus: crypt().chests.length * avgChest,
    moedas: finds().filter((f) => f.kind === "cova").length * COIN_VALUE,
    abates: kills,
    dragao: 120, // só o primeiro: os da linhagem são desafio repetível
  };
  return { total: Object.values(parts).reduce((a, b) => a + b, 0), parts };
}

/** Tudo em que dá pra gastar: reforços de Bram, o minério deles (comprado todo), poções e virotes. */
function sinks(): { total: number; parts: Record<string, number> } {
  const parts = {
    reforcos: BESTA_PRICES.reduce((a, b) => a + b, 0),
    minerio: 9 * 18,
    pocoes: 10 * POTION_PRICE, // o santuário enche de graça; dez compras já é muita folga
    virotes: 5 * 12, // cinco aljavas de dez
  };
  return { total: Object.values(parts).reduce((a, b) => a + b, 0), parts };
}

const inc = income();
const out = sinks();
const LIMIT = 1.4;

describe("economia do ouro", () => {
  it(`a renda de uma partida inteira (${Math.round(inc.total)}) não passa de 140% dos gastos possíveis (${Math.round(out.total)})`, () => {
    expect(inc.total).toBeLessThanOrEqual(out.total * LIMIT);
    // e não é tão pouca que o jogo vire miséria: dá pra pagar as três melhorias de Bram
    expect(inc.total).toBeGreaterThan(out.total * 0.8);
  });

  it("o ouro de baú vai de 6 a 18 e a média é 12", () => {
    expect(chestGold(0)).toBe(6);
    expect(chestGold(0.999)).toBe(18);
    expect(chestGold(0.5)).toBe(12);
  });

  it("os reforços da besta custam 60, 120 e 200", () => {
    expect([...BESTA_PRICES]).toEqual([60, 120, 200]);
    expect(POTION_PRICE).toBe(25);
  });
});
