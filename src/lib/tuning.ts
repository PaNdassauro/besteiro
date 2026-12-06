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
  dragonHp: 4800, // o clímax da missão principal dura ~45 s com o besteiro equipado e ~85 s com o de só a missão principal (lineage.test.ts)
  // a arena (`?arena`) começa com o besteiro de base (dano 12): com a vida cheia o primeiro dragão levava mais de 200 s
  // de jogo perfeito. 16% dão ~35 s, o ritmo de antes
  arenaHpScale: 0.16,
  orbitR: 24,
  orbitH: 11,
  ringMargin: 0.3, // folga (m) que a cabeça e o corpo do dragão guardam do círculo que cerca a planta de um menir do anel: eles desviam em planta, não sobem; 0 desliga. Era 1: o jogador de costas numa pedra (a 1,6 m do centro dela) ficava dentro da zona e o rasante perdia 4,9% dos golpes (medido: 0,3 dá 2,5%, 0,4 dá 3,2%)
  fireSpeed: 24,
  fireDamage: 9,
  fireR: 1.0,
  fireLead: 0.2, // fração do passo do jogador que a mira do sopro antecipa (era 0,6): andar de lado, mesmo mirando (3,6 m/s), escapa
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
  // cada rodada o dragão volta mais forte. A dificuldade vem mais de pressa (intervalo entre ataques) e aviso mais
  // curto do que de vida, e NÃO do dano de um golpe (nenhum passa de 60% da vida cheia do besteiro equipado).
  // Calibrado com três bots, rodadas 1 a 9 (lineage.test.ts): o perfeito vence sempre; o mediano e o lento vencem
  // quase sempre até a 3 e depois vencem cada vez menos (a pressa segue subindo até a 9,
  // não trava na 5): o mediano cai de 16 a 7 vitórias de 16, sem subir. A vida do dragão cresce pouco por rodada: a
  // luta encurta conforme o besteiro se equipa (e a Pedra de Brasa soma +8 de dano no duelo).
  roundHp: 0.1,
  roundDamage: 0.23, // era 0,26 antes de o rasante passar a acertar (`tools/calibra-dragao.ts`)
  roundHaste: 0.33, // era 0,25 (0,35 antes do rasante): com o sopro evitável andando, a pressa cobra a diferença
  maxHaste: 3.8, // pressa = menos tempo entre um ataque e outro (teto folgado: a rodada 9 chega a 3,0)
  maxFireHaste: 1.8, // o sopro acelera só até aqui (a pressa maior vira intervalo menor entre ataques)
  holdMax: 0.6, // espera máxima (s) depois da pose de aviso, sorteada a cada sopro e rasante: quem esquiva por contagem erra
  holdFloor: 0.4, // fração de `holdMax` abaixo da qual a espera sorteada não cai: a espera vai de 0,4 a 1 vez `holdMax` (0,24 a 0,6 s a partir da rodada 5). Sem piso (0), um terço dos rasantes saía quase sem espera e a contagem os esquivava; com ele o contador leva ao menos o dobro dos golpes de quem reage em cada rodada de 5 a 9 (`lineage.count.test.ts`)
  holdRamp: 4, // a espera cresce de 0 (rodada 1) até `holdMax` nesta quantidade de rodadas (rodada 3 já espera 0,3 s; era 8: só chegava a 0,6 s na 9)
  roundTell: 0.03, // o aviso (sopro e rasante) encurta 3% por rodada (era 5%)...
  minTell: 0.75, // ...até 75% do original (do Negro, 0,9 × isso), ainda legível (a rodada 9 fica em 76%)
} as const;
