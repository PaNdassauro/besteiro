import { describe, expect, it } from "vitest";
import { chestGold, createOverworld, respawnsAt } from "./overworld";
import type { ActorKind } from "./rpg/actors";
import { expectedDamage, GAME_DAYS_LIVED, potionsBought, shrinePotions, type FoeGroup } from "./rpg/potionModel";
import {
  BESTA_PRICES,
  COIN_VALUE,
  DRAGON_GOLD,
  lootFor,
  POTION_PRICE,
  POTION_PRICE_ANGRY,
  POTION_PRICE_FRIEND,
  QUEST_GOLD,
  SEAL_BREAK_EVEN_POTIONS,
} from "./rpg/story";
import { T } from "./tuning";
import { crypt } from "./world/crypt";
import { finds } from "./world/finds";

/** Ouro médio que um tipo de inimigo solta (média de muitas sementes da tabela real). */
function avgDrop(kind: string): number {
  let sum = 0;
  const n = 2000;
  for (let i = 0; i < n; i++) sum += lootFor(kind, i * 7919 + 1).gold;
  return sum / n;
}

/**
 * Quantas vezes, no máximo, se conta o abate de quem renasce (lobo, bandido e arqueiro de estrada voltam
 * a cada RESPAWN_DAYS dias): um teto razoável de uma partida inteira, não uma fazenda infinita.
 */
const RESPAWN_KILLS = 3;

/** Inimigos do mundo real agrupados por tipo e por quantas vezes se enfrenta cada um (quem renasce: RESPAWN_KILLS). */
function foeGroups(): FoeGroup[] {
  const groups = new Map<string, FoeGroup>();
  for (const a of createOverworld().combat.actors) {
    const fights = respawnsAt(a.kind, a.home.x, a.home.z) ? RESPAWN_KILLS : 1;
    const key = `${a.kind}:${fights}`;
    const g = groups.get(key) ?? { kind: a.kind as ActorKind, n: 0, fights };
    g.n++;
    groups.set(key, g);
  }
  return [...groups.values()];
}

/** Poções que o saque dá numa partida: bandidos e arqueiros abatidos (cada abate conta) × chance média de soltar. */
function lootPotions(groups: readonly FoeGroup[]): number {
  const kills = groups.filter((g) => g.kind === "bandido" || g.kind === "arqueiro").reduce((a, g) => a + g.n * g.fights, 0);
  let potions = 0;
  const n = 2000;
  for (let i = 0; i < n; i++) potions += lootFor("bandido", i * 7919 + 1).loot.filter((l) => l.item === "pocao").reduce((a, l) => a + l.n, 0);
  return (kills * potions) / n;
}

/**
 * Poções que uma partida inteira COMPRA, saídas do modelo de `rpg/potionModel.ts` (dano esperado do mundo real
 * ÷ cura da poção, menos o santuário em `GAME_DAYS_LIVED` dias vividos e o saque). Arredondado: poção é inteira.
 */
const GROUPS = foeGroups();
const POTIONS_BOUGHT = Math.round(potionsBought(GROUPS, { days: GAME_DAYS_LIVED, lootPotions: lootPotions(GROUPS) }));

type SealPath = "devolver" | "vender";

/** Tudo o que entra de ouro numa partida completa, com os números do jogo, pelo caminho do selo escolhido. */
function income(path: SealPath): { total: number; parts: Record<string, number> } {
  const avgChest = chestGold(0.5);
  const world = createOverworld();
  let kills = 0;
  let respawning = 0;
  for (const a of world.combat.actors) {
    if (respawnsAt(a.kind, a.home.x, a.home.z)) respawning += avgDrop(a.kind) * RESPAWN_KILLS;
    else kills += avgDrop(a.kind);
  }
  kills += 2 * avgDrop("bandido") + avgDrop("arqueiro"); // a emboscada da carta
  const parts = {
    missoes: QUEST_GOLD.linhagem + (path === "vender" ? QUEST_GOLD.selovendido : QUEST_GOLD.selo) + QUEST_GOLD.peles + QUEST_GOLD.carta,
    achados: finds().length * avgChest,
    baus: crypt().chests.length * avgChest,
    moedas: finds().filter((f) => f.kind === "cova").length * COIN_VALUE,
    abates: kills,
    matilha: respawning, // quem renasce, até o teto de abates
    dragao: DRAGON_GOLD, // só o primeiro: cada um da linhagem paga os mesmos 120 (ver overworld.rules.test.ts)
  };
  return { total: Object.values(parts).reduce((a, b) => a + b, 0), parts };
}

/**
 * Tudo em que o ouro TEM de ir e que o próprio design não anula: reforços de Bram, o minério que o saque dos
 * mortos não cobre e as poções que o santuário (uma vez por dia vivido) não dá. Virotes ficam de fora (voltam no saque).
 */
function sinks(path: SealPath): { total: number; parts: Record<string, number> } {
  const world = createOverworld();
  const mortos = world.combat.actors.filter((a) => a.kind === "morto").length;
  const orePorSaque = mortos * 0.2; // 20% dos mortos soltam um minério
  const potionPrice = path === "vender" ? POTION_PRICE_ANGRY : POTION_PRICE_FRIEND;
  const free = path === "devolver" ? 2 : 0; // Sága paga duas poções junto com o selo
  const parts = {
    reforcos: BESTA_PRICES.reduce((a, b) => a + b, 0),
    minerio: Math.max(0, 9 - orePorSaque) * 18,
    pocoes: Math.max(0, POTIONS_BOUGHT - free) * potionPrice,
  };
  return { total: Object.values(parts).reduce((a, b) => a + b, 0), parts };
}

