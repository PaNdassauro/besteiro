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
} as const;
