# Besteiro: mundo aberto (o "Skyrim dois" do besteiro)

Pedido: virar um RPG de mundo aberto em primeira pessoa, gráficos ASCII ultra bonitos na linha de
*Return of the Obra Dinn* (1 bit, pontilhado, contorno), mapa médio porém ultra denso, e personas criticando
a cada grande entrega.

Limite: gênero e mecânicas de RPG nórdico de mundo aberto, sim. Nomes, lugares, personagens, lore, música e
interface de jogo existente, não. Tudo aqui é original: as **Terras de Brumafria**.

## Mundo (original)
- **Brumafria**: vale nórdico de ~640 × 640 m, cercado de serra. Rio que desce do Pico da Cinza até o Lago Espelho.
- Lugares: **Vau do Corvo** (vila: casas, taverna, ferraria, paliçada, moinho), **Forte Quebrado** (bandidos),
  **Túmulo de Ossofundo** (cripta com mortos), **Mina Velha**, **Torre do Vigia**, **Pedras de Pé** (círculo),
  **Acampamento dos Caçadores**, **Lago Espelho**, **Pico da Cinza** (cume: arena do dragão).
- História: os dragões voltaram. A anciã de Vau do Corvo manda o besteiro buscar a Pedra de Brasa no túmulo, e
  com ela subir o Pico da Cinza e acabar com a linhagem.

## Entregas
### E1: motor de imagem e mundo andável
- [x] Filtro "Obra Dinn" em ASCII: amostra 4×6 por célula, glifo por **forma** no contorno, rampa leve no
      preenchimento, duas cores (tinta/papel) + acento, contorno por profundidade/normal, paletas trocáveis.
- [x] Sombras duras do sol.
- [x] `world/terrain.ts` + `field.ts`: relevo determinístico (ruído + vale + rio + platôs dos lugares), testado.
- [x] `world/scatter.ts`: povoamento denso (~54 mil props), determinístico, fora de estrada, rio e lugar. Testado.
- [x] Lugares montados (vila, forte, torre, pedras, túmulo por fora, mina, acampamento, cume).
- [x] Besteiro anda no relevo, colide, boia na água funda; ciclo dia/noite; neve no alto.
- [x] Bússola no topo, descoberta de lugares.
- [x] **Personas** (rodada 1): cinco notas 5. Críticas e o que foi feito em `tasks/criticas.md`.

### E2: gente, missões e coisas
- [x] NPCs (10), diálogo em árvore com escolhas, 5 missões (diário), bolsa, ouro, lojas.
- [x] Achados fora da estrada (baús à mão), baús da cripta, saque de corpos.
- [x] Mapa em ASCII (tela M), salvar/carregar com validação (zod), salvamento automático.
- [x] **Personas** (rodada 2): Ragnar 6, Lúcia 5, Dário 6, Kenji 6, Marina 6. Correções em `tasks/criticas.md`:
      pistas faladas e no mapa, prêmio por tipo de achado, três missões com escolha, furos de save e de economia
      fechados, filtro com meio-tom de 50%, aro nas figuras, HUD preso à grade.

### E3: combate no mundo e o dragão
- [x] Inimigos com IA: lobos (matilha), bandidos (espada e arco), chefe, mortos e o Guardião.
- [x] Interior do Túmulo de Ossofundo (masmorra 34×30), a Pedra de Brasa.
- [x] Cume do Pico da Cinza: o duelo do dragão como clímax; os seguintes da linhagem vêm chamados.
- [x] Experiência, níveis, vantagens.
- [ ] **Personas** (rodada 3) e correções.

### E4: acabamento
- [x] Desempenho: props em pedaços com recorte por frustum, terreno em ladrilhos, colisão sem alocação.
- [x] Nível de detalhe distante das árvores; lições de medição no swiftshader (`readPixels`, cópia congelada).
- [x] README e CLAUDE.md do mundo aberto.
- [ ] Conferência final no navegador e revisão abaixo.

## Personas (críticas a cada entrega)
1. Veterano de RPG de mundo aberto (centenas de horas no gênero): mundo, ritmo, descoberta, "dá vontade de ir ali?".
2. Diretora de arte fã de 1 bit e pontilhado: leitura da imagem, contraste, contorno, paleta, ruído.
3. Designer de sistemas e combate: loop, progressão, balanceamento, controles.
4. Engenheiro de gráficos/WebGL: custo por quadro, draw calls, memória, bugs de renderização.
5. Jogadora casual que nunca jogou RPG: entende o que fazer? onde ir? lê o HUD?

## Revisão
(preencher ao fim de cada entrega)
