import { makeBot, PERFECT_BOT, type BotSkill } from "./bot";
import { createDragon } from "./dragon";
import { createGame, step, type State } from "./game";
import { createPlayer } from "./player";
import { ACTOR, type ActorKind } from "./rpg/actors";
import { BESTA_MAX, BOLT_BONUS_STEP, dragonXp, MANOPLA_MULT, MAX_LEVEL, QUEST_XP, SCALE_ARMOR_MULT, SCALE_ARMOR_PRICES, xpForLevel } from "./rpg/story";
import { T } from "./tuning";
import { baseStats, UPGRADES, type Stats } from "./upgrades";

/**
 * Duelo do dragão jogado pelo bot da arena, com o equipamento que o besteiro teria na rodada: serve de MEDIDA
 * (dano que o bot leva, poções que bebe, se vence) pro modelo de economia e pra prova de que a linhagem não é
 * passeio nem muro. Puro: não usa o mundo; monta o mesmo duelo que `beginDuel` (stats, rodada, dano recebido, frascos).
 */

/** Passo fixo do jogo. */
const DT = 1 / 120;
/** O duelo que passa disto sem vitória nem morte conta como não vencido (a arena real não tem relógio). */
export const DUEL_LIMIT_SECONDS = 240;

/** O que o besteiro leva pra um duelo. */
export type Loadout = { stats: Stats; boltBonus: number; dmgTaken: number; flasks: number };

export type DuelResult = { won: boolean; died: boolean; seconds: number; damage: number; potions: number; hits: number; maxHit: number };

/** Jogador que acabou o vale (todos os abates e missões) antes do primeiro dragão: o XP que isso soma. */
export function valleyXp(kinds: readonly ActorKind[]): number {
  return kinds.reduce((a, k) => a + ACTOR[k].xp, 0) + Object.values(QUEST_XP).reduce((a, b) => a + b, 0) - QUEST_XP.linhagem;
}

/** XP total na largada da rodada `round`: o vale, mais cada dragão anterior (o primeiro fecha a missão: +200). */
export function xpAtRound(round: number, baseXp: number): number {
  let xp = baseXp;
  for (let r = 1; r < round; r++) xp += r === 1 ? 200 : dragonXp(r);
  return xp;
}

/** Escamas gastas em couraça por quem guardou as `scales` primeiras (compra a camada mais barata que puder, em ordem). */
export function armorTiers(scales: number): number {
  let left = scales;
  let tiers = 0;
  for (const price of SCALE_ARMOR_PRICES) {
    if (left < price) break;
    left -= price;
    tiers++;
  }
  return tiers;
}

/**
 * O equipamento na rodada `round`, sem atalho: nível pelo XP (`xpForLevel`), uma vantagem por nível ganho, escolhidas
 * em rodízio na ordem de `UPGRADES`; os 3 reforços de Bram; Manopla; uma escama por dragão abatido, gasta em couraça.
 */
export function loadoutAt(round: number, baseXp: number, opts: { manopla: boolean } = { manopla: true }): Loadout {
  const xp = xpAtRound(round, baseXp);
  let level = 1;
  while (level < MAX_LEVEL && xp >= xpForLevel(level + 1)) level++;
  const stats = baseStats();
  for (let i = 0; i < level - 1; i++) UPGRADES[i % UPGRADES.length].apply(stats);
  const armor = armorTiers(round - 1);
  return {
    stats,
    boltBonus: BESTA_MAX * BOLT_BONUS_STEP,
    dmgTaken: (opts.manopla ? MANOPLA_MULT : 1) * SCALE_ARMOR_MULT ** armor,
    flasks: stats.maxFlasks,
  };
}

/** Joga um duelo da rodada `round` com a semente `seed`, do primeiro passo até a vitória, a morte ou o limite. */
export function botDuel(round: number, seed: number, load: Loadout, skill: BotSkill = PERFECT_BOT): DuelResult {
  const s: State = createGame(seed);
  s.stats = { ...load.stats, boltDamage: load.stats.boltDamage + load.boltBonus };
  s.player = createPlayer(s.stats);
  s.player.flasks = load.flasks;
  s.round = round;
  s.dragon = createDragon(round);
  s.dmgTaken = load.dmgTaken;
  const bot = makeBot(skill, seed);
  let damage = 0;
  let potions = 0;
  let hits = 0;
  let maxHit = 0;
  const steps = Math.round(DUEL_LIMIT_SECONDS / DT);
  for (let i = 0; i < steps && s.status === "playing"; i++) {
    step(s, bot(s), DT);
    for (const e of s.events) {
      if (e.type === "hurt") {
        damage += e.dmg;
        hits++;
        maxHit = Math.max(maxHit, e.dmg);
      }
      else if (e.type === "drink") potions++;
    }
  }
  return { won: s.status === "won", died: s.status === "lost", seconds: s.time, damage, potions, hits, maxHit };
}

/** Fração da reserva de vida (vida máxima + a cura de todos os frascos) que o duelo consumiu: 0 = intocado, 1 = esgotado. */
export const pressure = (r: DuelResult, load: Loadout): number => r.damage / (load.stats.maxHp + load.flasks * T.flaskHeal);

export type RoundStats = { wins: number; n: number; pressure: number; damage: number; hits: number; potions: number; seconds: number };

/** Joga o duelo em várias sementes e resume: vitórias, pressão média, dano médio, golpes levados e duração. */
export function measureRound(round: number, seeds: readonly number[], baseXp: number, skill: BotSkill = PERFECT_BOT): RoundStats {
  const load = loadoutAt(round, baseXp);
  const rs = seeds.map((seed) => botDuel(round, seed, load, skill));
  const mean = (f: (r: DuelResult) => number): number => rs.reduce((a, r) => a + f(r), 0) / rs.length;
  return {
    wins: rs.filter((r) => r.won).length,
    n: rs.length,
    pressure: mean((r) => pressure(r, load)),
    damage: mean((r) => r.damage),
    hits: mean((r) => r.hits),
    potions: mean((r) => r.potions),
    seconds: mean((r) => r.seconds),
  };
}
