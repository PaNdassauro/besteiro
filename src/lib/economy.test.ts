import { describe, expect, it } from "vitest";
import { chestGold, createOverworld, perkHealed, respawnsAt } from "./overworld";
import type { ActorKind } from "./rpg/actors";
import { DUEL_DAMAGE_BUDGET, loadoutAt, valleyXp } from "./duelBot";
import { bagSize, expectedDamage, GAME_DAYS_LIVED, levelHealPotions, potionsBought, shrinePotions, type FoeGroup } from "./rpg/potionModel";
import {
  BESTA_MAX,
  BESTA_PRICES,
  BOLT_BONUS_STEP,
  COIN_VALUE,
  DRAGON_GOLD,
  dragonGold,
  lootFor,
  ORE_PRICE,
  POTION_PRICE,
  POTION_PRICE_ANGRY,
  POTION_PRICE_FRIEND,
  QUEST_GOLD,
  SEAL_BREAK_EVEN_POTIONS,
} from "./rpg/story";
import { createStory } from "./rpg/story";
import { T } from "./tuning";
import { crypt } from "./world/crypt";
import { finds } from "./world/finds";
import { minors } from "./world/minor";
import { ALJAVA_BOLTS, CARNE_HEAL, ERVAS_PER_FLASK, ESCONDERIJO_GOLD, FUGA_GOLD, MARCOS_FLASKS, tocaOutcome } from "./rpg/minorRewards";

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
  // a tocaia da carta (2 bandidos e 1 arqueiro, nascem quando se recebe a carta) não está no mundo na largada
  for (const [kind, n] of [["bandido", 2], ["arqueiro", 1]] as const) {
    const g = groups.get(`${kind}:1`) ?? { kind, n: 0, fights: 1 };
    g.n += n;
    groups.set(`${kind}:1`, g);
  }
  return [...groups.values()];
}

/** Rodadas da linhagem que uma partida joga (o jogador mediano para antes do fim): o dano e a renda contam as MESMAS. */
const DRAGON_ROUNDS_PLAYED = 3;
// `DUEL_DAMAGE_BUDGET` (`duelBot.ts`): constante de design do dano dos duelos de dragão, não uma medida

/** Poções que o saque dá numa partida: bandidos e arqueiros abatidos (cada abate conta) × chance média de soltar. */
function lootPotions(groups: readonly FoeGroup[]): number {
  const kills = groups.filter((g) => g.kind === "bandido" || g.kind === "arqueiro").reduce((a, g) => a + g.n * g.fights, 0);
  let potions = 0;
  const n = 2000;
  for (let i = 0; i < n; i++) potions += lootFor("bandido", i * 7919 + 1).loot.filter((l) => l.item === "pocao").reduce((a, l) => a + l.n, 0);
  return (kills * potions) / n;
}

/** Fração da vida máxima que falta, em média, quando o jogador escolhe a vantagem de um nível (SUPOSTO). */
const MISSING_HP_AT_LEVEL_UP = 0.5;

/**
 * Cura de graça dos níveis, em poções: o equipamento no fim da partida (`loadoutAt` na última rodada de dragão) diz
 * quantos níveis foram ganhos e quanta vida máxima as vantagens somaram; a REGRA (`perkHealed`) diz quanto cada
 * escolha cura de uma vida com `MISSING_HP_AT_LEVEL_UP` faltando.
 */
function levelHeal(): number {
  const load = loadoutAt(DRAGON_ROUNDS_PLAYED, valleyXp(createOverworld().combat.actors.map((a) => a.kind)));
  const levels = load.level - 1;
  const maxHp = load.stats.maxHp;
  const gainPerLevel = (maxHp - T.playerHp) / levels;
  const hp = maxHp * (1 - MISSING_HP_AT_LEVEL_UP);
  return levelHealPotions(levels, perkHealed(hp, maxHp, gainPerLevel) - hp);
}

