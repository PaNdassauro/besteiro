import { T } from "../tuning";
import { ACTOR, type ActorKind } from "./actors";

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
/**
 * Quantos frascos cada visita realmente enche. A bolsa começa com 3 e o jogador chega ao santuário com ~1 frasco
 * ainda: a visita devolve 2 em média, não a bolsa inteira.
 */
export const FLASKS_REFILLED_PER_VISIT = 2;

/** Um grupo de inimigos de um mesmo tipo e quantas vezes ele é enfrentado (quem renasce volta a ser abatido). */
export type FoeGroup = { kind: ActorKind; n: number; fights: number };

/** Dano esperado de uma partida: inimigos × dano do golpe × golpes que um mediano leva × vezes enfrentado. */
export function expectedDamage(groups: readonly FoeGroup[]): number {
  return groups.reduce((sum, g) => sum + g.n * g.fights * ACTOR[g.kind].damage * HITS_TAKEN_PER_FOE[g.kind], 0);
}

/** Poções que o santuário dá numa partida de `days` dias vividos. */
export const shrinePotions = (days: number): number => days * SHRINE_VISITS_PER_DAY * FLASKS_REFILLED_PER_VISIT;

/**
 * Poções que uma partida inteira COMPRA (nunca negativo): dano ÷ cura da poção, menos santuário e saque.
 * `extraDamage`: dano que não vem dos grupos de inimigos do vale (o duelo do dragão, medido com o bot).
 */
export function potionsBought(groups: readonly FoeGroup[], opts: { days: number; lootPotions: number; extraDamage?: number }): number {
  const needed = (expectedDamage(groups) + (opts.extraDamage ?? 0)) / T.flaskHeal;
  return Math.max(0, needed - shrinePotions(opts.days) - opts.lootPotions);
}
