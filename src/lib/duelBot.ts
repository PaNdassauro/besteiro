import { makeBot, PERFECT_BOT, type BotOptions, type BotSkill } from "./bot";
import { createDragon, isHolding } from "./dragon";
import { createGame, step, type State } from "./game";
import { createPlayer } from "./player";
import { ACTOR, type ActorKind } from "./rpg/actors";
import { BESTA_MAX, BOLT_BONUS_STEP, dragonXp, duelBoltDamage, MANOPLA_MULT, MAX_LEVEL, QUEST_XP, SCALE_ARMOR_MULT, SCALE_ARMOR_PRICES, SCALE_DEBT_MAX, xpForLevel } from "./rpg/story";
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

/**
 * COMO O BESTEIRO CHEGA ao duelo. `beginDuel` entra com a vida e os frascos que o besteiro tem na hora (copia o
 * jogador do mundo), então o bot entra do mesmo jeito que um jogador típico: com a vida cheia (bebeu antes de acender
 * o braseiro) e um frasco a menos que a bolsa (gastou um na subida do pico). Suposição declarada, não medida.
 */
export const ARRIVAL_FLASKS_SPENT = 1;

/** O que o besteiro leva pra um duelo. */
export type Loadout = { stats: Stats; boltBonus: number; dmgTaken: number; flasks: number; level: number; pedra: boolean };

export type DuelResult = {
  won: boolean;
  died: boolean;
  seconds: number;
  damage: number;
  potions: number;
  hits: number;
  maxHit: number;
  /** Dano que o bot deu na cabeça (acerto crítico) e a parte dele que caiu com o dragão segurando a pose (`isHolding`). */
  headDamage: number;
  holdHeadDamage: number;
  /** Cada rasante do duelo, na ordem: a espera sorteada depois do aviso (s) e se ele acertou o bot (por golpe, não por vitória). */
  swoops: SwoopLog[];
};

/** Um rasante do duelo: a espera (`hold`) que o dragão sorteou e se o golpe levou o bot. */
export type SwoopLog = { hold: number; hit: boolean };

/** Jogador que acabou o vale (todos os abates e missões) antes do primeiro dragão: o XP que isso soma. */
export function valleyXp(kinds: readonly ActorKind[]): number {
  return kinds.reduce((a, k) => a + ACTOR[k].xp, 0) + Object.values(QUEST_XP).reduce((a, b) => a + b, 0) - QUEST_XP.linhagem;
}

/**
 * PERFIL "SÓ A MISSÃO PRINCIPAL": quem vai direto de Odila ao cume e só faz o que a linhagem pede. Suposições
 * (declaradas, não medidas): mata 3 lobos na estrada do Pico, os 4 mortos do túmulo e o Guardião, e entrega a Pedra a
 * Odila (+80 de XP). Não fala com Bram (nenhum reforço), não pega a Manopla, não faz missão paralela nem forja couraça
 * (ainda não matou dragão), chega ao cume com a vida cheia e um frasco a menos, como o perfil do vale fechado. O que
 * o separa do vale fechado é o equipamento: sem reforço, o virote só tem o bônus da Pedra (`PEDRA_BOLT_BONUS`, +8 por cima das vantagens).
 */
export const MAIN_ONLY_KILLS: readonly ActorKind[] = ["lobo", "lobo", "lobo", "morto", "morto", "morto", "morto", "guardiao"];
export const MAIN_ONLY_XP = MAIN_ONLY_KILLS.reduce((a, k) => a + ACTOR[k].xp, 0) + 80;

/** O equipamento do perfil "só a missão principal" na rodada 1: sem reforço de Bram, sem Manopla, sem couraça. */
export const mainOnlyLoad = (): Loadout => loadoutAt(1, MAIN_ONLY_XP, { besta: 0, manopla: false });

/** XP total na largada da rodada `round`: o vale, mais cada dragão anterior (o primeiro fecha a missão: +200). */
export function xpAtRound(round: number, baseXp: number): number {
  let xp = baseXp;
  for (let r = 1; r < round; r++) xp += r === 1 ? 200 : dragonXp(r);
  return xp;
}

