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
    (achados à mão), `minor.ts` (os miúdos: 98 achados pequenos, posições fixas geradas por `tools/miudos.ts`),
    `crypt.ts` (a masmorra), `collide.ts`. Cada marco de beira de vale tem uma inscrição (E: nota de lore + XP; são 18, e ler os 12
    primeiros — `MARCOS_CORE` — dá +1 frasco máximo, uma vez; os 6 postos depois só dão nota e XP) e cada miúdo uma interação única, com texto próprio e consequência de regra (`rpg/minorRewards.ts`, textos em
    `rpg/minorLore.ts`; save: `marksRead`, `minorsTaken`, e na história `heardMarks`, `heardMinors` e `herbs`). Os 42 bilhetes,
    alforjes e esconderijos apontam pra um alvo FIXO escolhido à mão pra bater com o texto (achado, marco ou outro
    miúdo; até 200 m), e três cadeias de três (aljava → alforje → esconderijo) terminam num achado. Aljava: 2 virotes;
    erva: três enchem um frasco e as que sobram viram frasco assim que a bolsa tem lugar; toca: desfecho fixo por id (fuga,
    lobos, esconderijo ou ninho). A toca de lobo só vira pega quando os lobos que acordou morrem (`awakeDens`, fora do save).
    Quem chega ao achado final TENDO pegado os três elos conclui a cadeia (`rpg/chains.ts`: objeto único sem preço, nota
    "História concluída" e uma fala nova de Ilse, Sága ou Hakon, marcada em `story.flags["fim.*"]`); sem os elos, ou com o
    achado já revirado antes, é o prêmio normal.
  - `density.ts` — quão cheio é o vale, em número (`npx -y tsx tools/densidade.ts`): chão pisável, mato por
    hectare e a distância de cada ponto à coisa mais próxima, de dois jeitos: cenário (`densityReport`, tudo o que
    existe) e o que PAGA (`payoffReport`: lugar, achado, santuário, gente, bicho, marco, miúdo). `density.test.ts` trava
    "médio porém ultra denso" nos três (o que paga: mediana ≤ 23 m, p90 ≤ 33 m, máxima ≤ 47 m; `namedReport`, só o que
    tem nome e história, sem bicho nem gente: mediana ≤ 24 m, p90 ≤ 37 m, máxima ≤ 63 m).
    `visibleReport` mede o que se VÊ de onde estou: distância ao sinal FIXO visível mais próximo (lugar, achado,
    santuário, marco e miúdo: bicho e gente andam e não contam; alcance e topo de cada sinal em `world/signReach.ts` e
    `MINOR_SIGN`; raio do olho a 1,7 m sem bater no relevo e com no máximo `FOREST_MAX` = 12 m de mata densa, um modelo e
    não árvore por árvore). **Miúdo só se lê até 12 m** (`MINOR_READ`, medido em print a 12, 16, 20 e 25 m: de longe é
    uma mancha de 3 colunas; os 24–32 m de antes inflavam a medida). Número real (98 miúdos, 18 marcos): mediana 39 m e
    23,1% do chão sem nada à vista, por isso o p90 é "nada"; desses, 4,3% em aberto (`nothingOpen`) e 18,7% dentro de
    mata densa (`nothingForest`); de um ponto sem nada se anda no máximo 28 m até ver algo (`walkToSee`). Quem chama de
    longe são lugar, achado e marco; miúdo é achado de perto. `tools/densidade.ts` imprime também a medida antiga (com
    bicho e gente e mata de 25 m). Mexeu na altura de um sinal em `findSigns.ts`? Suba também em `signReach.ts` (um
    teste compara). `tools/miudos.ts --mais N` acrescenta miúdos (ids novos no fim) mirando essa medida; os marcos 12 a
    17 e os miúdos 92 a 97 saíram de uma busca de cobertura (guloso + trocas) sobre os pontos em aberto sem nada.
  - `midgame.ts` — o `?mid`: um jogo pelo meio que passa pelos prêmios e pela experiência de verdade.
  - `game.ts`, `dragon.ts`, `player.ts`, `upgrades.ts`, `tuning.ts` — o duelo do dragão e o besteiro (herdados
    da arena; `upgrades.ts` e `tuning.ts` valem pros dois modos; a arena usa `T.arenaHpScale` na vida do dragão).
    A curva da linhagem (rodadas 1 a 9) é travada em `lineage.test.ts` com dois bots (`bot.ts`: perfeito e mediano);
    mexeu em `tuning.ts`? Rode esse teste. `hud.ts` barras, bússola, grade do HUD.
