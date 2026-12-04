# besteiro

```
                                              ____________________
                                             /                    \
                                            |    só de sacas!      |
                                             \_______   __________/
                                                     | /
                      /\                             |/
                     /  \        /\
           __       / /\ \      /  \            ,/|     |\,
          /  \_____/ /  \ \____/ /\ \          / /|     |\ \
         / /\       /    \      /  \ \        / / |_____| \ \
        / /  \     /      \    /    \ \      ( (  / o   o \  ) )
       /_/    \___/        \__/      \_\      \ \/    ^    \/ /
                \\                              \   \___/   /==<  ~~ * ~
                 \\__________________________    \_________/
                  \   v   v   v   v   v   v  \____/  /  \
                   \__________________________      /    \
                      ||     ||          ||   \____/
                     _||_   _||_        _||_
                    /_/\_\ /_/\_\      /_/\_\        >>--->
```

RPG de **mundo aberto em ASCII de 1 bit**, em primeira pessoa: um besteiro, uma besta e uma linhagem de dragões.

Você chega pela Estrada do Sul às **Terras de Brumafria**, um vale nórdico de 640 × 640 m: uma vila, um forte
tomado por bandidos, um túmulo com mortos de pé, uma mina, uma torre de vigia, um círculo de pedras, um lago e,
no alto, o Pico da Cinza. Onze personagens com fala própria, cinco missões (três com escolha e consequência), 21 achados fora da
estrada, dia e noite, e um dragão no cume.

O mundo é 3D de verdade (three.js). Um filtro de pós-processamento desenha tudo em duas cores (tinta e papel)
mais uma cor de acento, com um glifo ASCII por célula: traço onde há contorno, pontilhado onde há meio-tom.
De dia o céu é papel; de noite, tinta.

## Jogar

```
npm install
npm run dev     # http://localhost:5190
```

| Tecla | Ação |
|---|---|
| WASD / mouse | andar / olhar |
| clique / botão direito | atirar / mirar |
| espaço / shift | pular / esquivar |
| E | falar, abrir, pegar |
| Q | beber poção |
| T | esperar uma hora |
| J / I / M | diário (N: anotações) / bolsa / mapa |
| P / `-` `=` / U | paleta / tamanho da letra / som |

- Na bússola do topo: `!` é o seu objetivo, `?` um lugar novo por perto, `o` um lugar já visitado.
- Virote que acerta volta ao saquear o corpo; o que erra fica no chão por alguns segundos.
- Esquive **na hora** do golpe (os primeiros 0,12 s da esquiva): o tempo desacelera e o próximo virote sai dobrado.
- Morrer deixa um quarto do ouro num saco onde você caiu. Morrer de novo antes de buscar perde o saco.
- Pergunte às pessoas o que há por ali: cada pista vira um `*` no mapa.
- O jogo salva sozinho (localStorage). `Delete` na tela de abertura apaga e recomeça.

`?arena` abre a luta de chefe original, sozinha (`?arena&demo` deixa um bot jogar).

## Desenvolver

```
npm run typecheck
npm test
npm run build
```

As regras moram em `src/lib` (puras, com passo fixo e semente, cobertas por testes); `src/render` só desenha.
A cada grande entrega, cinco personas criticam o jogo (`tasks/personas.md`); as críticas e o que foi feito com
cada uma estão em `tasks/criticas.md`. Detalhes em [CLAUDE.md](CLAUDE.md).