/**
 * Poções que uma partida inteira COMPRA, saídas do modelo de `rpg/potionModel.ts`. Orçado: o dano do duelo do
 * dragão (`DUEL_DAMAGE_BUDGET`). Pela regra: a cura dos níveis e a bolsa de cada visita ao santuário (3 de base, o
 * frasco extra e o +1 dos 12 marcos, cada visita enche um a mais). Suposto: os golpes que um mediano leva dos inimigos
 * do vale (`HITS_TAKEN_PER_FOE`), que o dano do vale vem antes da Manopla (conta cheio, a favor da poção), os dias
 * vividos, as visitas ao santuário e a vida que falta na hora de subir de nível. Fracionário: valor esperado.
 */
const GROUPS = foeGroups();
const BAG = bagSize(loadoutAt(DRAGON_ROUNDS_PLAYED, valleyXp(createOverworld().combat.actors.map((a) => a.kind))).stats.maxFlasks - T.flasks, true);
const LEVEL_HEAL = levelHeal();
const LOOT_POTIONS = lootPotions(GROUPS);
// fracionário de propósito: é um valor esperado, e arredondar uma poção inteira (20 a 30 de ouro) valia mais que a folga do teto
const POTIONS_BOUGHT = potionsBought(GROUPS, { days: GAME_DAYS_LIVED, bag: BAG, lootPotions: LOOT_POTIONS, levelHeal: LEVEL_HEAL, extraDamage: DUEL_DAMAGE_BUDGET });

type SealPath = "devolver" | "vender";

/** Tudo o que entra de ouro numa partida completa, com os números do jogo, pelo caminho do selo escolhido. */
function income(path: SealPath): { total: number; parts: Record<string, number>; tocaGold: number } {
  const avgChest = chestGold(0.5);
  const world = createOverworld();
  let kills = 0;
  let respawning = 0;
  for (const a of world.combat.actors) {
    if (respawnsAt(a.kind, a.home.x, a.home.z)) respawning += avgDrop(a.kind) * RESPAWN_KILLS;
    else kills += avgDrop(a.kind);
  }
  kills += 2 * avgDrop("bandido") + avgDrop("arqueiro"); // a emboscada da carta
  // miúdos e marcos: o ouro das tocas (pele que fugiu, esconderijo) e os frascos que de graça deixam de se comprar (ervas e o prêmio dos 12 marcos), ao preço da poção
  const potionPrice = path === "vender" ? POTION_PRICE_ANGRY : POTION_PRICE_FRIEND;
  const miudos = minors();
  const ervas = miudos.filter((m) => m.kind === "erva").length;
  const tocas = miudos.filter((m) => m.kind === "toca").map(tocaOutcome);
  // fuga: ordem par é pele (ouro); ordem ímpar é carne, que vale a cura (fração de poção ao preço da loja) ou, com a vida cheia, o ouro: conta o maior
  const fugas = tocas.filter((o) => o === "fuga").length;
  const carnes = Math.floor(fugas / 2);
  const carneValor = Math.max(FUGA_GOLD, (CARNE_HEAL / T.flaskHeal) * potionPrice);
  const tocaGold = (fugas - carnes) * FUGA_GOLD + carnes * carneValor + tocas.filter((o) => o === "esconderijo").length * ESCONDERIJO_GOLD;
  const parts = {
    missoes: QUEST_GOLD.linhagem + (path === "vender" ? QUEST_GOLD.selovendido : QUEST_GOLD.selo) + QUEST_GOLD.peles + QUEST_GOLD.carta,
    achados: finds().length * avgChest,
    baus: crypt().chests.length * avgChest,
    moedas: finds().filter((f) => f.kind === "cova").length * COIN_VALUE,
    abates: kills,
    matilha: respawning, // quem renasce, até o teto de abates
    dragao: Array.from({ length: DRAGON_ROUNDS_PLAYED }, (_, i) => dragonGold(i + 1)).reduce((a, b) => a + b, 0), // os mesmos dragões do dano; só o primeiro paga ouro
    miudos: tocaGold + Math.floor(ervas / ERVAS_PER_FLASK) * potionPrice, // aljava, alforje, ninho e lobos pagam virote, XP e pista: fora da conta
    marcos: MARCOS_FLASKS * potionPrice, // ler os 12 marcos: +1 frasco máximo, que vem cheio
  };
  return { total: Object.values(parts).reduce((a, b) => a + b, 0), parts, tocaGold };
}

