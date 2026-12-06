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
- [x] **Personas** (rodada 3): Ragnar 6, Lúcia 5, Dário 6, Kenji 6, Marina 6. Correções em `tasks/criticas.md`:
      água com marca própria, dragão refeito, inimigo em combate com aro em acento, esmagão com aviso,
      regras de recuo/recarga/bote, santuário uma vez por dia, prêmios do guardião e do dragão.

### E4: acabamento
- [x] Desempenho: props em pedaços com recorte por frustum, terreno em ladrilhos, colisão sem alocação.
- [x] Nível de detalhe distante das árvores; lições de medição no swiftshader (`readPixels`, cópia congelada).
- [x] README e CLAUDE.md do mundo aberto.
- [x] **Personas** (rodada 4, final): Ragnar 7, Lúcia 6, Dário 7, Kenji 7, Marina 7.
- [x] Correções da rodada 4 (detalhe e o que não foi feito em `tasks/criticas.md`):
  - [x] Fogo do farol: de dia só a chama no topo; de noite, lume menor.
  - [x] Margem da água (linha de horizonte no lago).
  - [x] `!` de missão com 2×2 células e fundo de tinta.
  - [x] Mapa centralizado, tomando a tela.
  - [x] Besta menor (0,5).
  - [x] Bússola: só os três lugares conhecidos mais próximos.
  - [x] `?mid` passa pelos prêmios de verdade (`src/lib/midgame.ts`).
  - [x] Vinheta de dano que aparece no escuro; anel do esmagão conferido em print.
  - [x] Atores fora do mapa de sombra (sombra-disco); aro só com figura no frustum; matrizes uma vez por quadro;
        cortes do alfa gerados das constantes.
  - [x] Acento só no golpe armado (não em toda figura em combate).
  - [x] (subagente) Lobo refeito, com olhos em acento. De frente e de longe ainda não se lê como lobo.
  - [x] (subagente) Sinal por tipo de achado. A fumaça chama; mirante e carroça ainda são fracos.
  - [x] (subagente) Regras: santuário por dia vivido, couraça de escama, XP do dragão crescente, modelo de poções.
- [x] Conferência final no navegador e revisão abaixo.

### E5: a imagem e a densidade (o que a rodada 4 deixou em aberto)
- [x] Regra de tom por escrito e cumprida: de dia, curva dura (tinta lisa, papel liso, uma marca); de noite, larga.
      Sem xadrez de polaridade, sem mistura de glifos, sem grão de sombra de perto.
- [x] Dragão: aro em acento só no golpe armado (de dia é silhueta de tinta com olho em brasa).
- [x] Densidade medida (`src/lib/density.ts`, `tools/densidade.ts`) e travada em teste; 12 marcos de beira de vale
      onde havia buraco de mais de 80 m.
- [x] Galeria da cópia congelada e **Personas** (rodada 5): notas 6·6·7·7·6, caíram (ver `tasks/criticas.md`).
- [x] Correções da rodada 5: hachura só de longe, tom por área, longe em dois tons, teatro de sombras, água em
      tinta, moldura de dano com lado, fumaça de 30 m, conteúdo que paga (77 miúdos, 12 inscrições, medida nova),
      relógio único de santuário, morte no duelo custa escama, curva do dragão com dois bots, lobo em espiral,
      miúdos e marcos recortados do chão.

### E6: conferência das correções
- [x] Galeria nova da cópia congelada e **Personas** (rodadas 6, 7 e 8), conferindo item por item das tabelas.
- [x] O que saiu das rodadas 6, 7 e 8 (tabelas em `tasks/criticas.md`).
- [x] Galeria da rodada 9 e personas conferindo a leva da rodada 8 (8 · 7 · 8 · 7 · 8); correções na tabela "O que foi
  feito com a rodada 9" de `tasks/criticas.md`.
