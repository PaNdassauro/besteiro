# besteiro — action RPG em ASCII 3D

Protótipo em primeira pessoa: um besteiro, uma besta, um dragão-chefe. O mundo é 3D de verdade (three.js);
um passe de pós-processamento troca cada célula da tela por um dos 95 ASCII imprimíveis, escolhido pela tinta
real do glifo na fonte, com traços de contorno (`| / - \`) onde o brilho muda de repente.
Referências de estilo: o vídeo do ouroboros e o gato-moeda (fundo preto, glifo claro, volume sombreado).

## Rodar
```
npm install
npm run dev        # http://localhost:5190   (?demo: o bot joga sozinho · ?seed=N fixa a luta · ?aim: pose de mira)
npm run typecheck  # o build do Vite não checa tipos
npm test           # vitest
npm run build
```

Controles: WASD andar · mouse olhar · clique atirar · botão direito mirar · espaço pular · shift esquivar ·
`-`/`=` tamanho do glifo · E contorno · M som · R recomeça.

## Como funciona
- `src/lib/` — a simulação inteira, pura (sem DOM, sem three), com passo fixo de 1/120 s e semente:
  - `game.ts` — estado, `step(state, input, dt)`, besta, virotes, bolas de fogo, ondas de choque, eventos.
  - `player.ts` — movimento, pulo, esquiva com invulnerabilidade, fôlego.
  - `dragon.ts` — o chefe: uma corrente de vértebras que segue a cabeça + máquina de estados
    (órbita → aviso → sopro de fogo / rasante; enfurecido na metade da vida: pouso com onda de choque).
  - `bot.ts` — besteiro automático: prova nos testes que a luta é vencível e alimenta o `?demo`.
  - `tuning.ts` — todo número de balanceamento.
- `src/lib/glyphs.ts` — conjunto de glifos, tabela brilho → glifo (`buildLut`) e regra do traço de contorno.
- `src/render/ascii.ts` — cena → alvo de 2×2 texels por célula → shader: mede a tinta de cada glifo no atlas,
  escolhe pelo brilho (com tremor fixo por célula, pra dar grão), troca por traço nas bordas e pinta com a cor da célula. `src/render/view.ts` — só desenha o estado (dragão, cenário, efeitos, paleta).
- `src/render/crossbow.ts` — a arbalesta em primeira pessoa: `pose(recarga)` curva o arco, puxa a corda, gira o molinete.
- `src/main.ts` — entrada (pointer lock), laço, HUD em DOM. `src/sfx.ts` — sons sintetizados (WebAudio).

## Convenções
- TypeScript estrito, sem `any`. Regra de jogo mora em `src/lib` com teste; `render/` só desenha.
- Mudou balanceamento? `npm test` precisa continuar provando: parado morre, o bot vence em várias sementes.
- `npm run typecheck` e `npm test` antes de dar algo por pronto; conferir no navegador com screenshot (`?demo`).
- Lições em `tasks/lessons.md`.