/**
 * Ouro DE VERDADE que o jogador tem na mão ANTES de matar o primeiro dragão, no caminho principal do modelo: tudo o que
 * `income` soma, menos o que só chega depois (o prêmio do covil, `dragao`, e a missão da linhagem, que paga na volta) e menos o que
 * não é ouro (os frascos que ervas e marcos deixam de comprar). Sem a matilha que renasce, que é fazenda e não caminho principal.
 */
function goldBeforeFirstDragon(path: SealPath): { total: number; parts: Record<string, number> } {
  const inc = income(path);
  const parts = {
    missoes: inc.parts.missoes - QUEST_GOLD.linhagem,
    achados: inc.parts.achados,
    baus: inc.parts.baus,
    moedas: inc.parts.moedas,
    abates: inc.parts.abates,
    tocas: inc.tocaGold,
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
    minerio: Math.max(0, 9 - orePorSaque) * ORE_PRICE,
    pocoes: Math.max(0, POTIONS_BOUGHT - free) * potionPrice,
  };
  return { total: Object.values(parts).reduce((a, b) => a + b, 0), parts };
}

/**
 * Teto de renda ÷ gasto: 1,37 (era 1,40; a cessão para 1,43 da rodada 11 já tinha sido desfeita). O modelo é honesto nos
 * dois lados: poção fracionária (valor esperado não se arredonda), renda e dano contam os MESMOS `DRAGON_ROUNDS_PLAYED`
 * dragões, e o dano é o orçamento fixo `DUEL_DAMAGE_BUDGET` (330), não uma medida do dragão. As recompensas ficam como o
 * design as fixou (o primeiro dragão paga 120, `dragonGold`; só ele paga ouro), e a folga vem de um preço: o minério custa o
 * mesmo que a poção (`ORE_PRICE`), não 18 (e o teste lia 18 escrito à mão em vez do preço do jogo). Medido: 1,345 (devolver) e
 * 1,343 (vender), a ~2% do teto, e não mais a 0,3% dele. Se passar de 1,37 é mudança de verdade, não arredondamento.
 */
const LIMIT = 1.37;
const PATHS: readonly SealPath[] = ["devolver", "vender"];

