# besteiro — action RPG em ASCII 3D

Primeira pessoa: um besteiro, uma besta, uma linhagem de dragões-chefe. O mundo é 3D de verdade (three.js);
um filtro de pós-processamento troca cada célula da tela por um dos 95 ASCII imprimíveis, escolhido pela tinta
real do glifo na fonte, com traços (`| / - \`) nas silhuetas e quinas.
Referências de estilo: o vídeo do ouroboros e o gato-moeda. Referência técnica: o shader ASCII do Acerola
(o nosso vai além em glifos e cor, e tira o contorno de profundidade e normais em vez do brilho).

## Rodar
```
npm install
npm run dev        # http://localhost:5190   (?demo: o bot joga sozinho · ?seed=N fixa a luta · ?aim: pose de mira ·
                   #  ?demo&zoo: câmera orbitando o dragão de perto, pra conferir o modelo)
npm run typecheck  # o build do Vite não checa tipos
npm test           # vitest
npm run build
```

Controles: WASD andar · mouse olhar · clique atirar · botão direito mirar · espaço pular · shift esquivar ·
Q frasco · 1/2/3 escolhe melhoria · `-`/`=` tamanho do glifo · E contorno · M som · R recomeça (morto).

## O jogo
- Luta de chefe soulslike: o dragão avisa antes de cada ataque (sopro de fogo, rasante; enfurecido na metade da
  vida, pouso com onda de choque). Bola de fogo que cai deixa o chão em chamas por alguns segundos.
- Esquiva perfeita: um golpe que cai na janela da esquiva não fere, desacelera o tempo, arma a besta e dá foco
  (o próximo virote sai dobrado). Frasco de cura: o gole te deixa lento e sem atirar; a cura só vem no fim.
- Rodadas: cada vitória oferece 1 de 3 melhorias e traz um dragão de outra linhagem, com mais vida, dano e pressa.

## Como funciona
- `src/lib/` — a simulação inteira, pura (sem DOM, sem three), com passo fixo de 1/120 s e semente:
  - `game.ts` — estado, `step(state, input, dt)`, besta, virotes, fogo, chão em chamas, ondas, eventos,
    `chooseUpgrade` (próxima rodada).
  - `player.ts` — movimento, pulo, esquiva, fôlego, frasco, foco.
  - `dragon.ts` — o chefe: corrente de vértebras que segue a cabeça + máquina de estados; escala por rodada.
  - `upgrades.ts` — atributos do besteiro e as melhorias. `kinds.ts` — linhagens (nome e cores por rodada).
  - `bot.ts` — besteiro automático: prova nos testes que a luta é vencível e alimenta o `?demo`.
  - `glyphs.ts` — conjunto de glifos, tabela brilho → glifo (`buildLut`) e regra do traço de contorno.
  - `tuning.ts` — todo número de balanceamento.
- `src/render/ascii.ts` — o filtro. Dois passes num alvo de 2×2 texels por célula (cor; normais + profundidade)
  e um shader: glifo pelo brilho (com tremor fixo por célula, pra dar grão), traço onde a segunda derivada de
  1/profundidade dispara (silhueta, zero em planos) ou a normal vira mais de 90° (quina; limiar alto de
  propósito: mais baixo, um modelo detalhado vira só traço e perde o sombreado), cor da célula saturada, moldura
  (vinheta, perigo, foco). Quem brilha sem volume (estrelas, fogo, faíscas) fica na camada `NO_OUTLINE_LAYER`.
- `src/render/view.ts` — só desenha o estado (cenário, efeitos, câmera, paleta).
  `src/render/dragonModel.ts` — o dragão: 40 anéis sobre a curva da espinha (`spineAt`), cabeça articulada,
  asas de morcego posadas por `wingPose(batida, recolhimento)`, pernas que recolhem no voo.
  `src/render/textures.ts` — texturas procedurais em canvas.
  `src/render/crossbow.ts` — a arbalesta: `pose(recarga, foco)` curva o arco, puxa a corda, gira o molinete.
- `src/main.ts` — entrada (pointer lock), laço (câmera lenta e travada de impacto), HUD em DOM, recorde em
  localStorage. `src/sfx.ts` — sons sintetizados (WebAudio).

## Convenções
- TypeScript estrito, sem `any`. Regra de jogo mora em `src/lib` com teste; `render/` só desenha.
- Mudou balanceamento? `npm test` precisa continuar provando: parado morre, o bot vence em várias sementes e
  chega ao terceiro dragão.
- `npm run typecheck` e `npm test` antes de dar algo por pronto; conferir no navegador com screenshot (`?demo`).
- Teste longo: uma asserção sobre o agregado, não uma por passo (130 mil `expect` estouram o tempo limite).
- Lições em `tasks/lessons.md`.
