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
  dragonHp: 4750, // era 4800 até a rodada 16: com a vida espalhada pelos níveis (`PERK.levelHp`) o besteiro do perfil só a missão principal ganhava um ponto de vida e uma vitória levava 112 s (teto 110)
  // o clímax da missão principal dura ~45 s com o besteiro equipado e ~85 s com o de só a missão principal (lineage.test.ts)
  // a arena (`?arena`) começa com o besteiro de base (dano 12): com a vida cheia o primeiro dragão levava mais de 200 s
  // de jogo perfeito. 16% dão ~35 s, o ritmo de antes
  arenaHpScale: 0.16,
  orbitR: 24,
  orbitH: 11,
  ringInside: 0.5, // quanto (m) a ESFERA do corpo do dragão (cabeça e vértebras) pode entrar, em planta, na CAIXA de um menir do anel: ele desvia em planta, não sobe; Infinity desliga. Era a folga de 0,3 m do centro da vértebra ao círculo que cercava a pedra: a esfera de 1,5 m da cabeça entrava até 1,2 m na pedra (348 de 672 rasantes passavam de 0,3 m). Com a caixa e a esfera a 0,5 m, o jogador de costas numa pedra perde os golpes que `dragon.back.test.ts` mede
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
  roundDamage: 0.215, // era 0,26 antes de o rasante passar a acertar (`tools/calibra-dragao.ts`), 0,23 até a rodada 16 (rodada 17: 0,215, com `roundHaste` 0,3 e `roundTell` 0,0255, junto da vantagem em degraus menores de `upgrades.ts`)
  roundHaste: 0.3, // era 0,33 até a rodada 16, 0,25 (0,35 antes do rasante): com o sopro evitável andando, a pressa cobra a diferença
  maxHaste: 3.8, // pressa = menos tempo entre um ataque e outro (teto folgado: a rodada 9 chega a 3,0)
  maxFireHaste: 1.8, // o sopro acelera só até aqui (a pressa maior vira intervalo menor entre ataques)
  holdMax: 0.6, // espera máxima (s) depois da pose de aviso, sorteada a cada sopro e rasante: quem esquiva por contagem erra
  holdFloor: 0.4, // fração de `holdMax` abaixo da qual a espera sorteada não cai: a espera vai de 0,4 a 1 vez `holdMax` (0,24 a 0,6 s a partir da rodada 5). Sem piso (0), um terço dos rasantes saía quase sem espera e a contagem os esquivava; com ele o contador leva ao menos o dobro dos golpes de quem reage em cada rodada de 5 a 9 (`lineage.count.test.ts`)
  holdRamp: 4, // a espera cresce de 0 (rodada 1) até `holdMax` nesta quantidade de rodadas (rodada 3 já espera 0,3 s; era 8: só chegava a 0,6 s na 9)
  roundTell: 0.0255, // o aviso (sopro e rasante) encurta 2,55% por rodada (era 5%, e 3% até a rodada 16: o lento caía a 0 vitórias na rodada 9 contra o Negro)...
  minTell: 0.75, // ...até 75% do original (do Negro, 0,9 × isso), ainda legível (a rodada 9 fica em 80%)
} as const;
