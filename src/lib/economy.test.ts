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
import { PARTIAL_BESTA, PARTIAL_POTION_SHARE, PARTIAL_SHARE } from "./economy.testkit";
import { crypt } from "./world/crypt";
import { finds } from "./world/finds";
import { minors, type MinorKind } from "./world/minor";
import { ALJAVA_BOLTS, CARNE_HEAL, COLMEIAS_DE_PALHA, ERVAS_PER_FLASK, ESCONDERIJO_GOLD, FUGA_GOLD, MARCOS_FLASKS, MEL_HEAL, minorReward, tocaOutcome } from "./rpg/minorRewards";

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
 * Onde o modelo conta a cura de cada TIPO de achado miúdo (um `Record` sobre `MinorKind`: tipo novo não compila sem escolher):
 *  - "renda": a cura entra como valor em ouro na renda (a carne da toca vale a fração de poção ao preço da loja);
 *  - "pocoes": a cura entra como poção que se deixa de comprar (o mel, `MINOR_HEAL_POTIONS`, abate de `POTIONS_BOUGHT`);
 *  - "nenhuma": o tipo não cura vida, e o teste abaixo falha se um achado dele devolver um efeito `heal`.
 */
const HEAL_MODEL: Readonly<Record<MinorKind, "renda" | "pocoes" | "nenhuma">> = {
  aljava: "nenhuma",
  erva: "nenhuma",
  alforje: "nenhuma",
  pedra: "nenhuma",
  toca: "renda",
  laco: "nenhuma",
  marca: "nenhuma",
  jirau: "nenhuma",
  colmeia: "pocoes",
  ossada: "nenhuma",
};

/**
 * Toda cura de vida que os achados miúdos do mundo REAL dão, medida rodando a regra de verdade (`minorReward`, com a vida
 * quase no zero pra que a cura valha) em cada um dos `minors()`: a lista sai dos dados, não de um número escrito à mão.
 */
const MINOR_HEALS: readonly { kind: MinorKind; id: number; hp: number }[] = (() => {
  const all = minors();
  const out: { kind: MinorKind; id: number; hp: number }[] = [];
  for (const m of all) {
    const { effect } = minorReward(createStory(), m, all, { found: [], marksRead: [], minorsTaken: [], hp: 1, maxHp: 100 });
    if (effect?.type === "heal") out.push({ kind: m.kind, id: m.id, hp: effect.hp });
  }
  return out;
})();

/** Vida total que os achados miúdos curam, dos tipos que o modelo conta como `modelo` ("renda" ou "pocoes"). */
const healHp = (modelo: "renda" | "pocoes"): number => MINOR_HEALS.filter((h) => HEAL_MODEL[h.kind] === modelo).reduce((a, h) => a + h.hp, 0);

