# besteiro — RPG de mundo aberto em ASCII de 1 bit

Primeira pessoa: um besteiro nas **Terras de Brumafria**, um vale nórdico de ~640 × 640 m com dez lugares,
onze personagens, cinco missões, 21 achados fora da estrada, uma cripta e uma linhagem de dragões no cume.
O mundo é 3D de verdade (three.js). Um filtro de pós-processamento desenha tudo em duas cores (tinta e papel)
mais um acento, com um glifo ASCII por célula: traço no contorno, pontilhado no meio-tom.

Tudo aqui é original: nomes, lugares, personagens e história. Gênero e mecânicas de RPG nórdico de mundo
aberto, sim; nada de jogo existente.

## Rodar
```
npm install
npm run dev        # http://localhost:5190
npm run typecheck  # tsc -p tsconfig.json (o build do Vite não checa tipos)
npm test           # vitest (com a máquina carregada: npx vitest run --testTimeout=60000)
npm run build
```
`?arena` abre a luta de chefe antiga, sozinha (`src/arenaMain.ts`, com `?demo`, `?seed=N`, `?zoo`).

**Orçamento de desenho** (com o dev rodando): `PLAYWRIGHT_CORE=<pasta do playwright-core> node tools/orcamento.mjs`
conta chamadas de desenho e triângulos por quadro em cinco poses fixas (vila, campo, mata, cripta, dragão), sem e
com o passe de sombra, e sai com erro se alguma passar do teto gravado no script (`--medir` só imprime). Não mede
tempo: sem GPU (SwiftShader) o tempo não diz nada. Mexeu em malha, instância ou passe? Rode antes e depois.
Os triângulos contam DUAS vezes (passe de cor e de geometria), e as malhas juntadas do vale inteiro (sinais dos miúdos,
recortes por ladrilho) entram em toda cena: peça que se repete dezenas de vezes pesa em todas as poses. Na rodada 16
a cena do dragão estourou (683 mil contra 660 mil) com 31 miúdos novos; voltou a 659 mil tirando o que não se vê
(tampas das barras do esqueleto, tampa de baixo e lados a mais das fiadas da colmeia, trechos a mais das costelas:
`HIVE_SIDES`, `RIB_SEGMENTS`). **A folga da cena do dragão é pequena**: peça repetida nova pede corte em outra.
O script imprime também o **custo relativo por passe** de cada cena (cor, sombra, geometria, contratroca, PREP, MATCH,
MERGE, FINAL, em % do quadro, 20 quadros; `--sem-passes` pula, `POSE=<nome>` roda uma cena só): cada passe é sincronizado
com um `readPixels` de 1 pixel (em SwiftShader `gl.finish()` não espera) pelo gancho `ObraPass.onPass`. Em CPU de
software a fração diz QUEM é o dono do quadro (cor e PREP), não quantos ms uma GPU gastaria.

**Sondas do filtro** (com o dev rodando): `PLAYWRIGHT_CORE=<pasta> node tools/sonda.mjs` roda o GLSL de verdade em
Chromium (SwiftShader) e sai com erro se alguma regra quebrar. Com `--servidor` ela sobe o próprio Vite (porta livre,
`cacheDir` próprio: dois Vite na mesma pasta de cache se corrompem) e fecha no fim; é assim que `tools/sonda.test.mjs`
a roda DENTRO do `npm test` quando há navegador (`.navegador.env`; sem ele o teste é pulado, e diz que pulou). As sondas moram em `src/render/obraProbe.ts` e entram
por `ObraPass.probeFinal` / `probeMatch` (textura sintética) e `probePrep` (cena mínima de verdade):
- FINAL: o bloco de acento do shader × o espelho em TS (`accentCompact`, 3.584 células, com guarda contra resposta
  toda igual);
- MATCH: ilha de até 3 × 2 células ao longe some na maioria e a fronteira de massa vira traço (`FAR_AREA`); campo de
  meio-tom vira tom liso de dia e só a beira guarda a marca (`TILE_FIELD`: a mesma marca repetida em bloco era
  ladrilho); traço reto de 1 ou 2 amostras não some em nenhuma fase da grade (`EDGE_PULL`: traço encostado na borda
  lateral da célula é puxado uma amostra pra dentro; sem isso a vertical de 1 amostra sumia em 2 de 4 fases e a de 2
  em 1 de 4; `?tune=edgePull:0` mostra o filtro sem o puxão);
- PREP: trilha ao sol (duas beiras finas, miolo em papel) e na sombra (duas beiras contínuas, miolo pontilhado num
  chão de tinta), nada de traço sem trilha, e o chão de dia em dois tons com um corte só (varre os 256 cinzas);
- MERGE: o passe de maioria do shader × o espelho em TS (`mergeCells`, em `src/lib/farMerge.ts`), célula por célula;
- figura ao longe, no filtro inteiro e na grade do jogo (`probeFigure`, por `ObraPass.probeCells`): caixa escura a 12
  e a 30 m contra um paredão de tinta guarda o aro de papel em volta; com o aro desligado, some (controle negativo).
`npm run navegador` roda sondas e orçamento no dev que estiver no ar. **Antes de todo push** o hook `.githooks/pre-push`
testa o commit empurrado, não a árvore de trabalho: cria um worktree destacado num diretório temporário (com
`node_modules` por symlink), sobe um Vite próprio dele numa porta livre (não precisa de dev no ar) e roda ali tipos,
sondas e, se o push mexe em `src/render` ou no orçamento (ou não dá pra saber), o orçamento. No fim mata o Vite pelo PID
e remove o worktree, mesmo com Ctrl-C. O `npm install` liga o hook sozinho (script `prepare`: `core.hooksPath`); os
caminhos da máquina ficam em `.navegador.env` (fora do git). Pular de propósito: `git push --no-verify`. Regra de
filtro nova entra com a sonda dela.
O hook leva de 5 a 10 minutos em máquina sem GPU, e o `git push` abre o SSH ANTES dele: sem sinal de vida o GitHub
fecha a conexão e o push cai depois de tudo verde. Empurre com
`GIT_SSH_COMMAND="ssh -o ServerAliveInterval=15 -o ServerAliveCountMax=80" git push`. No hook o orçamento roda com
`--sem-passes` (a tabela de custo por passe é informação, leva minutos e fica pra rodar à mão).