- [x] Galeria da rodada 10 e personas conferindo a leva da rodada 9 (8 · 7,5 · 8 · 7 · 8).
- [x] Leva da rodada 10: sombra por instância (com contagem de chamadas de desenho), acento pela própria mancha, tom
      por área ao longe, paredão com estratos, besta e sombra no sol baixo, bússola com nome, trilhas, faróis e
      cenário alto com a medida do que se vê refeita (mediana 25 m, 8,5% sem nada à vista), lobo e cantil.
- [x] Dragão (rodada 11): o rasante que acerta entrou sozinho, com os bots antigos, e a curva foi recalibrada; o
      teste do lento contra o mediano deixou de ser lacuna. Fica aberto: espera variável depois do aviso.
- [x] (histórico) Dragão: rasante que acerta + bot guiado pelo aviso + curva recalibrada (tentado na rodada 10; a busca não
      fechou; diff guardado fora do repo; `tools/calibra-dragao.ts` fica).
- [x] Galeria da rodada 11 e personas conferindo a leva da rodada 10 (8 · 7,5 · 7,5 · 7,5 · 8).
- [x] Leva da rodada 11:
  - [x] trilha desenhada no filtro (miolo em papel, beira em traço), provada em print a 5 m ao sol e na sombra
  - [x] pontos de sombra só na beira da sombra; borda de massa ao longe em traço; passagem de janela sem costura
  - [x] faróis e cenário com silhueta que se lê (moinho em X, gibão com gaiola, cruz latina, árvore de copa clara,
        totem com brasa), alcance conferido em print
  - [x] bússola: `!` com o destino, objetivo fora do centro com seta, sinais sem colar
  - [x] lobo em cápsula, cantil com `>=` e migração, rasante do dragão sozinho com os bots antigos
  - [x] Kenji: marca de chão no passe de cor (besta com sol baixo), sombra some com o sol posto, cenário projeta
        sombra, orçamento de chamadas de desenho no repositório (`tools/orcamento.mjs`)
  - [x] medida sem trilhas na ferramenta e em trava; 30 achados novos: 12,9% sem trilhas (a meta de 12% do crítico não foi batida), 6,2% com trilhas
- [x] Galeria da rodada 12 (69 prints de `c802521`) e personas: 8 · 8 · 8 · 7,5 · 8,5.
- [x] Leva da rodada 12:
  - [x] sem trilhas abaixo de 12%: 16 miúdos em mata densa, dois tipos novos → 10,1% sem trilhas, 5,0% com
  - [x] GLSL testado no navegador (`tools/sonda.mjs`: FINAL, MATCH e PREP) e hook de pre-push
  - [x] achado da sonda: traço vertical na borda da célula sumia; `EDGE_PULL` fecha o contorno
  - [x] trilha na sombra (miolo em tinta, beiras em papel), beira pela derivada do campo, trilha de noite até 12 m
  - [x] ladrilho de meio-tom vira tom liso (`TILE_FIELD`); nuvem nunca mais escura que o céu
  - [x] luz presa em ~53°: mata às 15 h legível, sombra curta o dia todo
  - [x] forca em Γ (lida a 45 m) e totem com trave e chifres (lido a 37 m)
  - [x] dragão: espera variável com segunda deixa (som, estouro do acento, tremida), fogo que se evita andando;
        economia de volta ao teto de 1,40; cantil migra no carregar; lobo em cápsula
  - [x] bússola sempre com a missão; diário sem "0 de 144"
  - [ ] não feitos, ficam pra próxima: ilhas ao longe por componente conexo, lobo com corpo a 30 m, uivo, arena do
        duelo com borda, miúdo que paga outra coisa, MRT e medida em GPU de verdade