/** Poções que o mel e afins deixam de comprar: a vida que curam ÷ a cura de uma poção (valor esperado, fracionário). */
const MINOR_HEAL_POTIONS = healHp("pocoes") / T.flaskHeal;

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
// a cura de nível e a dos achados miúdos (o mel) são a mesma coisa pro modelo: vida de graça que abate poção
const POTIONS_BOUGHT = potionsBought(GROUPS, { days: GAME_DAYS_LIVED, bag: BAG, lootPotions: LOOT_POTIONS, levelHeal: LEVEL_HEAL + MINOR_HEAL_POTIONS, extraDamage: DUEL_DAMAGE_BUDGET });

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
  const carnes = MINOR_HEALS.filter((h) => HEAL_MODEL[h.kind] === "renda").length; // as carnes saem da regra, não de `fugas / 2`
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
function goldBeforeFirstDragon(path: SealPath, share = 1): { total: number; parts: Record<string, number> } {
  const inc = income(path);
  // `share`: a fração dos achados e dos abates do vale que o jogador faz (as missões pagam inteiras: são o caminho principal)
  const parts = {
    missoes: inc.parts.missoes - QUEST_GOLD.linhagem,
    achados: inc.parts.achados * share,
    baus: inc.parts.baus * share,
    moedas: inc.parts.moedas * share,
    abates: inc.parts.abates * share,
    tocas: inc.tocaGold * share,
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
 * Teto de renda ÷ gasto: 1,35 (era 1,37, e a razão estava a 0,0016 dele: 1,3642 devolvendo o selo e 1,3684 vendendo; antes 1,40, e a cessão para
 * 1,43 da rodada 11 já tinha sido desfeita). O modelo é honesto nos dois lados: poção fracionária (valor esperado não se arredonda), renda e
 * dano contam os MESMOS `DRAGON_ROUNDS_PLAYED` dragões, e o dano é o orçamento fixo `DUEL_DAMAGE_BUDGET` (330), não uma medida do dragão. As
 * recompensas ficam como o design as fixou (o primeiro dragão paga 120, `dragonGold`; só ele paga ouro), e a folga vem de dois preços: o minério
 * custa o mesmo que a poção (`ORE_PRICE`) e o terceiro reforço de Bram custa 350 (era 320; `BESTA_PRICES`). Rodada 16: o mel (cura de achado
 * miúdo) entrou no modelo como poção que se deixa de comprar (`MINOR_HEAL_POTIONS`); com as 6 colmeias de palha a 10 de vida a razão ia a 1,384
 * e 1,395, então `MEL_HEAL` caiu pra 5. Medido na rodada 17: renda 1.261,1 contra gasto 954,4 devolvendo o selo (1,3213) e 1.439,1 contra 1.081,6
 * vendendo (1,3305, a 0,0195 do teto). Se passar de 1,35 é mudança de verdade, não arredondamento.
 */
const LIMIT = 1.35;
const PATHS: readonly SealPath[] = ["devolver", "vender"];

describe("economia do ouro", () => {
  it.each(PATHS)("selo: %s. a renda de uma partida inteira não passa de 135% dos gastos que o design não anula, nem é miséria", (path) => {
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

  // Jogador que NÃO limpa o vale (crítica da rodada 15, Dário): faz `PARTIAL_SHARE` dos achados e dos abates e, antes do primeiro dragão, já
  // comprou `PARTIAL_POTION_SHARE` das poções que a partida inteira compra. O ouro que sobra paga a besta que couber (reforços de Bram e o
  // minério que o saque, também a `PARTIAL_SHARE`, não cobre); `affordableBesta` é quantos reforços ele fecha. A curva da linhagem com essa
  // besta está em `lineage.besta.test.ts` (que lê `PARTIAL_BESTA`).
  const ORE_PER_BESTA_STEP = 3; // minério por reforço (`BESTA_ORE` em `story.ts`, que não o exporta: o 9 do modelo é BESTA_MAX × isto)
  const affordableBesta = (path: SealPath): { besta: number; have: number; spare: number } => {
    const potionPrice = path === "vender" ? POTION_PRICE_ANGRY : POTION_PRICE_FRIEND;
    const free = path === "devolver" ? 2 : 0;
    const potions = Math.max(0, POTIONS_BOUGHT - free) * potionPrice * PARTIAL_POTION_SHARE;
    const have = goldBeforeFirstDragon(path, PARTIAL_SHARE).total - potions;
    const orePerSaque = createOverworld().combat.actors.filter((a) => a.kind === "morto").length * 0.2 * PARTIAL_SHARE;
    let besta = 0;
    let cost = 0;
    for (let k = 1; k <= BESTA_MAX; k++) {
      const next = BESTA_PRICES.slice(0, k).reduce((a, b) => a + b, 0) + Math.max(0, k * ORE_PER_BESTA_STEP - orePerSaque) * ORE_PRICE;
      if (next > have) break;
      besta = k;
      cost = next;
    }
    return { besta, have, spare: have - cost };
  };

  it.each(PATHS)("selo: %s. quem faz 70% dos achados e dos abates e já comprou metade das poções paga os reforços da besta de PARTIAL_BESTA e não os três (a folga de cada caso fica na mensagem)", (path) => {
    const r = affordableBesta(path);
    const msg = `ouro ${r.have.toFixed(1)}, folga depois da besta ${r.spare.toFixed(1)}; a besta ${r.besta} (do modelo) contra ${PARTIAL_BESTA} (de \`economy.testkit.ts\`)`;
    // o ouro paga ao menos a besta que a curva da linhagem (`lineage.besta.test.ts`) supõe, e os três reforços NÃO fecham: o modelo não os promete a quem não limpa tudo
    expect(r.besta, msg).toBe(PARTIAL_BESTA);
    expect(r.besta, msg).toBeLessThan(BESTA_MAX);
    expect(r.spare, msg).toBeGreaterThanOrEqual(0);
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

  it("toda cura de achado miúdo do mundo real está no modelo: o tipo que cura tem lugar na conta, e o que 'não cura' de fato não devolve heal", () => {
    expect(MINOR_HEALS.length, "o mundo tem achado que cura").toBeGreaterThan(0);
    for (const h of MINOR_HEALS) expect(HEAL_MODEL[h.kind], `${h.kind}#${h.id} cura ${h.hp} de vida e o modelo não conta`).not.toBe("nenhuma");
    // o que o modelo conta é exatamente o que a regra cura: a carne (renda) e o mel (poções), sem sobra
    expect(healHp("renda") + healHp("pocoes")).toBe(MINOR_HEALS.reduce((a, h) => a + h.hp, 0));
    expect(healHp("renda")).toBe(MINOR_HEALS.filter((h) => h.kind === "toca").length * CARNE_HEAL);
  });

  it("o mel: só as colmeias de palha (as seis originais, ids antes dos 50 da rodada 15) curam, e todas as árvores ocas novas dão fôlego e XP, nunca vida", () => {
    const all = minors();
    const colmeias = all.filter((m) => m.kind === "colmeia");
    // as originais são as `COLMEIAS_DE_PALHA` primeiras do tipo, todas de antes da rodada 15 (id < 162); as outras são novas
    expect(colmeias.filter((m) => m.id < 162)).toHaveLength(COLMEIAS_DE_PALHA);
    expect(colmeias.filter((m) => m.id >= 162).length).toBeGreaterThanOrEqual(17);
    const curam = MINOR_HEALS.filter((h) => h.kind === "colmeia");
    expect(curam).toHaveLength(COLMEIAS_DE_PALHA);
    for (const h of curam) {
      expect(h.id, "só as originais curam").toBeLessThan(162);
      expect(h.hp).toBe(MEL_HEAL);
    }
    for (const m of colmeias.filter((c) => !curam.some((h) => h.id === c.id))) {
      const s = createStory();
      const { effect, events } = minorReward(s, m, all, { found: [], marksRead: [], minorsTaken: [], hp: 1, maxHp: 100 });
      expect(effect, `colmeia#${m.id}`).toEqual({ type: "stamina" });
      expect(s.xp, `colmeia#${m.id} dá XP`).toBeGreaterThan(0);
      expect(JSON.stringify(events), `colmeia#${m.id} não promete vida`).not.toMatch(/de vida/);
    }
    // e a cura do mel é o que abate poção: 6 × MEL_HEAL ÷ cura da poção
    expect(MINOR_HEAL_POTIONS).toBeCloseTo((COLMEIAS_DE_PALHA * MEL_HEAL) / T.flaskHeal, 10);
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
    const free = shrinePotions(GAME_DAYS_LIVED, BAG) + LEVEL_HEAL + MINOR_HEAL_POTIONS + LOOT_POTIONS;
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

  it("os reforços da besta custam 100, 220 e 350, a poção 25 (20 pra amiga de Sága, 30 pra quem vendeu o selo), o minério o mesmo que a poção e o primeiro dragão paga 120 (os outros, escama e XP)", () => {
    expect([...BESTA_PRICES]).toEqual([100, 220, 350]);
    expect([POTION_PRICE, POTION_PRICE_FRIEND, POTION_PRICE_ANGRY]).toEqual([25, 20, 30]);
    expect(QUEST_GOLD.selovendido).toBe(220);
    expect(ORE_PRICE).toBe(POTION_PRICE);
    expect(DRAGON_GOLD).toBe(120);
  });
});