Atalhos de URL do mundo (pra print e depuração): `?go` pula a abertura · `?new` ignora o jogo salvo ·
`?at=x,z&yaw=&pitch=` põe o besteiro num ponto (sem passar pela colisão) · `?hour=` · `?pal=0..4` · `?cell=` ·
`?tune=chave:valor,…` (parâmetros do filtro: `loDay`, `hiDay`, `hatch`, `hatchNear`, `groundFloor`, `groundFlat`, `area`, `puppet`, `waterInk`…) · `?crypt` (`&cx=&cz=`) · `?duel` · `?talk=<id do personagem>` ·
`?panel=diario|bolsa|mapa` · `?mid` (jogo pelo meio: missões em curso, pistas, achados) · `?tour`. Em desenvolvimento a página expõe `window.__game`, `__view` e `__fps`.

Teclas: WASD andar · mouse olhar · clique atirar · botão direito mirar · espaço pular · shift esquivar ·
E falar/abrir/pegar · Q poção · T esperar uma hora · J diário (N vira pra anotações) · I bolsa · M mapa ·
P paleta · `-`/`=` tamanho da letra · U som · O contorno · Delete (na abertura) apaga o jogo salvo.

## Como funciona
- **Regras em `src/lib`, puras** (sem DOM, sem three), passo fixo de 1/120 s, sorte por semente
  (`rand(seed) → [valor, próximaSemente]`). Metros e segundos, y pra cima, **yaw 0 olha pra −z e cresce virando
  à esquerda**.
  - `overworld.ts` — o núcleo que junta tudo: zonas (`mundo`, `cripta`, `duelo`), passo do mundo, interação
    (`interact` → personagem, porta, baú, achado, santuário, pedra rúnica, braseiro do cume), morte e saco de
    ouro, emboscada, renascimento (`respawnsAt`), pistas (`hintedFinds`), salvar/carregar (`SaveSchema`, zod).
  - `rpg/story.ts` — itens, loja, XP e níveis, missões (diário), diálogo em árvore (`startTalk`, `viewTalk`,
    `chooseTalk`), pistas por personagem, notas. `rpg/rewards.ts` prêmio por tipo de achado, `rpg/lore.ts` textos
    das notas, `rpg/actors.ts` inimigos e combate (IA, virotes, flechas; as matilhas moram em clareiras de orla, `PACKS`, e o virote acerta o lobo em duas esferas na escala do desenho), `rpg/map.ts` o mapa em ASCII.
  - `world/` — o vale: `terrain.ts` + `field.ts` (relevo, água, mata, estrada em grade de 2 m), `layout.ts`
    (lugares e estradas), `scatter.ts` (~54 mil props), `sites.ts` + `types.ts` (construções, e os marcos de beira
    de vale que tapam os buracos da medida de densidade), `finds.ts`
    (achados à mão), `minor.ts` (os miúdos: 243 achados pequenos, dez tipos (aljava, erva, alforje, pedra, toca, laço de caçador, marca de batedor, jirau, árvore oca e ossada; os 50 da rodada 15, ids 162 a 211, foram postos pelo corte "só o que paga" e nenhum dá ouro, frasco nem virote), posições fixas geradas por `tools/miudos.ts`),
    `trails.ts` (as trilhas: de cada marco e miúdo dentro de mata densa sai um caminho da orla, de uma estrada ou de outra trilha, em Dijkstra na grade de 2 m sem água nem ladeira; todo farol é um marco em mata densa, então tem a trilha que chega nele; depois as `TRAIL_VIAS`, trilhas de caçador que passam por onde a medida ainda cega, escolhidas por `tools/trilhas.ts` (guloso, pontos de passagem fixos em dados; uma rede do farol a cada miúdo e travessias orla a orla foram medidas e rendiam ~3 pontos por 100 m contra ~13 das vias, então saíram); `trailDist` e `trailField` (campo de distância de 0,5 m que o filtro lê: a trilha é desenhada em `render/obra.ts`, `TRAIL_BAND`, e NÃO muda o tom do chão: terra escura no albedo era tinta sobre tinta na sombra e lia como vala), sem prop em cima, `TRAIL_CLEAR`; teto de 2.300 m, travado em `trails.test.ts`), `scenery.ts` (seis peças altas de campo aberto, moinho quebrado (quatro pás em X de painel cheio), forca de gibão (a gaiola pendurada) e cruzeiro de pedra (cruz latina), duas de cada, com nome e um miúdo que já existia no pé; `tools/cenario.ts` acha onde; alcance = largura / 0,064, em dezenas de metros, até 100 m), `beacons.ts` (os faróis: 6 dos marcos, no miolo de manchas de mata densa, acima da copa, de 3 tipos, `arvore`, `totem` e `fogo`, no máximo 2 de cada; só dizem alcance e topo),
    `crypt.ts` (a masmorra), `collide.ts`. Cada marco de beira de vale tem uma inscrição (E: nota de lore + XP; são 24, e ler 12
    quaisquer — `MARCOS_CORE` — dá +1 frasco máximo, uma vez; os demais só dão nota e XP) e cada miúdo uma interação única, com texto próprio e consequência de regra (`rpg/minorRewards.ts`, textos em
    `rpg/minorLore.ts`; save: `marksRead`, `minorsTaken`, e na história `heardMarks`, `heardMinors` e `herbs`). Os 42 bilhetes,
    alforjes e esconderijos apontam pra um alvo FIXO escolhido à mão pra bater com o texto (achado, marco ou outro
    miúdo; até 200 m), e três cadeias de três (aljava → alforje → esconderijo) terminam num achado. Aljava: 2 virotes;
    erva: três enchem um frasco e as que sobram viram frasco assim que a bolsa tem lugar; toca: desfecho fixo por id (fuga,
    lobos, esconderijo ou ninho). A toca de lobo só vira pega quando os lobos que acordou morrem (`awakeDens`, fora do save).
    **Miúdo que paga informação** (`rpg/scout.ts`): a marca de batedor revela o lugar ou achado por descobrir mais perto
    entre os que estão FORA da vista (a mais de `SCOUT_MIN_DIST` = 70 m, e lugar só com a borda de descoberta a mais de
    20 m; até 150 m, senão até 320 m; por último o marco não lido) como `?` no mapa e na bússola; o laço de caçador marca
    no mapa a matilha ou toca mais perto (até 200 m) com `%`, que some quando os lobos dali morrem (`dangersNow`). Save: `scoutPlaces`, `scoutFinds`, `scoutMarks`, `dangers`,
    `scoutLog` na história (zod com default). **Uivo**: matilha calma que começa a caçar a mais de 18 m solta o evento
    `howl` (um por caçada): som com lado (estéreo, `howlMix`) e uma linha relativa a quem ouve, com seta (`howlLine`). Caça que começa a até 18 m dá `growl` no lugar: rosnado com lado (`sfx.growl`) e a linha só quando o lobo não está à frente (`growlLine`). `?revela` e `?uivo` são parâmetros de print.
    **Borda do cume** (`world/peakRing.ts`, malha em `render/world/peakRing.ts`): 14 marcos em volta da arena, a ~35,5 m do
    centro (o raio da regra é 34), dando a volta inteira; onde a encosta passa de 0,9 de declive o marco é BAIXO, mas erguido até o topo se ver de dentro (`LOW_CREST`), e
    nenhum vão passa de 40° nem medido com VISADA do centro e de 0,7 do raio (`RING_MAX_GAP`; maior vão visto 38°). Os marcos não pisam nos 14
    pilares nem nos braseiros do sítio (`CUME_PILLARS`). O PORTAL (duas pernas de 13 m e lintel de 2,4 m, vão de 6,2 m) fica
    ATRAVESSADO NA TRILHA a 100 m de trilha do fim (`PORTAL_BACK`), num trecho em que quem sobe o vê contra o CÉU: no fim da
    trilha o fundo do vão era o ombro do cume e os pilares, e o vão virava boca de caverna. Lê como portal a 20, 30 e 36 m;
    a 44 m de trilha NÃO lê (o barranco da curva tapa a perna de dentro). Colidem fora do duelo, e ligam o aro de papel
    quando estão à vista (`RING_CUT_RANGE` em `worldView.ts`, com base e altura no chão de cada pedra). O rasante do dragão
    NÃO sobe mais: ao chegar numa pedra alta desvia dela em planta (`ringBlocks`, `pushOutOfRing` em `dragon.ts`: o desvio é contra a CAIXA
    da pedra e conta o raio da vértebra, que pode entrar no máximo `T.ringInside` = 0,5 m; medido em todo quadro com a
    esfera do corpo, `sphereInsideStone` no testkit: com a folga antiga de 0,3 m pelo centro a cabeça entrava 1,2 m), então o corpo segue baixo e quem fica colado na borda leva o golpe (`dragon.rim.test.ts`: ≤ 3% de
    golpes perdidos, nenhuma vértebra sobe mais de 1 m num quadro; `dragon.ring.test.ts`: nenhuma vértebra em pedra).
    Perto das pedras o corpo anda com teto de velocidade (`followNearRing`, `RING_BODY_SPEED`) e a cabeça desce com teto
    (`SWOOP_DROP_SPEED`): nenhuma vértebra anda mais de 0,6 m num quadro (`dragon.step.test.ts`: 0,38 m de lado, 0,42 m de
    altura); de costas numa pedra a 33,9 m, ≤ 3% de golpes perdidos (`dragon.back.test.ts`). A espera antes do golpe tem
    piso (`T.holdFloor`): quem esquiva por contagem leva ≥ 2× mais golpes em cada rodada de 5 a 9 (`lineage.count.test.ts`).
    **Coisa de mata** (`world/matas.ts`, malha em `render/world/matas.ts`): 42 peças só de ver (árvore tombada com a raiz
    no ar, roda de cogumelos, canoa emborcada, carvoaria), sinal fixo a 12 m. As 8 canoas ficam na BORDA da mata, de lado
    pra quem chega (`broadsideYaw`), com chão claro ao fundo (casco de tinta sobre tronco ou sobre água some; teste de
    vista aberta e seca), numa malha própria toda de tinta (`matas:canoa`); e 18 miúdos de três tipos novos (jirau,
    colmeia, ossada de alce: ids 144 a 161), que ficam de pé depois de usados (`MINOR_PERMANENT`) e moram a até 6,5 m de
    uma trilha que já existia. `world/clearings.ts` abre corredor sem árvore alta até a forca do oeste e os totens (três
    rumos por totem de DENTRO da mata densa, a 20–30 m: `clearings.sight.test.ts`) e uma clareira de frente pra cada moinho.
    Quem chega ao achado final TENDO pegado os três elos conclui a cadeia (`rpg/chains.ts`: objeto único sem preço, nota
    "História concluída" e uma fala nova de Ilse, Sága ou Hakon, marcada em `story.flags["fim.*"]`); sem os elos, ou com o
    achado já revirado antes, é o prêmio normal.
  - `density.ts` — quão cheio é o vale, em número (`npx -y tsx tools/densidade.ts`): chão pisável, mato por
    hectare e a distância de cada ponto à coisa mais próxima, de dois jeitos: cenário (`densityReport`, tudo o que
    existe) e o que PAGA (`payoffReport`: lugar, achado, santuário, gente, bicho, marco, miúdo). `density.test.ts` trava
    "médio porém ultra denso" nos três (o que paga: mediana ≤ 23 m, p90 ≤ 33 m, máxima ≤ 47 m; `namedReport`, só o que
    tem nome e história, sem bicho nem gente: mediana ≤ 24 m, p90 ≤ 37 m, máxima ≤ 63 m).
    **Régua consertada na rodada 15**: `seen` só conta mata densa onde pinheiro NASCE (`denseTrees`, `TREE_CLEAR` = 4 m de
    água, lugar aplainado ou estrada: o lago e o largo do Vau têm máscara alta e nenhuma árvore) e as 16 pedras do cume
    contam como sinal (`ringSigns`). Com isso e os 50 miúdos: mediana 18 m, p90 52 m, 0,74% do chão sem nada, 22 pontos
    cegos (5·7·3·1·0·0·6 por faixa de x); corte "só o que paga ou tem nome" (`payingSigns`): 2,1% e p90 57 m. Os números
    mais abaixo neste parágrafo são da régua antiga.
    **Rodada 16**: o portal do cume conta a 36 m (era 60: a 44 m não lê em print); a bétula entra na conta com folga de
    água de 3 m (`TREE_WATER_CLEAR`); 31 miúdos novos (ids 212 a 242: jirau, árvore oca, ossada, toca, alforje; 243 no
    total). Pontos cegos na grade de 10 m, por faixa de x: com tudo 15 (3·0·5·1·0·0·6); sem as pedras do cume 16
    (3·1·5·1·0·0·6); só o que paga, sem as pedras 43 (7·10·9·1·3·5·8; eram 80). Mediana 17,1 m, p90 51,5 m, 0,50% sem
    nada. `tools/densidade.ts` imprime as três contas. Toda ossada aponta pro que ainda não foi achado a 40–150 m
    (`boneReveal` em `scout.ts`) e nenhum alforje repete alvo. **Mel**: só as 6 colmeias de palha curam (`COLMEIAS_DE_PALHA`,
    `MEL_HEAL` 5) e entram no modelo de poções de `economy.test.ts` (razão renda ÷ gasto ≤ 1,37); as árvores ocas enchem o
    FÔLEGO (efeito `stamina`, aplicado em `overworld.ts`). O diário separa quem contou cada rumo (`SCOUT_KINDS`: marca,
    laço, ossada). O relógio do HUD só diz "crepúsculo" com o sol posto (`DAY_PART` em `lib/daylight.ts`).
    `visibleReport` mede o que se VÊ de onde estou: distância ao sinal FIXO visível mais próximo (lugar, achado,
    santuário, marco, miúdo, trilha e farol: bicho e gente andam e não contam; alcance e topo de cada sinal em `world/signReach.ts` e
    `MINOR_SIGN`; raio do olho a 1,7 m sem bater no relevo e com no máximo `FOREST_MAX` = 12 m de mata densa, um modelo e
    não árvore por árvore). **A copa só tapa o raio abaixo de `CANOPY_BLOCK`** (12 m acima do chão): um farol de 20 m se vê por cima da mata de quem está FORA dela, mas não de dentro, onde o raio ainda está baixo e as copas em volta o tapam; vale pra todo sinal. **Miúdo só se lê até 12 m** (`MINOR_READ`, medido em print a 12, 16, 20 e 25 m: de longe é
    uma mancha de 3 colunas; os 24–32 m de antes inflavam a medida). **Trilha** conta a 8 m (`TRAIL_SEE`, com a regra dos 12 m), **farol** a 70 m (árvore morta: leque de papel claro de ~10 m, conta 4,5 m de massa), 30 m (totem: acima da copa, até 23 m, duas traves cruzadas de 4,4 e 4 m com chifres nas quatro pontas e três crânios em bloco: lê de qualquer rumo; o alcance só sobe depois de print) ou 70 m (fogo: a base da coluna de fumaça, 4,8 m, que afina até ~1,4 m no alto) e **cenário alto** a 40 m (cruzeiro: cruz latina de braços de 3 m), 40 m (forca de gibão: Γ de um poste grosso de 8 m, braço de 4 m pra um lado só virado de perfil pra estrada, mão-francesa grossa e um corpo pendurado (cabeça, tronco e pés) com ~3 m de céu entre ele e o poste; a largura real é 4,8 m mas o alcance só sobe depois de print) ou 100 m (moinho: quatro pás em X de painel cheio de 1,8 × 7,3 m, 8 m de largura a ~45° do plano das pás; de lado só a torre, 4 m, daria 60 m): brasa e chama não somam alcance, só o corpo cheio; alcance = largura / 0,064, ou seja, 4 colunas de tela (1 coluna ~ 0,016·d m). Com 2 colunas os alcances eram 70 a 200 m, e o print do cenário a 40 e a 70 m mostrou que a 70 m a peça é um cisco de 2 × 2 células: a mesma lição dos miúdos. As peças são toda de tinta (faixa clara sumia no papel do chão). Número real (144 miúdos, 24 marcos, 2.486 m de trilha em 182 trilhas, 6 faróis, 6 peças de cenário): mediana 22,4 m (era 39), p90 71 m (era "nada"), máxima 194 m, e 5,03% do chão sem nada à vista (era 23,1%); desses, 1,24% em aberto (`nothingOpen`, era 4,3%) e 3,79% dentro de
    mata densa (`nothingForest`, era 18,7%); de um ponto sem nada se anda no máximo 14 m até ver algo (`walkToSee`, era 28). A trilha custa caro por ponto coberto (só o alcance de 8 m, uma faixa de 16 m, a limita): com menos metros o total sobe (9,2% com 1.800 m, 8,6% com 2.000 m). Sem trilhas (com faróis e cenário; `tools/densidade.ts` imprime): 10,2% sem nada, 1,58% em aberto (eram 17,3% e 2,58% antes dos 30 miúdos novos), porque a trilha é sinal rasteiro e o vale não pode depender só dela; sem trilhas, faróis nem cenário, 12,7%. Sem só o cenário, a mediana sobe 2,6 m e o total 1 ponto (os 16 de mata, ids 128 a 143, ficam na mata e não dividem o aberto com ele). A linha de visada vale pra todo sinal do mesmo jeito: a mata densa só tapa o trecho do raio abaixo da copa (`CANOPY_BLOCK`, 12 m), então farol se vê por cima da mata de quem está fora dela, e não de dentro. Quem chama de
    longe são lugar, achado e marco; miúdo é achado de perto. `tools/densidade.ts` imprime também a medida antiga (com
    bicho e gente e mata de 25 m). Mexeu na altura de um sinal em `findSigns.ts`? Suba também em `signReach.ts` (um
    teste compara). `tools/miudos.ts --mais N` acrescenta miúdos (ids novos no fim) mirando essa medida; `--sem-trilha N` faz o mesmo olhando o chão que sobra sem a trilha, e os miúdos 98 a 127 saíram dele: só pedra riscada (20) e alforje (10), que não rendem ouro nem frasco nem virote (`economy.test.ts` está no limite), cada alforje apontando a achado ou marco a até 200 m, e cada um na mata densa ganha a sua trilha de borda (e as vias foram replanejadas: `tools/trilhas.ts 2295`; os ids 128 a 143 (6 laços de caçador, 6 marcas de batedor, 2 pedras e 2 alforjes, só XP e nota, saídos de `--sem-trilha 24 --peso-b 3`) ganharam as bordas deles (+193 m: o teto de trilha subiu a 2.500 m, as vias e os alcances não mudaram); três dos 30 anteriores saíram de dentro do Vau e do Forte, onde a trilha não entra); os marcos 12 a
    17 e os miúdos 92 a 97 saíram de uma busca de cobertura (guloso + trocas) sobre os pontos em aberto sem nada; os marcos 18 a 23 (`beacon` em `WAYMARKS`, índices só crescem) são os faróis, em mata fechada, achados pela mesma busca, agora olhando a mediana. As seis peças de `scenery.ts` MOVERAM seis miúdos (pedra no cruzeiro e na forca, toca no moinho; nenhum que um bilhete aponta), então os 98 de antes seguem 98 e o save não muda (os 30 novos só entram no fim).
  - `midgame.ts` — o `?mid`: um jogo pelo meio que passa pelos prêmios e pela experiência de verdade.
  - `game.ts`, `dragon.ts`, `player.ts`, `upgrades.ts`, `tuning.ts` — o duelo do dragão e o besteiro (herdados
    da arena; `upgrades.ts` e `tuning.ts` valem pros dois modos; a arena usa `T.arenaHpScale` na vida do dragão).
    A curva da linhagem (rodadas 1 a 9) é travada em `lineage.test.ts` com dois bots (`bot.ts`: perfeito e mediano);
    mexeu em `tuning.ts`? Rode esse teste e `lineage.hold.test.ts`. A economia NÃO depende mais do bot: usa um
    orçamento fixo de dano de duelo (`DUEL_DAMAGE_BUDGET` em `duelBot.ts`; um teste garante que o mediano fica a
    ±10% dele), conta os mesmos três dragões na renda e no gasto, com poção fracionária, e o teto de renda ÷ gasto
    é 1,40. Só o primeiro dragão paga ouro (`dragonGold`); os seguintes dão escama e XP.
    O rasante desce até a altura do besteiro e corrige a mira nos primeiros 40% do voo (antes passava 6 m acima e
    nunca acertava). **Espera variável**: da rodada 2 em diante, depois do aviso do sopro ou do rasante o dragão
    segura a pose por um tempo sorteado (`hold`, até `holdMax` 0,6 s; `isHolding`) e só então solta, com o evento
    `snap` (a segunda deixa): a linha do rasante trava no `snap`. No desenho a brasa pulsa depressa enquanto ele
    segura e olhos e brasa estouram na soltura (`SNAP_FLASH` em `render/dragonModel.ts`); no som, um estalo seco.
    O fogo mira só `fireLead` do passo do jogador: andar de lado escapa do sopro não enfurecido, parado ou em linha
    reta apanha. Medido e não atingido: quem esquiva por contagem perde ~2 duelos em 16 a mais que quem reage ao
    `snap` (o crítico pedia 4). `tools/calibra-dragao.ts` busca curva (`CALIBRA_AXES='{...}' npx vite-node tools/calibra-dragao.ts <min>`).
    `hud.ts` barras, bússola (o `!` mostra o destino, não a missão: `targetName`; o `?` em foco, o mais perto do centro, é desenhado `[?]` e ganha uma linha própria com o nome inteiro, a distância e o lado pra virar: `compassFocus`, `compassCaption` de 1 ou 2 linhas), grade do HUD.