- [x] Galeria da rodada 13 e personas conferindo a leva da rodada 12; PR atualizado (sem merge: precisa de permissão).
- [x] Leva da rodada 13 (enquanto a galeria roda; cada item só fecha depois de visto em print):
  - [x] miúdo que paga informação: a marca de batedor revela o lugar ou achado mais perto (mapa e bússola), o laço
        marca a matilha mais perto no mapa (`%`)
  - [x] uivo: a matilha que começa a caçar de longe avisa (som e uma linha com o ponto cardeal)
  - [x] arena do duelo com borda: anel de menires com portal no cume
  - [x] borda de massa ao longe em corte (meia célula e cunha) no lugar da escada de blocos: **testado e
        descartado**. Em print (15, lado a lado) piora: a cunha tem uma inclinação só e vira dente solto na beira, e o
        corte expõe o chiado de amostra que o tom por área esconde (blocos de papel dentro da massa). Código removido.
- [x] Rodada 13 das personas (commit `3143ccd` + leva `421f757`): 8,5 · 8 · 8,5 · 7,5 · 8,5. "Ultra bonito" e "ultra
      denso" seguem **não**, com lista exata do que falta (em `tasks/criticas.md`).
- [x] Leva da rodada 14 (cada item só fecha visto em print ou medido; o que não fechou está escrito):
  - Imagem (filtro)
    - [x] 07: lobo de noite volta a ser contorno de papel sobre tinta (visto)
    - [x] ilhas ao longe: passe de maioria na resolução de célula; reta vertical longa ganha traço (sonda + print 15)
    - [x] trilha na sombra lê como caminho (61), de noite também (75)
    - [ ] cunha de papel na água (64): não feito
    - [x] viés do Bayer na subamostra das vizinhas, com caso na sonda
    - [ ] acento em 127/128 na sonda: não feito
    - [x] babado do 22 (céu de um tom só)
    - [x] lobo a 30 m com corpo, aro e um bloco vermelho só (82, campo aberto); dentro da orla segue bloco solto
    - [ ] fita solta no céu do 44: não feito
  - Mundo
    - [x] sem trilhas 4,4% (< 5%), mata 3,29% (< 4%), p90 sem trilhas 67 m (≤ 75)
    - [x] laço e marca redesenhados (73, 74); forca do 71 a 32 m; totem da beira da mata (68)
    - [ ] totem de DENTRO da mata densa: não feito
    - [x] menires com faixas de papel (77)
    - [x] portal atravessado na trilha, de frente pra quem sobe (78, 92, 93); o vão dá pra serra em tinta
  - Regras
    - [x] rasante não atravessa os menires, com teste
    - [x] marca só revela o que está fora da vista; `%` some da toca esvaziada
    - [x] economia com folga (1,345) e `DRAGON_GOLD` de volta a 120, ao preço de subir o minério de 18 pra 25
    - [ ] quem conta perdendo ≥ 4 em 16: NÃO atingido (2,5 e 2,75); `it.fails` com o número medido
    - [x] uivo com rumo (som com lado, texto relativo)
  - HUD
    - [x] 04 com a missão; uivo com seta; `%` no mapa; `?` com nome; diário limpo (vistos em print)
  - Ferramentas
    - [x] hook de pre-push testa o commit empurrado e liga sozinho
