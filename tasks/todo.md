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
- [ ] Filtro "Obra Dinn" em ASCII: amostra 4×6 por célula, glifo por **forma** (não só tinta), pontilhado
      ordenado, duas cores (tinta/papel) + acento, contorno por profundidade/normal, paletas trocáveis.
- [ ] Sombras duras do sol (é o que faz o 1 bit ficar bonito).
- [ ] `world/terrain.ts`: relevo determinístico (ruído + vale + rio + platôs dos lugares), testado.
- [ ] `world/scatter.ts`: povoamento ultra denso por chunk (pinheiros, bétulas, pedras, arbustos, troncos, tocos,
      samambaias, cercas), determinístico, sem cair em estrada, rio ou lugar. Testado.
- [ ] Lugares montados (vila, forte, torre, pedras, túmulo por fora, mina, acampamento, cume).
- [ ] Besteiro anda no relevo, colide com troncos, casas e pedras; ciclo dia/noite; neve no alto.
- [ ] Bússola no topo, descoberta de lugares ("DESCOBERTO: Forte Quebrado").
- [ ] **Personas** (rodada 1) e correções.

### E2: gente, missões e coisas
- [ ] NPCs com rotina simples, diálogo com escolhas, missões (diário), inventário, ouro, saque em baús e corpos.
- [ ] Taverna, ferreiro (melhora a besta), comerciante.
- [ ] Mapa (tela) em ASCII, salvar/carregar.
- [ ] **Personas** (rodada 2) e correções.

### E3: combate no mundo e o dragão
- [ ] Inimigos com IA: lobos (matilha), bandidos (espada e arco), mortos da cripta.
- [ ] Interior do Túmulo de Ossofundo (masmorra), a Pedra de Brasa.
- [ ] Cume do Pico da Cinza: a luta do dragão de antes, agora como clímax da história.
- [ ] Experiência, níveis, vantagens (as melhorias viram vantagens de nível).
- [ ] **Personas** (rodada 3) e correções.

### E4: acabamento
- [ ] Desempenho (orçamento de draw calls, chunks, LOD), README, CLAUDE.md, testes.

## Personas (críticas a cada entrega)
1. Veterano de RPG de mundo aberto (centenas de horas no gênero): mundo, ritmo, descoberta, "dá vontade de ir ali?".
2. Diretora de arte fã de 1 bit e pontilhado: leitura da imagem, contraste, contorno, paleta, ruído.
3. Designer de sistemas e combate: loop, progressão, balanceamento, controles.
4. Engenheiro de gráficos/WebGL: custo por quadro, draw calls, memória, bugs de renderização.
5. Jogadora casual que nunca jogou RPG: entende o que fazer? onde ir? lê o HUD?

## Revisão
(preencher ao fim de cada entrega)