- **Desenho em `src/render`**: só lê o estado.
  - `obra.ts` — o filtro. Passe de cor; passe de geometria (normal + profundidade) em que cada malha troca de
    material (`userData.geoMaterial`, ou o chapado pra quem está na `SILHOUETTE_LAYER`, ou o de normais); depois
    PREP (tom + contorno por amostra, 4×6 amostras por célula), MATCH (escolhe o glifo: pela forma do traço onde
    há contorno, pela rampa ` .':-=+` onde não há; polaridade por célula, alternada em xadrez no meio-tom), MERGE
    (`FAR_MERGE`, dois passes na resolução de célula, só nas células que o MATCH marca como soltas: troca de tom a que
    tem 6 dos 8 vizinhos do tom oposto, e reta vertical de 4 linhas de tinta contra papel ganha `|`; `?tune=merge:0`) e FINAL
    (atlas de glifos, paleta, moldura de dano/perigo/foco). **Regra de tom** (`TONE_DAY`/`TONE_NIGHT`): três tons e
    mais nada, tinta lisa, papel liso e uma marca leve entre os dois; de dia a curva é dura (mata em massa de
    tinta recortada por contorno, chão em papel), de noite é larga. Sem xadrez de polaridade nem mistura de glifos
    vizinhos. **Hachura** (`HATCH`): de dia e só de longe (entra entre ~24 e ~56 m), o relevo que cai na tinta
    ganha curvas de nível em papel, presas ao mundo, com passo em potência de 2 pela distância (`contourStep`);
    de perto (até 14–32 m, onde a hachura entra) o chão em sombra é pontilhado de papel preso ao mundo (`GROUND_SHADE`), e árvore,
    pedra e casa (tinta) se soltam dele. De dia o chão tem só dois tons (`groundFlat`): ao sol, papel liso (e sem pontilhado ordenado antes do corte). **Sol baixo**: só o chão (classe de relevo) ganha um ganho de exposição quando o sol baixa (`groundLift` em `lib/daylight.ts`, uniform `groundLift`), senão o vale inteiro virava tinta das ~15h45 em diante com o céu ainda claro; a sombra segue tinta (teto do ganho travado em teste). O ganho vale também pro CHÃO que se vê por dentro da besta (ela fica fora do passe de cor: sem isso era massa preta sobre chão de papel), e só pro chão: o material de cor do relevo grava `GROUND_COLOR_ALPHA` no alfa do passe de cor (`markGroundColor`), senão tronco, casa e bicho por dentro do contorno viravam papel. Com o disco do sol posto e o céu ainda claro a luz segue sem sombra projetada (`shadowK` em `lib/daylight.ts`). A LUZ não desce abaixo de `LIGHT_MIN_Y` (`lightDir` em `lib/daylight.ts`; o disco do sol segue o caminho de verdade): presa em ~53° (0,8), a sombra de um pinheiro fica em ~9 m o dia todo. Sombra comprida em 1 bit é faixa de tinta: a 40° (15 h) a mata inteira virava tinta e em campo aberto a faixa lia como rio; a hora se lê no disco do sol, no rumo da sombra e no céu. Com isso o chão plano tem a mesma luz das 7h30 às 16h30 e o `groundLift` só age no crepúsculo. **Pontos só na beira da sombra** (`SHADE_EDGE`): a amostra em sombra só leva ponto se houver chão ao sol a ~2,5 colunas ou 1,5 linha (8 leituras num anel); sombra funda é tinta lisa (pontos enchendo uma massa eram chiado). **Trilha** (`TRAIL_BAND`, no PREP): a beira, a 0,6 m do eixo, leva traço de duas amostras, achado pela derivada do campo de distância (`dFdx`/`dFdy`, calculada fora de qualquer `if`; sem leitura de vizinho). Ao sol o traço é de tinta, com falhas, ladeando o chão de papel; na sombra o miolo fica tinta lisa (sem hachura) e as beiras saem contínuas em papel (miolo em papel na sombra, de perto, era uma lâmina branca de meia tela). Rareia entre 26 e 40 m; de noite só até 12 m; o campo chega por `ObraPass.setTrail`. **Paredão** (`STEEP`): chão a mais de ~45° não leva pontos de sombra e ganha curva de nível desde 1,5 m (estrato de pedra; os pontos, enchendo meia tela, liam como céu estrelado). Os pontos de sombra RAREIAM com a distância (em 1 bit, ponto fraco ainda é ponto). **A mata de dia é dia**: árvore dentro de mata densa não projeta sombra (`castsShadow` em `world/propField.ts`; copa sobre copa cobria o chão de tinta e a mata lia como noite; decidido POR INSTÂNCIA: grupo misto leva o atributo `casts` e o material de profundidade `DEPTH_BY_INSTANCE`, sem dividir a malha, que custava chamada de desenho em todo quadro) e o chão de mata é papel como o campo (`FOREST_FLOOR` em `world/terrainMesh.ts`, um tico mais claro); tronco, bicho e sinal se recortam nele. Árvore de borda e de campo segue com sombra. **Tom por área** (`AREA_SNAP`, no MATCH): de dia, célula sem traço cujo
    entorno de 5 × 3 células é quase todo de um tom vai junto; além da zona do meio (~60 m) a janela é 7 × 5, basta maioria e não sobra meio-tom (`FAR_AREA`: copa rala vista do cume era retalho); a passagem de uma janela pra outra é uma faixa pontilhada de ±20% em volta dos ~60 m (a fração de amostras "de longe" da célula mistura janelas e limiares: trocar seco era uma costura que andava com a câmera), e célula de longe indecisa com os dois tons dentro ganha traço na fronteira em vez de virar bloco (`?tune=farEdge:0` desliga). **Longe em dois tons**: entre `calmNear` e `calmFar`
    o meio-tom some; encosta em papel que dá as costas pro sol de verdade ganha as curvas de nível da hachura em tinta (`SUN_SHADE`: a luz é presa em ~53°, o rumo do sol de verdade vai no quadro como `sun`; começa depois das 15 h e antes das 9 h, cheia às 16h30; o passo das curvas sai da tela, uma linha a cada 2–4 linhas de célula, e rareia até a crista; sonda `probeSunShade`); **ar ao longe** (`FAR_AIR`): de dia, chão em sombra além de ~140 m sai em PAPEL com as curvas em tinta, e a tinta cheia fica pro que está perto (a distância clareia: as massas pretas boiando no horizonte viram encosta riscada; de noite não vale). O corte NÃO é pontilhado por amostra: é a distância mais um ruído lento do mundo (`farCut`, células de 48 m, ±15%), então a costura é uma linha só e não inverte célula (sonda da costura a 118/140/162 m: ≤ 1% de trocas); `toneOf` sabe do corte (figura contra encosta em sombra ao longe não some: sonda do cubo a 60 m contra encosta a 220 m); as curvas andam em meio degrau de célula (`_` na sub-linha de baixo, `-` na do meio), contínuas; sonda `probeFarAir` com controles de perto, de noite e de costura. **Grão do entardecer** (`DUSK_GRAIN`, `duskGrainAt(sun.y)`): com o sol abaixo de ~22° o chão plano ao sol ganha pontos presos ao mundo, do tamanho de uma amostra de tela, entre 50 e 130 m, fora de trilha e estrada (o chão das 17 h não é mais o do meio-dia; marcado como piso, senão o MERGE apaga). **Estrada**: entra no filtro como trilha larga (`pathField` em `lib/world/trails.ts`, meia largura `ROAD_HALF`); as beiras seguem fracas além de 40 m; o céu é um tom só (`SKY_FLIP`: papel inteiro enquanto está claro, tinta de uma vez quando as estrelas acendem, com alguns segundos de troca por limiar ordenado; antes o zênite escurecia primeiro e o crepúsculo era uma faixa de papel sob um teto de tinta recortado em babado pelas nuvens). **Trilha fora do sol** (`TRAIL_BAND`): a faixa e uma margem ficam sem hachura nem vinco, as duas beiras saem em papel, e o miolo é o negativo do chão em volta (pontilhado onde a sombra é tinta lisa; tinta lisa onde o chão já tem ponto ou meio-tom, como ao luar). **Noite ao ar livre** (`puppetNight`): figura hostil é tinta com contorno em papel, e TODO inimigo é classe hostil desde que nasce (`setHostile` em `worldView.ts`), armando golpe ou não (de perto e parado virava laje de papel). **Teatro de sombras** (`PUPPET`): de dia, gente e bicho além
    de 2–4 m são silhueta de tinta com aro de papel (o risco do recorte fica, o de dentro some; de longe a figura só precisa estar um palmo na frente do fundo pra ganhar aro, `HALO_FRONT`). De dia a água é
    tinta com brilhos de papel. De dia (`HELD_OUT_DAY`) a besta fica fora do passe de cor (a `SILHOUETTE_LAYER` só entra no de geometria):
    é só contorno, e por dentro se vê o mundo; de noite e na cripta volta a ser desenhada com luz (e a brasa do virote com ela). **O acento tem um dono só**: o que brilha. O golpe armado NÃO pinta o contorno (era uma gaiola vermelha em volta do lobo): quem avisa é um ponto que brilha, os olhos do lobo que crescem (`TELL.eye`) e, em gente, um losango de brasa na ponta da arma (`TELL`, junta `tell` em `actorModels.ts`, tamanho pela distância). A decisão é POR CÉLULA no MATCH (`accentCell`: metade das amostras em brasa = bloco; menos que isso é franja e não pinta) e, no FINAL, uma franja sozinha que é o pico da vizinhança 3×3 vira um bloco só (`accentPeak`: brilho pequeno é sempre exatamente uma célula, nunca gaiola vermelha). **Contratroca** (`COUNTER`): silhueta além de 22 m cujo fundo é tinta sai em papel, e a decisão é POR FIGURA INTEIRA, nunca por amostra nem por célula (uma figura metade tinta, metade papel é pior que qualquer das duas): três passes na resolução de célula, só de dia e só com figura no quadro (`FIG_INIT` dá a cada célula de figura a própria caixa; `FIG_GROW` × 6 junta as caixas vizinhas; `FIG_VOTE` lê um anel de células em volta da caixa, os pés pesando metade, e vira a figura se `dark` do anel é tinta, com histerese `keep` pelo voto do quadro anterior). A figura virada ganha um anel de TINTA de um passo (senão o lobo de papel se fundia com a faixa de chão ao sol). Sondas `probeFigure`: figuras de 2 × 5, 5 × 5 e 20 × 9 células contra paredão de tinta, de papel e meio a meio, todas com polaridade inteira. **Brasa do mundo com alcance** (`GLOW_FAR`, `farGlowMaterial`, `setGlowDay` em `world/siteMeshes.ts`): a brasa não entra na profundidade do filtro, então o corte é no material: de dia fogueira, lanterna e mastro só acendem a até 60 m (torre 170 m), de noite a 260 m (torre 420 m); o corte é pela distância DE VERDADE ao olho (`vGlowDist`), não pela profundidade do plano (na beira da tela o plano encurta e a brasa acendia fora do alcance), e os olhos dos bichos têm alcance próprio (`eye`: 45 m de dia, 140 m de noite): de dia o vermelho ao longe era ponto sem dono, de noite é o chamariz. Acento é sim ou não (amostra de acento vira papel no PREP, senão a curva dura do dia o apagava; o aro de papel não o zera) e só vira bloco cheio em fonte compacta (`ACCENT_SOLID`, e a mancha que passa pela célula tem no máximo `ACCENT_RUN` células seguidas em cada direção: olho de lobo, brasa, tocha; `accentCompact` é o espelho em TS que os testes exercitam); coisa grande em acento segue traço. A moldura de dano é uma faixa lisa de acento de 1 a 2 linhas (`HURT_BAND`) numa borda só, a do lado do golpe, sem tingir a cena. O alfa do passe de geometria marca a classe de cada
    malha: 0,25 água (tom liso, traços e margem), 0,42 miúdos e marcos (aro de papel, guardam o miolo; `cut` no site, `CUT_GEO_MATERIAL`, opaco), 0,5 gente e bicho (aro de papel e, de dia, silhueta), 0,6 todo inimigo e o
    dragão (aro de papel; de noite tinta com contorno de papel), 0,7 a besta (só silhueta), 0,85 o relevo (leva hachura), 1 o resto. Os cortes entre as classes saem das constantes
    (`GEO_CUTS`); material de marca é `transparent` + `NoBlending` + `forceSinglePass`, senão a marca some calada.
    **Rodada 17**: o acento sai num passe próprio na resolução de célula (`ACCENT`, entre MERGE e FINAL: pico de franja e fonte compacta decididos uma vez por célula; o FINAL só lê). **Estrada** (`ROAD_BAND`): o campo de distância das trilhas tem um segundo canal (`road`, textura RG) e a estrada leva as duas beiras até 70–100 m, com passo de campo maior. **Ar ao longe** (`FAR_AIR`): as curvas têm passo do MUNDO em potência de 2 pela distância, a crista ganha traço, e encosta vista de cima (`down`: qualquer chão abaixo da altura do olho) não leva curva, nem a do ar ao longe nem a do sol da tarde (vista de cima toda curva de nível é uma régua horizontal). **Grão do fim de tarde** (`DUSK_GRAIN`) começa mais cedo (sol a 0,55). **Ao ar livre o chão tem dois tons a qualquer hora** (`groundTwo`; de noite o corte desce pra `NIGHT_POOL`): o meio-tom do chão no crepúsculo e de noite era uma cortina de pontos em fila. `TWILIGHT`: com o sol até ~14° abaixo do horizonte a estrada e a trilha seguem valendo (a hachura não: enchia a serra de tracinhos). De noite e na cripta a besta na mão é papel liso com contorno (lia como vila ao longe). **Face clara ao sol é papel liso** (`PAPER_SNAP`): tom quase papel de perto virava um `.` por célula (o tronco deitado do print 84; `?tune=paperSnap:0` desliga; sonda com controle). O miolo da trilha na sombra leva pontos ralos (`TRAIL_BAND.dots` 0,2). `onPass` é o gancho de medida por passe do `tools/orcamento.mjs`.
  - `worldView.ts` — a cena: relevo em ladrilhos, `world/propField.ts` (props instanciadas por pedaço, com
    modelo distante), `world/siteMeshes.ts`, `world/beacons.ts` (os 3 faróis em malha sólida, todos com brasa em acento no alto e o fogo com a coluna de fumaça que afina: `new Beacons(WAYMARKS)`, `group`, `update(t, dia)`), `world/scenery.ts` (as 6 peças de cenário alto, malha fixa toda de tinta, cada uma com um elemento que a nomeia, o X, a gaiola, a cruz: `new SceneryMeshes()` e `scene.add(x.group)`, sem `update`), `world/findSigns.ts` (o sinal de cada achado: fumaça, mastro,
    menir…; fumaça e lona são malhas sem luz, senão a luz as estraga: poste listrado, lona preta na sombra; o brilho
    de "tem o que pegar" é um fuso em pé, metade papel e metade tinta, que troca as metades a cada `SPARK_BLINK` s (uma das duas contrasta com qualquer fundo), nunca acento: `SPARK_RANGE`, `SPARK_TALL`; cada miúdo levanta
    um sinal alto do tipo dele, com as alturas de `MINOR_SIGN`: vara com flâmula, forquilha com saco, leque de lâminas escuras e claras, pano na pedra, estaca em T; o pano é em cruz e listrado escuro-claro-escuro, as duas malhas dos miúdos são classe de recorte (aro de papel na sombra) e o trecho de cada miúdo some quando ele é pego: `hideTaken`), `world/sky.ts`, `world/water.ts`, `world/cryptMesh.ts`,
    `actorModels.ts` (gente e bicho articulados; o lobo é desenhado maior que a regra e cresce com a distância, `WOLF_DRAW`; os olhos são cones de face única, que de longe encaram a câmera: `eyeTurn`; o olho ao longe tem ~1,3 célula (`EYE_K`) e o corpo alarga só de lado por `pose.wide`, na junta do corpo, sem cisalhar pescoço nem olhos; ao longe os dois se juntam num bloco só e descontam a escala do corpo, `EYE_FAR`, e o corpo alarga só de lado, `WOLF_WIDE`), `duelLayer.ts` + `dragonModel.ts`, `crossbow.ts`. Gente e bicho
    não entram no mapa de sombra (ele só se refaz por foco, sol ou cena: `shadowGate.ts`); cada um tem um disco no
    chão, numa instanciada só.
