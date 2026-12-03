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

Action RPG em **ASCII 3D**, em primeira pessoa: um besteiro, uma besta e uma linhagem de dragões.

O mundo é 3D de verdade (three.js). Um filtro de pós-processamento troca cada célula da tela por um dos
95 caracteres ASCII imprimíveis, escolhido pela tinta real do glifo, com traços (`| / - \`) nas silhuetas.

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
| Q | frasco de cura |
| 1 2 3 | escolher melhoria depois da vitória |
| `-` `=` / E / M | tamanho do glifo / contorno / som |

- A cabeça leva dano crítico. Pule a onda de choque e o chão em chamas.
- Esquive **na hora** do golpe: o tempo desacelera e o próximo virote sai dobrado.
- Cada dragão abatido rende uma melhoria e traz um dragão mais forte, de outra linhagem.

`?demo` deixa um bot jogar sozinho; `?demo&zoo` orbita o dragão de perto.

## Desenvolver

```
npm run typecheck
npm test
npm run build
```

A simulação inteira mora em `src/lib` (pura, com passo fixo e semente, coberta por testes); `src/render`
só desenha. Detalhes em [CLAUDE.md](CLAUDE.md).