/**
 * Camadas de couraça de quem tem `earned` escamas ganhas e já perdeu `lost` duelos (cada derrota leva uma escama; sem
 * escama sobrando vira dívida, até `SCALE_DEBT_MAX`, que se paga antes de comprar). Compra a camada mais barata que
 * puder, em ordem. Aproximação: as compras acontecem depois das perdas (quem forjou antes só deve mais).
 */
export function armorTiers(earned: number, lost = 0): number {
  let left = Math.max(0, earned - Math.min(lost, earned + SCALE_DEBT_MAX));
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
 * em rodízio na ordem de `UPGRADES`; os 3 reforços de Bram; Manopla; uma escama por dragão abatido (menos as perdidas
 * nas `deaths` derrotas anteriores), gasta em couraça. Chega como em `ARRIVAL_FLASKS_SPENT`.
 */
export function loadoutAt(round: number, baseXp: number, opts: { manopla?: boolean; deaths?: number; besta?: number } = {}): Loadout {
  const manopla = opts.manopla ?? true;
  const xp = xpAtRound(round, baseXp);
  let level = 1;
  while (level < MAX_LEVEL && xp >= xpForLevel(level + 1)) level++;
  const stats = baseStats();
  for (let i = 0; i < level - 1; i++) UPGRADES[i % UPGRADES.length].apply(stats);
  const armor = armorTiers(round - 1, opts.deaths ?? 0);
  return {
    stats,
    boltBonus: Math.min(BESTA_MAX, opts.besta ?? BESTA_MAX) * BOLT_BONUS_STEP,
    pedra: true,
    dmgTaken: (manopla ? MANOPLA_MULT : 1) * SCALE_ARMOR_MULT ** armor,
    flasks: Math.max(0, stats.maxFlasks - ARRIVAL_FLASKS_SPENT),
    level,
  };
}

/** Joga um duelo da rodada `round` com a semente `seed`, do primeiro passo até a vitória, a morte ou o limite. */
export function botDuel(round: number, seed: number, load: Loadout, skill: BotSkill = PERFECT_BOT, opts: BotOptions = {}): DuelResult {
  const s: State = createGame(seed);
  s.stats = { ...load.stats, boltDamage: duelBoltDamage(load.stats.boltDamage, load.boltBonus, load.pedra) };
  s.player = createPlayer(s.stats);
  s.player.flasks = load.flasks;
  s.round = round;
  s.dragon = createDragon(round);
  s.dmgTaken = load.dmgTaken;
  const bot = makeBot(skill, seed, opts);
  let damage = 0;
  let potions = 0;
  let hits = 0;
  let maxHit = 0;
  let headDamage = 0;
  let holdHeadDamage = 0;
  const swoops: SwoopLog[] = [];
  let prevMode = s.dragon.mode;
  let swoopHold = 0;
  const steps = Math.round(DUEL_LIMIT_SECONDS / DT);
  for (let i = 0; i < steps && s.status === "playing"; i++) {
    step(s, bot(s), DT);
    // um rasante começa no aviso (a espera já está sorteada) e acaba quando a cabeça deixa o voo
    if (s.dragon.mode === "swoopTell" && prevMode !== "swoopTell") swoopHold = s.dragon.hold;
    if (prevMode === "swoop" && s.dragon.mode !== "swoop") swoops.push({ hold: swoopHold, hit: s.dragon.struck });
    prevMode = s.dragon.mode;
    for (const e of s.events) {
      if (e.type === "hurt") {
        damage += e.dmg;
        hits++;
        maxHit = Math.max(maxHit, e.dmg);
      }
      else if (e.type === "drink") potions++;
      else if (e.type === "hit" && e.crit) {
        headDamage += e.dmg;
        if (isHolding(s.dragon)) holdHeadDamage += e.dmg;
      }
    }
  }
  // o duelo acabou no meio de um rasante (o bot morreu nele, ou o dragão): ele conta
  if (prevMode === "swoop") swoops.push({ hold: swoopHold, hit: s.dragon.struck });
  return { won: s.status === "won", died: s.status === "lost", seconds: s.time, damage, potions, hits, maxHit, headDamage, holdHeadDamage, swoops };
}

/** Fração da reserva de vida (vida máxima + a cura de todos os frascos) que o duelo consumiu: 0 = intocado, 1 = esgotado. */
export const pressure = (r: DuelResult, load: Loadout): number => r.damage / (load.stats.maxHp + load.flasks * T.flaskHeal);

export type RoundStats = {
  wins: number;
  n: number;
  pressure: number;
  damage: number;
  /** Vida perdida em média, em fração da vida máxima (passa de 1 quando se bebe frasco). */
  lifeLost: number;
  hits: number;
  potions: number;
  seconds: number;
  /** A luta vencida mais longa, em segundos (0 se ninguém venceu). */
  longestWin: number;
  /** Derrotas esperadas até chegar a esta rodada (entram em `loadoutAt` como escamas perdidas). */
  deathsBefore: number;
};

/** Joga o duelo em várias sementes e resume: vitórias, pressão média, dano médio, golpes levados e duração. */
export function measureRound(round: number, seeds: readonly number[], baseXp: number, skill: BotSkill = PERFECT_BOT, deaths = 0, opts: BotOptions = {}): RoundStats {
  return measureLoad(round, seeds, loadoutAt(round, baseXp, { deaths: Math.round(deaths) }), skill, deaths, opts);
}

/** O mesmo resumo, com um equipamento dado (perfis como o de "só a missão principal", `mainOnlyLoad`). */
export function measureLoad(round: number, seeds: readonly number[], load: Loadout, skill: BotSkill = PERFECT_BOT, deaths = 0, opts: BotOptions = {}): RoundStats {
  const rs = seeds.map((seed) => botDuel(round, seed, load, skill, opts));
  const mean = (f: (r: DuelResult) => number): number => rs.reduce((a, r) => a + f(r), 0) / rs.length;
  return {
    wins: rs.filter((r) => r.won).length,
    n: rs.length,
    pressure: mean((r) => pressure(r, load)),
    damage: mean((r) => r.damage),
    lifeLost: mean((r) => r.damage) / load.stats.maxHp,
    hits: mean((r) => r.hits),
    potions: mean((r) => r.potions),
    seconds: mean((r) => r.seconds),
    longestWin: Math.max(0, ...rs.filter((r) => r.won).map((r) => r.seconds)),
    deathsBefore: deaths,
  };
}

/**
 * A linhagem de 1 até `rounds`, uma rodada depois da outra: cada derrota esperada (1 − p) ÷ p por vitória, com p a
 * taxa de vitória da rodada, vira escama perdida nas rodadas seguintes (a regra de morte no duelo).
 */
export function measureLineage(rounds: number, seeds: readonly number[], baseXp: number, skill: BotSkill = PERFECT_BOT): RoundStats[] {
  const out: RoundStats[] = [];
  let deaths = 0;
  for (let r = 1; r <= rounds; r++) {
    const m = measureRound(r, seeds, baseXp, skill, deaths);
    out.push(m);
    const p = m.wins / m.n;
    deaths += p > 0 ? (1 - p) / p : SCALE_DEBT_MAX;
  }
  return out;
}

/**
 * ORÇAMENTO de dano dos duelos de dragão das rodadas 1 a 3 (`DRAGON_ROUNDS_PLAYED` de `economy.test.ts`), somado, que o design de ouro supõe que
 * o bot mediano leve (vida, já com equipamento, vantagens e couraça descontados). É uma constante de DESIGN, não uma
 * medida: assim mexer na curva do dragão (`tuning.ts`) não derruba `economy.test.ts`. Quem garante que o dragão de verdade
 * cumpre o orçamento é `lineage.test.ts` ("o dano do mediano nas rodadas 1 a 3 fica na faixa do orçamento"); se a curva sair da faixa, ou se recalibra o dragão ou se revisa o orçamento e esta conta.
 */
export const DUEL_DAMAGE_BUDGET = 330;