- **Rodada 17, regras**: razão renda ÷ gasto 1,32 / 1,33 com teto de 1,35 em `economy.test.ts` (o 3º reforço de Bram
  custa 350). Vantagens da linhagem em `PERK` (`upgrades.ts`): toda vantagem soma 4 de vida, o couro 14, e o leque
  repetido vale 0,5 e 0,25 do dano (`fanFactor`). O jogador de 70% (`lineage.besta.test.ts`) agora tem XP de 70% também
  (`PARTIAL_XP`). Escrito como NÃO ATINGIDO nos testes (`it.fails` com o número): a curva do mediano de 70% sobe +2 na
  rodada 9 (8 → 10; a regra é +1); esfera ≤ 0,5 m E golpes perdidos ≤ 3% juntos (3,2%); contador ≥ 2,5× (segue 2,45).
- **Rodada 17, fora do filtro**: o aviso "[E]" mora numa faixa fixa no pé da tela e nunca entra na janela livre do meio
  (30% × 40%: `promptBox`, `CENTER_CLEAR` em `lib/hud.ts`; tapava a peça que ele nomeia); marcadores da bússola do mesmo
  sinal a menos de `MARK_MERGE_COLS` colunas viram um só com contagem (`?3`). Lobo: cabeça maior ao longe (`HEAD_FAR`),
  corpo mais largo (`WOLF_WIDE.k` 2,4), olho de 1 célula de noite (`EYE_K`), cauda sem cisalhar (`tailBase`). O aviso de
  golpe em gente é a ARMA inteira em brasa (barra fina no eixo da arma, `TELL` + `weaponAxis`), não um losango: fogo é
  bloco, golpe é traço. Canoa em meia-lua com proa alta (`CANOA`, `canoaPerfil`), enforcado com braços e pernas soltos
  (`HANGED`), marca de batedor num poste torto com três tiras, ossada com galhada em duas pás e crânio com órbita.
