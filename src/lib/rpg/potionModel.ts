import { T } from "../tuning";
import { ACTOR, type ActorKind } from "./actors";
import { SHRINE_REFILL_MAX } from "../overworld";
import { MARCOS_FLASKS } from "./minorRewards";

/**
 * Modelo escrito de quantas poções uma partida inteira compra (entra no teste de economia no lugar de um número
 * escolhido a dedo). A conta é: dano que um jogador mediano leva na partida ÷ cura de uma poção, menos o que o
 * santuário (dias vividos) e o saque dão de graça.
 *
 * Premissas, todas em constante com nome pra mudar num lugar só:
 */

/**
 * Quantos golpes de cada tipo um jogador mediano LEVA por inimigo enfrentado (não é o total de golpes que o
 * inimigo desfere: o resto é esquivado ou morre antes de chegar). Fracionário de propósito: é uma média.
 * Chefe e guardião pedem várias rodadas de golpe e apanha-se mais.
 */
export const HITS_TAKEN_PER_FOE: Readonly<Record<ActorKind, number>> = {
  lobo: 0.75, // rápido e em bando: sempre alguém alcança
  bandido: 0.75,
  arqueiro: 0.6, // dá pra esquivar a flecha, mas não a de longe
  morto: 0.75,
  chefe: 2.5,
  guardiao: 3.5,
};

/** Duração declarada de uma partida inteira, em dias vividos (1 dia = `DAY_SECONDS` = 16 min: ~1h30 de jogo). */
export const GAME_DAYS_LIVED = 6;
/**
 * Santuários visitados por dia vivido. O vale tem vários, mas o besteiro só passa por um por rota: contar todos
 * seria supor que ele atravessa o mapa por água de graça.
 */
export const SHRINE_VISITS_PER_DAY = 1;
/** Frascos que sobram na bolsa quando o jogador chega a um santuário: a visita enche só o que faltava. */
export const FLASKS_LEFT_ON_ARRIVAL = 1;
/**
 * Frascos que a bolsa leva no fim: os 3 de base, um por vantagem "frasco extra" e o +1 permanente de quem leu
 * os 12 marcos (`MARCOS_FLASKS`). A visita ao santuário enche o que falta, até `SHRINE_REFILL_MAX`.
 */
export const bagSize = (flaskPerks: number, marcosRead: boolean): number => T.flasks + flaskPerks + (marcosRead ? MARCOS_FLASKS : 0);

/** Um grupo de inimigos de um mesmo tipo e quantas vezes ele é enfrentado (quem renasce volta a ser abatido). */
export type FoeGroup = { kind: ActorKind; n: number; fights: number };

/** Dano esperado de uma partida: inimigos × dano do golpe × golpes que um mediano leva × vezes enfrentado. */
export function expectedDamage(groups: readonly FoeGroup[]): number {
  return groups.reduce((sum, g) => sum + g.n * g.fights * ACTOR[g.kind].damage * HITS_TAKEN_PER_FOE[g.kind], 0);
}

/**
 * Poções que o santuário dá numa partida de `days` dias vividos, com a bolsa de `bag` frascos: cada visita enche o
 * que falta (`bag − FLASKS_LEFT_ON_ARRIVAL`), mas no máximo `SHRINE_REFILL_MAX` (a regra do santuário em `overworld.ts`).
 */
export const shrinePotions = (days: number, bag: number): number =>
  days * SHRINE_VISITS_PER_DAY * Math.min(SHRINE_REFILL_MAX, Math.max(0, bag - FLASKS_LEFT_ON_ARRIVAL));

/**
 * Cura de graça de subir de nível: cada nível ganho cura `hpPerLevel` de vida (a regra de `choosePerk`), que
 * seria `hpPerLevel ÷ cura da poção` poções. Se a regra voltar a curar tudo, o número sobe e o teste de economia reclama.
 */
export const levelHealPotions = (levels: number, hpPerLevel: number): number => (levels * hpPerLevel) / T.flaskHeal;

/**
 * Poções que uma partida inteira COMPRA (nunca negativo): dano ÷ cura da poção, menos o que vem de graça:
 * santuário (`bag` cheia a cada dia vivido), saque e cura de nível.
 * `extraDamage`: dano que não vem dos grupos de inimigos do vale (o duelo do dragão, medido com o bot mediano).
 */
export function potionsBought(
  groups: readonly FoeGroup[],
  opts: { days: number; bag: number; lootPotions: number; levelHeal: number; extraDamage?: number },
): number {
  const needed = (expectedDamage(groups) + (opts.extraDamage ?? 0)) / T.flaskHeal;
  return Math.max(0, needed - shrinePotions(opts.days, opts.bag) - opts.lootPotions - opts.levelHeal);
}