describe("economia do ouro", () => {
  it.each(PATHS)("selo: %s. a renda de uma partida inteira não passa de 137% dos gastos que o design não anula, nem é miséria", (path) => {
    const inc = income(path);
    const out = sinks(path);
    expect(inc.total, `renda ${JSON.stringify(inc.parts)} contra gasto ${JSON.stringify(out.parts)}`).toBeLessThanOrEqual(out.total * LIMIT);
    // e não é tão pouca que o jogo vire miséria: dá pra pagar as três melhorias de Bram
    expect(inc.total).toBeGreaterThan(out.total * 0.8);
  });

  // `loadoutAt` (`duelBot.ts`) põe a besta no máximo já na rodada 1: isto é o que garante que o ouro de antes do primeiro dragão paga isso.
  // Medido com o minério a 25: 899,5 de ouro contra 790 (640 de reforços e 150 de minério) devolvendo o selo, e 1047,5 vendendo; folga de 109,5 e 257,5.
  // As poções que o santuário não dá (148 a 282) ficam fora da conta: elas se compram ao longo da partida, não antes do covil.
  it.each(PATHS)("selo: %s. o ouro de ANTES do primeiro dragão paga os três reforços da besta e o minério que o saque não cobre, com o minério a 25", (path) => {
    expect(ORE_PRICE).toBe(25);
    expect(loadoutAt(1, valleyXp(createOverworld().combat.actors.map((a) => a.kind))).boltBonus).toBe(BESTA_MAX * BOLT_BONUS_STEP);
    const have = goldBeforeFirstDragon(path);
    const out = sinks(path).parts;
    const need = out.reforcos + out.minerio;
    expect(have.total, `tem ${JSON.stringify(have.parts)} contra ${need} (reforços ${out.reforcos}, minério ${out.minerio})`).toBeGreaterThanOrEqual(need);
  });

  it("a matilha que renasce entra na conta (com teto), e virote não é gasto obrigatório", () => {
    const inc = income("vender");
    expect(inc.parts.matilha).toBeGreaterThan(0);
    // são 2 bandidos e 1 arqueiro de estrada que voltam (os lobos não pagam ouro): no máximo RESPAWN_KILLS abates cada
    expect(inc.parts.matilha).toBeCloseTo((2 * avgDrop("bandido") + avgDrop("arqueiro")) * RESPAWN_KILLS, 5);
    expect(Object.keys(sinks("vender").parts)).not.toContain("virotes");
  });

  it.each(PATHS)("selo: %s. miúdos e marcos entram na renda e pagam pouco (menos de 10% dela): aljava e toca só dão virote e XP", (path) => {
    const inc = income(path);
    expect(inc.parts.miudos).toBeGreaterThan(0);
    expect(inc.parts.marcos).toBeGreaterThan(0);
    expect((inc.parts.miudos + inc.parts.marcos) / inc.total).toBeLessThan(0.1);
  });

  it("virote de miúdo não sobra: as aljavas somam 2 virotes cada, bem abaixo dos 6 de antes e perto de uma aljava cheia", () => {
    const aljavas = minors().filter((m) => m.kind === "aljava").length;
    const ANTES = aljavas * 6; // as aljavas davam 6 virotes cada
    const depois = aljavas * ALJAVA_BOLTS;
    expect(ANTES).toBe(126);
    expect(depois).toBe(42);
    expect(depois).toBeLessThan(ANTES / 2);
    // todos os virotes de miúdos juntos mal passam de uma aljava cheia, numa partida inteira
    expect(depois).toBeLessThanOrEqual(createStory().maxBolts * 1.1);
  });

  it("o modelo de poções: dano esperado ÷ cura, menos o santuário em dias vividos, dá um número positivo e abaixo do que se precisaria sem santuário", () => {
    const damage = expectedDamage(GROUPS);
    const semSantuario = Math.round((damage + DUEL_DAMAGE_BUDGET) / T.flaskHeal);
    expect(damage).toBeGreaterThan(0);
    expect(POTIONS_BOUGHT).toBeGreaterThan(0); // o santuário não zera a poção: ela continua custando ouro
    expect(POTIONS_BOUGHT).toBeLessThan(semSantuario);
    // o santuário (dias vividos, T não conta; bolsa com o frasco extra e o +1 dos marcos) cobre uma parte real, mas não a maioria
    expect(shrinePotions(GAME_DAYS_LIVED, BAG), `bolsa ${BAG}`).toBeLessThan(semSantuario * 0.6);
    // e tudo o que vem de graça (santuário, cura de nível, saque) deixa de cobrir a partida inteira: sobra poção a comprar
    const free = shrinePotions(GAME_DAYS_LIVED, BAG) + LEVEL_HEAL + LOOT_POTIONS;
    expect(free, `de graça ${free.toFixed(1)} de ${semSantuario}`).toBeLessThan(semSantuario * 0.85);
    // subir de nível não cura tudo: a cura de nível (só a vida máxima que a vantagem soma) pesa pouco (cura cheia pagaria ~5 poções)
    expect(LEVEL_HEAL, `nível cura ${LEVEL_HEAL.toFixed(2)} poções`).toBeLessThan(semSantuario * 0.1);
  });

  // ouro líquido de quem, depois do selo, compra M poções (as de Sága já descontam as duas que ela dá)
  const saga = (m: number): number => QUEST_GOLD.selo - POTION_PRICE_FRIEND * Math.max(0, m - 2);
  const dago = (m: number): number => QUEST_GOLD.selovendido - POTION_PRICE_ANGRY * m;

  it("o ponto de empate do selo sai dos preços (não de um número escolhido)", () => {
    // 80 − 20·(M−2) = 220 − 30·M  →  M = (220 − 80 − 40) / (30 − 20)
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

  it("os reforços da besta custam 100, 220 e 320, a poção 25 (20 pra amiga de Sága, 30 pra quem vendeu o selo), o minério o mesmo que a poção e o primeiro dragão paga 120 (os outros, escama e XP)", () => {
    expect([...BESTA_PRICES]).toEqual([100, 220, 320]);
    expect([POTION_PRICE, POTION_PRICE_FRIEND, POTION_PRICE_ANGRY]).toEqual([25, 20, 30]);
    expect(QUEST_GOLD.selovendido).toBe(220);
    expect(ORE_PRICE).toBe(POTION_PRICE);
    expect(DRAGON_GOLD).toBe(120);
  });
});