const LIMIT = 1.4;
const PATHS: readonly SealPath[] = ["devolver", "vender"];

describe("economia do ouro", () => {
  it.each(PATHS)("selo: %s. a renda de uma partida inteira não passa de 140% dos gastos que o design não anula, nem é miséria", (path) => {
    const inc = income(path);
    const out = sinks(path);
    expect(inc.total, `renda ${JSON.stringify(inc.parts)} contra gasto ${JSON.stringify(out.parts)}`).toBeLessThanOrEqual(out.total * LIMIT);
    // e não é tão pouca que o jogo vire miséria: dá pra pagar as três melhorias de Bram
    expect(inc.total).toBeGreaterThan(out.total * 0.8);
  });

  it("a matilha que renasce entra na conta (com teto), e virote não é gasto obrigatório", () => {
    const inc = income("vender");
    expect(inc.parts.matilha).toBeGreaterThan(0);
    // são 2 bandidos e 1 arqueiro de estrada que voltam (os lobos não pagam ouro): no máximo RESPAWN_KILLS abates cada
    expect(inc.parts.matilha).toBeCloseTo((2 * avgDrop("bandido") + avgDrop("arqueiro")) * RESPAWN_KILLS, 5);
    expect(Object.keys(sinks("vender").parts)).not.toContain("virotes");
  });

  it("o modelo de poções: dano esperado ÷ cura, menos o santuário em dias vividos, dá um número positivo e abaixo do que se precisaria sem santuário", () => {
    const damage = expectedDamage(GROUPS);
    const semSantuario = Math.round(damage / T.flaskHeal);
    expect(damage).toBeGreaterThan(0);
    expect(POTIONS_BOUGHT).toBeGreaterThan(0); // o santuário não zera a poção: ela continua custando ouro
    expect(POTIONS_BOUGHT).toBeLessThan(semSantuario);
    // o santuário (dias vividos, T não conta) cobre uma parte real, mas não a maioria
    expect(shrinePotions(GAME_DAYS_LIVED)).toBeLessThan(semSantuario * 0.6);
  });

  // ouro líquido de quem, depois do selo, compra M poções (as de Sága já descontam as duas que ela dá)
  const saga = (m: number): number => QUEST_GOLD.selo - POTION_PRICE_FRIEND * Math.max(0, m - 2);
  const dago = (m: number): number => QUEST_GOLD.selovendido - POTION_PRICE_ANGRY * m;

  it("o ponto de empate do selo sai dos preços (não de um número escolhido)", () => {
    // 80 − 20·(M−2) = 190 − 30·M  →  M = (190 − 80 − 40) / (30 − 20)
    const empate = (QUEST_GOLD.selovendido - QUEST_GOLD.selo - 2 * POTION_PRICE_FRIEND) / (POTION_PRICE_ANGRY - POTION_PRICE_FRIEND);
    expect(empate).toBe(SEAL_BREAK_EVEN_POTIONS);
    expect(Math.abs(saga(empate) - dago(empate))).toBeLessThanOrEqual(5);
  });

  it("o selo é escolha de verdade com as poções do modelo: quem gasta 30% menos ganha mais vendendo ao Dago, quem gasta 30% mais ganha mais devolvendo a Sága, e a diferença no número do modelo é pequena", () => {
    const m = POTIONS_BOUGHT;
    expect(dago(m * 0.7), `modelo diz ${m} poções`).toBeGreaterThan(saga(m * 0.7));
    expect(saga(m * 1.3), `modelo diz ${m} poções`).toBeGreaterThan(dago(m * 1.3));
    // no número do modelo, nenhum caminho passa de meia recompensa de Sága à frente do outro
    expect(Math.abs(saga(m) - dago(m))).toBeLessThanOrEqual(QUEST_GOLD.selo / 2);
    // e nenhum dos dois é grátis: a diferença de preço da poção é real
    expect(POTION_PRICE_ANGRY).toBeGreaterThan(POTION_PRICE);
    expect(POTION_PRICE_FRIEND).toBeLessThan(POTION_PRICE);
  });

  it("o ouro de baú vai de 6 a 18 e a média é 12", () => {
    expect(chestGold(0)).toBe(6);
    expect(chestGold(0.999)).toBe(18);
    expect(chestGold(0.5)).toBe(12);
  });

  it("os reforços da besta custam 100, 220 e 320, a poção 25 (20 pra amiga de Sága, 30 pra quem vendeu o selo) e o dragão paga 120 fixos", () => {
    expect([...BESTA_PRICES]).toEqual([100, 220, 320]);
    expect([POTION_PRICE, POTION_PRICE_FRIEND, POTION_PRICE_ANGRY]).toEqual([25, 20, 30]);
    expect(QUEST_GOLD.selovendido).toBe(190);
    expect(DRAGON_GOLD).toBe(120);
  });
});
