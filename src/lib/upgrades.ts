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

export type Upgrade = { id: string; name: string; desc: string; apply: (s: Stats) => void };

export const UPGRADES: readonly Upgrade[] = [
  // soma fixa: empilha sem disparar (cada uma vale um reforço de Bram) e não vira "a" vantagem
  { id: "heavy", name: "VIROTE PESADO", desc: `+${HEAVY_BONUS} de dano por virote`, apply: (s) => (s.boltDamage += HEAVY_BONUS) },
  { id: "winch", name: "MOLINETE AZEITADO", desc: "recarga 20% mais rápida", apply: (s) => (s.reload *= 0.8) },
  { id: "eagle", name: "OLHO DE ÁGUIA", desc: "crítico na cabeça +0,75x", apply: (s) => (s.headMult += 0.75) },
  { id: "twin", name: "TIRO EM LEQUE", desc: "+1 virote por disparo (metade do dano)", apply: (s) => (s.bolts += 1) },
  { id: "hide", name: "COURO REFORÇADO", desc: "+30 de vida máxima", apply: (s) => (s.maxHp += 30) },
  { id: "lungs", name: "FÔLEGO DE CAÇADOR", desc: "+40 de fôlego máximo", apply: (s) => (s.maxStamina += 40) },
  { id: "flask", name: "FRASCO EXTRA", desc: "+1 frasco de cura (a bolsa leva um a mais)", apply: (s) => (s.maxFlasks += 1) },
];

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
