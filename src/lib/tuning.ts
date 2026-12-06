/** Todos os números de balanceamento num lugar só. Unidades: metros, segundos. */
export const T = {
  arenaR: 34,
  gravity: 22,

  // besteiro
  eyeH: 1.65,
  bodyH: 0.9, // centro do corpo, alvo dos ataques
  bodyR: 0.6,
  playerHp: 100,
  runSpeed: 7.5,
  aimSpeed: 3.6,
  groundAccel: 70,
  airAccel: 18,
  jumpV: 8.2,
  stamina: 100,
  staminaRegen: 28,
  dashCost: 30,
  dashSpeed: 24,
  dashTime: 0.18,
  dashCooldown: 0.55,
  dashIframes: 0.3,
  hurtIframes: 0.35,
  flasks: 3,
  flaskHeal: 45,
  flaskTime: 0.8,
  focusTime: 6, // quanto dura o foco de uma esquiva perfeita
  focusMult: 2,

  // besta
  reload: 0.75,
  boltSpeed: 80,
  boltGravity: 6,
  boltDamage: 12,
  headMult: 2.5,
  boltTtl: 4,

  // dragão
  dragonHp: 520,
  orbitR: 24,
  orbitH: 11,
  fireSpeed: 24,
  fireDamage: 9,
  fireR: 1.0,
  fireTtl: 3,
  swoopSpeed: 36,
  swoopDamage: 25,
  waveSpeed: 15,
  waveDamage: 20,
  waveHeight: 0.9, // pule mais alto que isso pra passar por cima
  waveMaxR: 60,
  burnR: 1.7,
  burnTtl: 3.5,
  burnDamage: 4,
  burnHeight: 0.5, // acima disso (pulando) o fogo do chão não pega
  maxBurns: 60,
  // cada rodada o dragão volta mais forte. A dificuldade vem de vida, pressa e aviso mais curto, NÃO do dano de um
  // golpe (nenhum golpe passa de 60% da vida do besteiro equipado: lineage.test.ts). Calibrado com dois bots
  // (o perfeito vence sempre até a rodada 9; o mediano sua na 5 e perde parte das vezes na 9).
  roundHp: 2.3,
  roundDamage: 0.3,
  roundHaste: 0.15,
  maxHaste: 2.2,
  roundTell: 0.05, // o aviso (sopro e rasante) encurta 5% por rodada...
  minTell: 0.6, // ...até 60% do original, ainda legível
} as const;