- `src/worldMain.ts` — entrada do mundo: teclas, laço, HUD e painéis em DOM (presos à grade de células por
  `snapHud`), avisos, salvamento automático (`besteiro.save.v2` no localStorage). `src/sfx.ts` — sons sintetizados.

## Convenções
- TypeScript estrito, sem `any`. Regra de jogo mora em `src/lib` com teste; `render/` só desenha.
- Entrada de fora (jogo salvo) passa por esquema zod, com valor padrão em todo campo novo: save antigo tem que
  carregar. Há teste de save sem os campos novos.
- Mudou regra? O teste muda junto, dizendo a regra nova no nome. `economy.test.ts` falha se a renda passar de
  1,4× os gastos; os testes da arena provam que parado se morre e que o bot vence em várias sementes.
- Nada de alocação por quadro em `render/` (vetores e conjuntos de rascunho ficam no objeto).
- Antes de dar algo por pronto: `npm run typecheck`, `npm test` e print no navegador.
- **Print**: sem GPU aqui, o Chromium roda em SwiftShader (~1 quadro por segundo de verdade). Galeria sai de uma
  cópia congelada (`git worktree add --detach` + link do `node_modules`, outra porta), um navegador por print.
  Tempo de GPU se mede com `readPixels` depois de cada passe; `gl.finish()` não espera.
- **Personas**: a cada grande entrega, cinco críticos (subagentes, ver `tasks/personas.md`) olham a galeria e o
  código. Crítica e o que foi feito com cada ponto ficam em `tasks/criticas.md`.
- Plano em `tasks/todo.md`, lições em `tasks/lessons.md`.