- **Desenho em `src/render`**: só lê o estado.
  - `obra.ts` — o filtro. Passe de cor; passe de geometria (normal + profundidade) em que cada malha troca de
    material (`userData.geoMaterial`, ou o chapado pra quem está na `SILHOUETTE_LAYER`, ou o de normais); depois
    PREP (tom + contorno por amostra, 4×6 amostras por célula), MATCH (escolhe o glifo: pela forma do traço onde
    há contorno, pela rampa ` .':-=+` onde não há; polaridade por célula, alternada em xadrez no meio-tom) e FINAL
    (atlas de glifos, paleta, moldura de dano/perigo/foco). **Regra de tom** (`TONE_DAY`/`TONE_NIGHT`): três tons e
    mais nada, tinta lisa, papel liso e uma marca leve entre os dois; de dia a curva é dura (mata em massa de
    tinta recortada por contorno, chão em papel), de noite é larga. Sem xadrez de polaridade nem mistura de glifos
    vizinhos. **Hachura** (`HATCH`): de dia e só de longe (entra entre ~24 e ~56 m), o relevo que cai na tinta
    ganha curvas de nível em papel, presas ao mundo, com passo em potência de 2 pela distância (`contourStep`);
    de perto (até 14–32 m, onde a hachura entra) o chão em sombra é pontilhado de papel preso ao mundo (`GROUND_SHADE`), e árvore,
    pedra e casa (tinta) se soltam dele. De dia o chão tem só dois tons (`groundFlat`): ao sol, papel liso (e sem pontilhado ordenado antes do corte). **Sol baixo**: só o chão (classe de relevo) ganha um ganho de exposição quando o sol baixa (`groundLift` em `lib/daylight.ts`, uniform `groundLift`), senão o vale inteiro virava tinta das ~15h45 em diante com o céu ainda claro; a sombra segue tinta (teto do ganho travado em teste). **A mata de dia é dia**: árvore dentro de mata densa não projeta sombra (`castsShadow` em `world/propField.ts`; copa sobre copa cobria o chão de tinta e a mata lia como noite) e o chão de mata é papel como o campo (`FOREST_FLOOR` em `world/terrainMesh.ts`, um tico mais claro); tronco, bicho e sinal se recortam nele. Árvore de borda e de campo segue com sombra. **Tom por área** (`AREA_SNAP`, no MATCH): de dia, célula sem traço cujo
    entorno de 5 × 3 células é quase todo de um tom vai junto. **Longe em dois tons**: entre `calmNear` e `calmFar`
    o meio-tom some; o céu é sempre dois tons lisos. **Teatro de sombras** (`PUPPET`): de dia, gente e bicho além
    de 2–4 m são silhueta de tinta com aro de papel (o risco do recorte fica, o de dentro some). De dia a água é
    tinta com brilhos de papel. De dia (`HELD_OUT_DAY`) a besta fica fora do passe de cor (a `SILHOUETTE_LAYER` só entra no de geometria):
    é só contorno, e por dentro se vê o mundo; de noite e na cripta volta a ser desenhada com luz (e a brasa do virote com ela). **O acento tem um dono só**: o que brilha e o golpe armado. Acento é sim ou não (amostra de acento vira papel no PREP, senão a curva dura do dia o apagava; o aro de papel não o zera) e só vira bloco cheio em fonte compacta (`ACCENT_SOLID` com no máximo `ACCENT_COMPACT` células cheias numa janela de 7 × 5: olho de lobo, brasa, tocha); coisa grande em acento segue traço, e o aro do golpe armado vale menos que o bloco (`RING_ACCENT`). A moldura de dano é uma faixa lisa de acento de 1 a 2 linhas (`HURT_BAND`) numa borda só, a do lado do golpe, sem tingir a cena. O alfa do passe de geometria marca a classe de cada
    malha: 0,25 água (tom liso, traços e margem), 0,42 miúdos e marcos (aro de papel, guardam o miolo; `cut` no site, `CUT_GEO_MATERIAL`, opaco), 0,5 gente e bicho (aro de papel e, de dia, silhueta), 0,6 inimigo em combate e
    dragão (aro em acento), 0,7 a besta (só silhueta), 0,85 o relevo (leva hachura), 1 o resto. Os cortes entre as classes saem das constantes
    (`GEO_CUTS`); material de marca é `transparent` + `NoBlending` + `forceSinglePass`, senão a marca some calada.
  - `worldView.ts` — a cena: relevo em ladrilhos, `world/propField.ts` (props instanciadas por pedaço, com
    modelo distante), `world/siteMeshes.ts`, `world/findSigns.ts` (o sinal de cada achado: fumaça, mastro,
    menir…; fumaça e lona são malhas sem luz, senão a luz as estraga: poste listrado, lona preta na sombra; o brilho
    de "tem o que pegar" é um fuso em pé, metade papel e metade tinta, que troca as metades a cada `SPARK_BLINK` s (uma das duas contrasta com qualquer fundo), nunca acento: `SPARK_RANGE`, `SPARK_TALL`; cada miúdo levanta
    um sinal alto do tipo dele, com as alturas de `MINOR_SIGN`: vara com flâmula, forquilha com saco, leque de lâminas escuras e claras, pano na pedra, estaca em T; o pano é em cruz e listrado escuro-claro-escuro, as duas malhas dos miúdos são classe de recorte (aro de papel na sombra) e o trecho de cada miúdo some quando ele é pego: `hideTaken`), `world/sky.ts`, `world/water.ts`, `world/cryptMesh.ts`,
    `actorModels.ts` (gente e bicho articulados; o lobo é desenhado maior que a regra e cresce com a distância, `WOLF_DRAW`; os olhos são cones de face única, que de longe encaram a câmera: `eyeTurn`), `duelLayer.ts` + `dragonModel.ts`, `crossbow.ts`. Gente e bicho
    não entram no mapa de sombra (ele só se refaz por foco, sol ou cena: `shadowGate.ts`); cada um tem um disco no
    chão, numa instanciada só.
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
