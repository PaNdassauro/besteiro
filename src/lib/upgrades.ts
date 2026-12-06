import { T } from "./tuning";
import { rand } from "./vec";

/** O que o besteiro carrega de uma rodada pra outra. */
export type Stats = {
  boltDamage: number;
  reload: number;
  headMult: number;
  bolts: number; // virotes por disparo; os extras saem em leque com metade do dano
  maxHp: number;
  maxStamina: number;
  maxFlasks: number;
};

export const baseStats = (): Stats => ({
  boltDamage: T.boltDamage,
  reload: T.reload,
  headMult: T.headMult,
  bolts: 1,
  maxHp: T.playerHp,
  maxStamina: T.stamina,
  maxFlasks: T.flasks,
});

/** Dano fixo que o virote pesado soma a cada virote. */
export const HEAVY_BONUS = 4;

/**
 * Quanto vale cada vantagem. Cada uma é um degrau na curva da linhagem: o leque (um virote extra), o couro (30 de vida) e o molinete valiam ~10 de 32
 * duelos cada (medido com o bot mediano na rodada 8: tirar o virote extra leva de 14 a 3 vitórias, tirar os 30 de vida de 14 a 4, tirar o molinete de 14
 * a 5) contra ~7 de um dragão novo, então o nível que trazia uma delas fazia a taxa de vitória SUBIR 2 a 3 de 16 (`lineage.besta.test.ts`: o nível 12
 * traz o segundo leque, o 13 o segundo couro). Rodada 17: a vida cresce `levelHp` a cada nível, com qualquer vantagem (o couro soma só `hideHp`, 14 e não 30),
 * e o virote extra repetido vale `fanTaper` do anterior (o 1º extra a `fanDamage` do dano, o 2º a um quarto).
 */
export const PERK = { levelHp: 4, fanDamage: 0.5, fanTaper: 0.5, hideHp: 14, winchReload: 0.8, eagleHead: 0.75, lungsStamina: 40 };

/** Fração do dano de um virote do leque: o 1º (i = 0) é cheio, o 1º extra vale `PERK.fanDamage` e cada extra seguinte `PERK.fanTaper` vezes o anterior. */
export const fanFactor = (i: number): number => (i === 0 ? 1 : PERK.fanDamage * PERK.fanTaper ** (i - 1));

export type Upgrade = { id: string; name: string; desc: string; apply: (s: Stats) => void };

const RAW_UPGRADES: readonly Upgrade[] = [
  // soma fixa: empilha sem disparar (cada uma vale um reforço de Bram) e não vira "a" vantagem
  { id: "heavy", name: "VIROTE PESADO", desc: `+${HEAVY_BONUS} de dano por virote`, apply: (s) => (s.boltDamage += HEAVY_BONUS) },
  { id: "winch", name: "MOLINETE AZEITADO", desc: "recarga 20% mais rápida", apply: (s) => (s.reload *= PERK.winchReload) },
  { id: "eagle", name: "OLHO DE ÁGUIA", desc: "crítico na cabeça +0,75x", apply: (s) => (s.headMult += PERK.eagleHead) },
  { id: "twin", name: "TIRO EM LEQUE", desc: "+1 virote por disparo (metade do dano; o seguinte, um quarto)", apply: (s) => (s.bolts += 1) },
  { id: "hide", name: "COURO REFORÇADO", desc: `+${PERK.hideHp} de vida máxima`, apply: (s) => (s.maxHp += PERK.hideHp) },
  { id: "lungs", name: "FÔLEGO DE CAÇADOR", desc: "+40 de fôlego máximo", apply: (s) => (s.maxStamina += PERK.lungsStamina) },
  { id: "flask", name: "FRASCO EXTRA", desc: "+1 frasco de cura (a bolsa leva um a mais)", apply: (s) => (s.maxFlasks += 1) },
];

/** Toda vantagem soma também a vida de nível (`PERK.levelHp`): a vida cresce um pouco a cada nível e não em um salto de 30 a cada sete (o couro soma `PERK.hideHp` por cima). */
export const UPGRADES: readonly Upgrade[] = RAW_UPGRADES.map((u) => ({ ...u, desc: `${u.desc}; +${PERK.levelHp} de vida`, apply: (s: Stats) => { u.apply(s); s.maxHp += PERK.levelHp; } }));

export function upgradeById(id: string): Upgrade | undefined {
  return UPGRADES.find((u) => u.id === id);
}

/** Sorteia `n` melhorias distintas. Devolve os ids e a próxima semente. */
export function offerUpgrades(seed: number, n = 3): [string[], number] {
  const pool = UPGRADES.map((u) => u.id);
  const picks: string[] = [];
  let s = seed;
  while (picks.length < n && pool.length > 0) {
    const [x, next] = rand(s);
    s = next;
    picks.push(...pool.splice(Math.floor(x * pool.length), 1));
  }
  return [picks, s];
}