- [x] Galeria da rodada 14 e personas de novo (9 · 8 · 8,5 · 7,5 · 9; "ultra bonito" não, "ultra denso" não: `tasks/criticas.md`).
- [ ] Rodada 15 (em andamento, antes das notas da 14 chegarem: pendências já conhecidas)
  - [x] tarde com cara de tarde: encosta em papel de costas pro sol de verdade ganha curvas de nível em tinta
        (`SUN_SHADE`), com sonda (3 controles negativos) e teste das horas; visto em print (vila às 16h30, 14h30, 7h30)
  - [x] caça que começa de perto avisa: rosnado com lado, linha só se o lobo não está à frente (`growl`, `growlLine`)
  - [x] tentado e descartado: gravura de linhas no céu com o sol baixo (do vale quase não se vê céu baixo)
  - Imagem (filtro; Lúcia 1, 3, 4, 6; Kenji)
    - [ ] `SUN_SHADE` pela metade, rareando até a crista, sem moiré (uma curva por passo de amostra), normal reusada
    - [ ] vermelho só com dono: olho de 1 célula de noite, sem gaiola de `=` (07), sem vermelho solto (15, 22, 83, 88, 92)
    - [ ] massas flutuando ao longe (30, 44) e o bloco do 15; ladrilho do 71; laje do 14
    - [ ] MERGE: canto da tela, trava de voltas ímpares; Bayer em todos os níveis na sonda
    - [ ] lobo largo sem cisalhamento e olho pelo ângulo certo, com teste de ortogonalidade; corpo na orla (41, 63)
  - Mundo (Ragnar 1, 2, 3, 5)
    - [ ] sem trilhas e sem peças de mata ≤ 5% e p90 ≤ 75 m; cegos por faixa ≤ 8 nas três faixas, total ≤ 50
    - [ ] totem lido de dentro da mata a ≥ 20 m; alforje no 37 e moinho no 58 aparecem
  - Peças (Lúcia 7, Ragnar 4, Marina)
    - [ ] laço, colmeia, canoa, jirau, marca, ossada, forca do 71 e totem do 91 com silhueta que diz o que é
  - Cume (Lúcia 5, Dário 3)
    - [ ] portal dominante a 30 e 44 m, vão que não é buraco preto; nenhum vão > 40° sem marco na borda
  - Regras (Dário 1, 2, 4)
    - [ ] rasante: ≤ 3% de golpes perdidos na borda, nenhuma vértebra subindo > 1 m num quadro
    - [ ] ouro de antes do primeiro dragão × reforços com minério a 25; evidência por golpe pro contador
  - HUD (Marina, Dário)
    - [ ] `?` da bússola com nome e distância; abertura explica `?`, `o`, "armada", "virote"; rosnado de trás cheio
- [ ] Galeria da rodada 15 e personas de novo; PR atualizado (sem merge: precisa de permissão).

## Personas (críticas a cada entrega)
1. Veterano de RPG de mundo aberto (centenas de horas no gênero): mundo, ritmo, descoberta, "dá vontade de ir ali?".
2. Diretora de arte fã de 1 bit e pontilhado: leitura da imagem, contraste, contorno, paleta, ruído.
3. Designer de sistemas e combate: loop, progressão, balanceamento, controles.
4. Engenheiro de gráficos/WebGL: custo por quadro, draw calls, memória, bugs de renderização.
5. Jogadora casual que nunca jogou RPG: entende o que fazer? onde ir? lê o HUD?

## Revisão
- **O que existe**: um vale de ~640 × 640 m com dez lugares, onze personagens, cinco missões, 21 achados com sinal
  próprio, uma cripta com guardião e uma linhagem de dragões; combate com telegrafia (acento = golpe armado, anel do
  esmagão, vinheta do lado do golpe); economia com santuário por dia vivido; tudo desenhado por um filtro ASCII de
  1 bit com acento. 863 testes, tipos e build verdes.
- **Notas das personas por rodada**: E1 5·5·5·5·5 → E2 6·5·6·6·6 → E3 6·5·6·6·6 → E4 7·6·7·7·7
  (Ragnar · Lúcia · Dário · Kenji · Marina).
- **O que os críticos ainda não aceitam** (e têm razão): a mata de dia é ruído e figura pequena de frente não se lê
  (Lúcia: "ainda não é ultra bonita"); os achados não puxam de longe o bastante (Ragnar: "pedaço vertical bem feito,
  não um mundo"); desempenho nunca foi medido em GPU de verdade (Kenji).
- **Como foi verificado**: `tsc`, `vitest` e `vite build`; prints em Chromium por software a cada mudança de imagem
  (galerias de 24 prints de cópia congelada pras personas). Animação, som e sensação de controle não foram vistos
  por ninguém: só quadro parado e teste de regra.
