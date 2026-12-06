import * as THREE from "three";
import { FAR_MERGE } from "../lib/farMerge";
import { cellCoverage, normalizeMasks, SUB_X, SUB_Y } from "../lib/glyphShape";

/**
 * O filtro "Obra Dinn" em ASCII. A cena vira, em cinco passes:
 *  1. cor e (2.) normais + profundidade num alvo de 2×2 texels por amostra (supersample),
 *     com SUB_X × SUB_Y amostras por célula;
 *  3. preparo: cada amostra vira um tom (curva em S, pontilhado ordenado) e marca se é contorno
 *     (silhueta por profundidade, quina por normal);
 *  4. casamento: célula sem contorno ganha o glifo da rampa de tom; célula com contorno, o glifo
 *     de traço cuja forma de tinta mais se parece com o traço;
 *  5. tela: o glifo em duas cores (tinta e papel) e uma de acento pro que brilha.
 */

/** Traços simples: ponto, vírgula e retas. Ao longe o contorno só usa estes (colchete lá vira texto). */
const SIMPLE = " .,'`-_|/\\";
/** Traços: o contorno escolhe entre eles pela forma. Os simples primeiro. */
const STROKES = SIMPLE + ":;\"^~=+!()[]{}<>";
/** Cheios: só a rampa de tom usa. */
const FILLS = "*%#@&$8";
/** Glifos do atlas: os traços primeiro. Nada de letra: letra vira texto, não desenho. */
export const SHAPE_GLYPHS = STROKES + FILLS;
const SHAPE_N = STROKES.length;

/**
 * Rampa do preenchimento: só marcas leves. Meio-tom cheio (`#`, `@`) vira chiado; aqui o cinza é
 * tinta com pontos de papel ou papel com pontos de tinta, e o tom troca de polaridade no meio.
 */
export const RAMP_GLYPHS = " .':-=+";

/** Camada de quem não entra no contorno (céu, estrelas, fogo, faíscas, mato miúdo). */
export const NO_OUTLINE_LAYER = 1;
/** Camada de quem só ganha silhueta, sem quina interna (a besta na mão, coisa cheia de pecinha). */
export const SILHOUETTE_LAYER = 2;
/** Alfa que marca, no passe de geometria, quem é figura (gente e bicho) e quem só tem silhueta (a besta). */
const FIGURE_ALPHA = 0.5;
/** Miúdo e marco: ganham o aro de papel da figura, mas guardam o miolo (não viram silhueta ao longe). */
const CUT_ALPHA = 0.42;
const HELD_ALPHA = 0.7;
/** Alfa que marca o chão (o relevo): encosta em sombra ganha hachura em vez de virar breu. */
const GROUND_ALPHA = 0.85;
/** Alfa de figura hostil (todo inimigo: lobo, bandido, morto, dragão): de noite ao ar livre ela é tinta com contorno em papel. */
const HOSTILE_ALPHA = 0.6;
/** Alfa que marca a água: o filtro a desenha em tom liso com traços horizontais (não em pontilhado). */
const WATER_ALPHA = 0.25;
/**
 * Cortes entre as classes do alfa do passe de geometria, no meio de cada par vizinho (0 < água < figura <
 * recorte < figura < hostil < besta < chão < 1 = geometria comum). O GLSL usa estes números: mudar uma marca muda o corte junto.
 */
export const GEO_ALPHA = { water: WATER_ALPHA, cut: CUT_ALPHA, figure: FIGURE_ALPHA, hostile: HOSTILE_ALPHA, held: HELD_ALPHA, ground: GROUND_ALPHA } as const;
export const GEO_CUTS = {
  waterLo: WATER_ALPHA / 2,
  waterHi: (WATER_ALPHA + CUT_ALPHA) / 2,
  cutHi: (CUT_ALPHA + FIGURE_ALPHA) / 2,
  hostileLo: (FIGURE_ALPHA + HOSTILE_ALPHA) / 2,
  figureHi: (HOSTILE_ALPHA + HELD_ALPHA) / 2,
  heldHi: (HELD_ALPHA + GROUND_ALPHA) / 2,
  groundHi: (GROUND_ALPHA + 1) / 2,
} as const;
const cut = (v: number): string => v.toFixed(4);
/**
 * Alfa do preparo, lido pelo casamento: zona de distância (`near`: todo glifo de traço; `mid`; `far`: longe e céu;
 * 0 = água) mais uma marca: `keep` = o tom por área não mexe (figura, besta, acento, aro, ponto de sombra);
 * `figure` = silhueta do teatro de sombras (além de `keep`, a borda sem traço não ganha meio-tom).
 */
export const PREP_A = { far: 0.1, mid: 0.4, near: 0.7, keep: 0.1, figure: 0.2 } as const;
export const PREP_CUTS = {
  mid: (PREP_A.far + PREP_A.figure + PREP_A.mid) / 2,
  near: (PREP_A.mid + PREP_A.figure + PREP_A.near) / 2,
  keep: PREP_A.keep / 2,
  figure: (PREP_A.keep + PREP_A.figure) / 2,
} as const;

/**
 * A regra de tom, por escrito. Três tons e mais nada: **tinta lisa** (sombra), **papel liso** (luz) e, entre os
 * dois, **uma marca leve** da rampa. De dia a curva é dura: quase tudo cai num dos dois lisos, a mata vira massa
 * de tinta recortada por contorno e o chão vira papel (era tudo meio-tom, e a tela inteira chiava). De noite a
 * curva é larga: o pouco de luz da lanterna e das tochas precisa do meio-tom pra aparecer.
 * O acento tem um dono só: o que brilha (fogo, brasa, olho) e o golpe armado.
 */
export const TONE_NIGHT = { lo: 0.04, hi: 0.95 } as const;
export const TONE_DAY = { lo: 0.42, hi: 0.72 } as const;
/**
 * Sombra no chão: de dia e de perto, o relevo em sombra não é tinta chapada. Uma em cada `1 / fill` células do
 * mundo leva o tom `tone` (0 tinta .. 1 papel; a rampa o desenha como um ponto de papel) e as outras seguem tinta:
 * pontilhado preso ao chão, irregular, e não uma grade certinha na frente da tela. Some entre `near` e `far`
 * metros; a parede do vale ao longe é massa de tinta, e mais longe ainda leva hachura.
 */
export const GROUND_SHADE = { tone: 0.12, fill: 0.25, near: 14, far: 32 } as const;
/**
 * Os pontos de sombra só vivem na beira da sombra: uma amostra de chão em sombra leva ponto se houver chão ao sol
 * a até `x` colunas ou `y` linhas dela (8 leituras num anel); com uma só leitura ao sol a chance cai pela metade.
 * Sombra funda é tinta lisa: pontos de papel enchendo uma massa de tinta eram chiado, não grão.
 */
export const SHADE_EDGE = { x: 2.5, y: 1.5 } as const;
/**
 * Trilha pisada, desenhada no filtro a partir do campo de distância de `lib/world/trails.ts` (o tom do chão não
 * muda): a beira, a `half` m do eixo, leva um traço de duas amostras. Ao sol o traço é de tinta e falhado (uma em
 * cada `1 / (1 − duty)` células de `dash` m fica sem): dois riscos de pena ladeando o chão de papel. Na sombra o
 * miolo fica tinta lisa (sem hachura) e as beiras saem contínuas, em papel: o negativo. (Em tinta sobre papel a
 * trilha inteira lia como vala; com o miolo em papel na sombra, de perto era uma lâmina branca de meia tela.)
 * Rareia entre `far` e `end` metros; de noite só aparece até `night` m (o que a lanterna alcança).
 */
export const TRAIL_BAND = { half: 0.6, far: 26, end: 40, night: 12, dash: 0.6, duty: 0.92, clearMin: 0.4, clearK: 0.035, dots: 0.2 } as const;
/**
 * A estrada no filtro (o canal G do campo de trilhas marca o que é estrada). Tem 4,4 m de largura e é por ela que se
 * lê um cruzamento: as beiras vão até `far` m e rareiam até `end` (a trilha pisada acaba a 40 m), e valem também em
 * estrada OBLÍQUA à vista: lá uma amostra de tela anda metros no chão, e a regra da trilha (passo do campo abaixo de
 * 0,45 m por amostra) só deixava riscar a estrada que foge reto pra frente. O X do cruzamento nunca fechava. Na
 * estrada o passo pode ir até `step` m: com mais que isso a estrada inteira cabe numa amostra e vira um traço só.
 */
export const ROAD_BAND = { far: 70, end: 100, step: 2.2 } as const;
/** Acima deste `day` a besta sai do passe de cor (só contorno, o mundo por dentro); abaixo, volta a ser desenhada com luz. */
/** Fração de amostras de acento a partir da qual a célula sai como bloco cheio de acento (abaixo, só a marca é tingida). */
export const ACCENT_SOLID = 0.5;
/** Amostra do PREP com acento acima disto é brilho (o PREP só grava 0 ou 1: o aro em acento do golpe armado saiu na rodada 16). */
export const ACCENT_GLOW_CUT = 0.75;
/** No FINAL, célula com acento abaixo disto é FRANJA (não pinta, a não ser que seja o pico: ver `ACCENT_PEAK`). */
export const ACCENT_TINT = 0.25;
/**
 * O acento por célula que o MATCH grava: `ACCENT_SOLID` ou mais quando metade ou mais das amostras brilha; senão a
 * FRANJA, que não tinge: guarda quanto brilha, encolhido por `fringe` pra ficar abaixo de `ACCENT_TINT`. Vermelho
 * só com dono: bloco do que brilha (olho, brasa, ponta da arma de quem armou o golpe).
 */
export const ACCENT_CELL = { fringe: 0.4 } as const;
/** Espelho em TS do acento por célula do MATCH: `glow` é a contagem de amostras que brilham, `acc` a média crua do acento. */
export function accentCell(glow: number, acc: number, samples: number = 24): number {
  if (glow >= ACCENT_SOLID * samples) return Math.max(acc, ACCENT_SOLID);
  return (glow / samples) * ACCENT_CELL.fringe;
}
/**
 * Brilho pequeno sem célula dona: um olho de 1 célula que cai dividido entre duas ou quatro não enche metade de
 * nenhuma, e sem dono sumia (ou, antes, tingia quatro glifos). A célula de franja com pelo menos `min` de brilho
 * (fração da célula) que não encosta em célula cheia e é a MAIOR da vizinhança de 3 × 3 vira o bloco, sozinha
 * (empate: ganha a de cima, depois a da esquerda). Um brilho pequeno é sempre exatamente uma célula.
 */
export const ACCENT_PEAK = { min: 0.15 } as const;
/** Espelho em TS do pico de franja do FINAL: `g(x, y)` é o acento da célula como o MATCH grava (0 fora da grade). */
export function accentPeak(g: (x: number, y: number) => number, x: number, y: number): boolean {
  const me = g(x, y);
  if (me >= ACCENT_TINT || me < ACCENT_PEAK.min * ACCENT_CELL.fringe) return false;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const n = g(x + dx, y + dy);
      if (n >= ACCENT_SOLID) return false;
      if (n > me || (n === me && (dy < 0 || (dy === 0 && dx < 0)))) return false;
    }
  }
  return true;
}
/**
 * Bloco cheio só em fonte compacta: a mancha de acento que passa por esta célula tem no máximo `w` células seguidas
 * na horizontal, `h` na vertical e `d` em cada diagonal (olho de lobo: 2 a 3 × 1; brasa: 2 × 2). É o tamanho da
 * PRÓPRIA mancha: duas fontes pequenas lado a lado seguem bloco (a janela de 7 × 5 somava as duas e virava traço),
 * e um risco fino e comprido, em qualquer direção, segue traço.
 */
export const ACCENT_RUN = { w: 3, h: 2, d: 2 } as const;
/** Espelho em TS do teste do shader FINAL (é ele que os testes exercitam): `lit(x, y)` diz se a célula é de acento. */
export function accentCompact(lit: (x: number, y: number) => boolean, x: number, y: number): boolean {
  const run = (dx: number, dy: number, max: number): boolean => {
    let n = 1;
    for (const sgn of [1, -1]) {
      for (let k = 1; k <= max; k++) {
        if (!lit(x + dx * k * sgn, y + dy * k * sgn)) break;
        n++;
      }
    }
    return n <= max;
  };
  return run(1, 0, ACCENT_RUN.w) && run(0, 1, ACCENT_RUN.h) && run(1, 1, ACCENT_RUN.d) && run(1, -1, ACCENT_RUN.d);
}
/**
 * Aro da figura: ela precisa estar na frente do ponto por esta fração de distância. De perto 4% (o chão aos pés
 * não ganha aro); de longe 0,8%: a 30 m, 4% são 1,2 m, e o lobo encostado no tronco ficava sem aro nenhum, só
 * com os olhos (tinta sobre tinta).
 */
/**
 * Céu de um tom só. Com o zênite escurecendo antes do horizonte, o crepúsculo era uma faixa de papel debaixo de um
 * teto de tinta, e as nuvens recortavam a fronteira em babado. Agora o céu inteiro é papel enquanto `skyK` (o
 * quanto o céu está claro, 0..1, em `world/sky.ts`) está acima de `from + span`, e vira tinta de uma vez ao cair
 * abaixo de `from` (é quando as estrelas acendem). Entre os dois, as células trocam aos poucos por um limiar
 * ordenado (alguns segundos de jogo), pra meia tela não piscar num quadro só.
 */
export const SKY_FLIP = { from: 0.3, span: 0.03 } as const;
/**
 * Sombra do sol de verdade. A luz é presa em ~53°, então a encosta virada pro leste segue em papel às 17 h e a serra
 * do poente era um paredão branco igual ao céu. Chão em papel cuja face dá as costas pro sol de verdade (produto
 * escalar abaixo de `from`, cheio em `full`) ganha as curvas de nível da hachura em TINTA sobre o papel, a partir de
 * `near` metros. O passo entre curvas sai da TELA (pelo menos `rows` passos de 2 amostras entre duas curvas: uma
 * linha a cada 2 a 4 linhas de célula, em encosta suave ou paredão, sem moiré), e a hachura rareia até a crista
 * (some a `crest[0]` amostras do céu acima, meia a `crest[1]`): a crista segue sendo o contorno. Entra aos poucos
 * com o sol baixando (`ramp` × `sunLow`): de tarde a serra do poente se enche de linhas, de manhã a do nascente, ao
 * meio-dia nenhuma. Chão plano não leva (a mesma regra da hachura).
 */
export const SUN_SHADE = { from: -0.02, full: -0.3, near: 60, duty: 0.9, rows: 6, crest: [14, 34], ramp: 2.5, lowFrom: 0.62, lowTo: 0.12 } as const;
/** Quão baixo está o sol: 0 acima de ~38° (`lowFrom`, altura do vetor unitário), 1 a ~7° (`lowTo`) e abaixo. */
/**
 * Grão do fim de tarde. A luz não desce de ~53° (sombra comprida em 1 bit é faixa de tinta: ver `LIGHT_MIN_Y`), então
 * o chão plano das 17 h era igual ao do meio-dia, e três rodadas de crítica cobraram "o chão tem de mudar com a
 * hora". Com o sol abaixo de `from` (altura do disco, ~15h30 e ~8h30) o chão ao sol ganha pontos de tinta presos ao
 * mundo, até `max` das casas da grade com o sol em `to` (~17h30): o papel vai sujando até o crepúsculo virar a
 * página. (Com `from` em 0,38 o grão só nascia às 16h20: quando o relógio dizia "fim de tarde", às 16h30, o chão
 * ainda era o do meio-dia.) Cada ponto mora no centro de uma casa da grade do mundo e tem tamanho de tela (`dot`: meia largura e meia
 * altura, em amostras): uma célula de largura por meia de altura.
 * Some entre `near` e `far` metros (ao longe ponto vira ruído) e não entra na trilha pisada.
 */
export const DUSK_GRAIN = { from: 0.55, to: 0.12, max: 0.32, dot: [1.5, 1], near: 50, far: 130 } as const;
export const duskGrainAt = (sunY: number): number => {
  const t = Math.min(1, Math.max(0, (DUSK_GRAIN.from - sunY) / (DUSK_GRAIN.from - DUSK_GRAIN.to)));
  return DUSK_GRAIN.max * t * t * (3 - 2 * t);
};
export const sunLowAt = (sunY: number): number => Math.min(1, Math.max(0, (SUN_SHADE.lowFrom - sunY) / (SUN_SHADE.lowFrom - SUN_SHADE.lowTo)));
export const skyPaperAt = (skyK: number): number => Math.min(1, Math.max(0, (skyK - SKY_FLIP.from) / SKY_FLIP.span));
export const HALO_FRONT = { near: 0.04, far: 0.008, from: 10, to: 25 } as const;
/**
 * Paredão: chão com a normal abaixo de `lo` (mais de ~45°) é rocha em tinta. Ali os pontos de sombra de perto
 * saem e as curvas de nível entram já a `near` metros (no resto do chão, só a `HATCH.near`): estrato de pedra, e
 * não um campo de pontos que, enchendo meia tela, lia como céu estrelado ao meio-dia. Entre `lo` e `hi`, mistura.
 */
export const STEEP = { lo: 0.72, hi: 0.86, near: 1.5 } as const;
/**
 * Tom por área ao longe (célula além da zona do meio, ~60 m): a janela cresce pra 7 × 5 e basta maioria `snap`;
 * o que a vizinhança não decide vai pro lado do próprio tom, sem meio-tom. Copa rala vista de cima ou de longe
 * era um retalho de tinta e papel de 2 a 4 células com franja de "+" e ":" (o cume e a encosta malhados).
 * A passagem de perto pra longe não é uma linha: a zona do meio acaba pontilhada entre (1 ± `blend`) × ~60 m, e a
 * fração de amostras "de longe" da célula (0 a 1) mistura as duas janelas e os dois limiares (trocar seco desenhava
 * uma costura que andava com a câmera). **Borda de massa**: célula de longe que a vizinhança não decidiu e que tem
 * os dois tons dentro dela ganha um traço na fronteira (de `_ / \ |`: só glifo simples), em vez de virar bloco
 * cheio; a borda em escada das massas ao longe vira contorno.
 */
export const FAR_AREA = { rx: 3, ry: 2, snap: 0.55, blend: 0.2 } as const;
/**
 * Maioria ao longe (o passe MERGE; regra e espelho em `lib/farMerge`). O que o MATCH escreve no canal b da célula:
 * 0 = não mexer; `flat` = pode trocar (a marca some); `stroke` = pode trocar (o traço fica). `?tune=merge:0` desliga.
 */
export const MERGE_B = { flat: 0.5, stroke: 1.0 } as const;
/** O glifo do traço da reta vertical. */
export const BAR_GLYPH = SIMPLE.indexOf("|");
/**
 * Traço encostado na borda lateral da célula é puxado uma amostra pra dentro antes do casamento (1 = ligado). Medido
 * no shader de verdade (`npm run sonda`): sem isto a vertical de 1 amostra some em 2 de 4 fases e a de 2 em 1 de 4.
 */
export const EDGE_PULL = 1;
/**
 * Campo de meio-tom, de dia: célula sem traço com esta fração das 15 vizinhas (5 × 3) também em meio-tom vira tom
 * liso (o da vizinhança). Um pano grande de meio-tom saía como a mesma marca da rampa repetida em bloco ("=" ou "+"
 * em ladrilho); assim só a beira do pano guarda a marca.
 */
export const TILE_FIELD = 0.8;
export const HELD_OUT_DAY = 0.5;
/** Largura máxima (linhas de texto) da faixa de dano na borda da tela, no golpe mais forte; some afinando até 1. */
export const HURT_BAND = 2;

/**
 * Teatro de sombras: de dia, gente e bicho além de `far` metros são silhueta de tinta lisa com aro de papel;
 * aquém de `near` têm o detalhe de sempre (rosto, roupa). Entre os dois, a figura escurece aos poucos.
 */
export const PUPPET = { near: 2, far: 4 } as const;
/**
 * Ar ao longe, por escrito. De dia, a encosta em sombra do outro lado do vale (a serra a 250 m ou mais) caía em tinta
 * lisa: uma fita preta solta acima da orla (o print 44), massas que boiam no horizonte (30). Na gravura a distância
 * clareia: além de `from` m o chão em sombra sai em PAPEL com as curvas de nível em tinta (o mesmo traço do
 * `SUN_SHADE`, com passo tirado da tela), e a tinta cheia fica pro que está perto. A distância do corte varia DEVAGAR
 * no mundo (ruído de valor em células de `grain` m, amplitude `band` × `from`): a costura é uma linha orgânica. Com o
 * pontilhado por célula de tela (rodada 15) a polaridade das curvas trocava de célula em célula, um tabuleiro de 40 m
 * de fundo. As curvas saem em meios degraus de célula (só `_` e `-`): em tracinhos soltos liam como papel sujo. Só de dia (`groundFlat`): de noite
 * a serra segue massa. Árvore, pedra e casa não mudam (não são chão). `toneOf` (o fundo que a contratroca lê) sabe
 * deste corte: senão a figura a 160 m contra a encosta virava papel sobre papel.
 * O passo das curvas é do MUNDO (`step` m de altura por metro de distância, em potência de 2), não da tela: encosta
 * íngreme junta as curvas e escurece, o fundo do vale fica limpo. Com o passo tirado da tela (rodada 16) toda encosta
 * tinha uma linha a cada 2 a 4 filas, igual no plano e no paredão: papel pautado, "chuva", sem forma de serra.
 * Só encosta mais íngreme que `flat` (altura da normal; 0,96 = 16°) leva curva: no fundo do vale, quase plano e visto
 * rasante, qualquer curva de nível se achata numa régua horizontal de ponta a ponta da tela.
 * Encosta vista DE CIMA (o olho a mais de `down` de altura por metro de distância acima do ponto: do cume, a serra
 * que cai aos pés) também fica limpa, tanto no ar ao longe quanto na encosta que dá as costas pro sol da tarde: ali toda curva de nível é uma horizontal, e a encosta inteira virava pauta.
 * Quem desenha o que se vê de cima são as cristas, as massas de mata e a estrada. De lado ou de baixo a curva veste o
 * relevo e fica.
 * Cada massa de chão ao longe ganha a CRISTA em traço quando o que está atrás fica `crest` mais longe (0,4 = 1,7
 * vez): sem ela não se apontava onde um morro acaba e o seguinte começa.
 */
export const FAR_AIR = { from: 140, band: 0.3, grain: 48, step: 0.06, crest: 0.4, flat: 0.96, down: [0, 0.03] } as const;
/** Espelho em TS do corte do ar ao longe: `n` é o ruído de valor (0..1) naquele ponto do mundo. */
export function farAirCut(n: number): number {
  return FAR_AIR.from * (1 - FAR_AIR.band / 2 + FAR_AIR.band * n);
}
/**
 * Contratroca: de dia, a silhueta além de `from` metros cujo FUNDO é tinta sai em PAPEL (escuro sobre claro, claro
 * sobre escuro). A decisão é por FIGURA INTEIRA, não por amostra: três passes na grade de células acham a caixa de
 * cada figura conexa (`FIG_INIT`, `FIG_GROW`) e dão um voto só por caixa (`FIG_VOTE`); o PREP lê o voto com uma
 * leitura. Por amostra (rodadas 15 e 16) a figura pequena trocava, a grande nunca, e a média saía em anel ou em
 * retalho: cada amostra via um pedaço diferente do fundo.
 * - o voto olha o anel de células em volta da caixa (até `ring` pontos, dois por célula): com peso de pelo menos
 *   `min` visto e `dark` dele em tinta, a figura troca. O chão sob os pés pesa `feet`: pé some no chão em qualquer
 *   polaridade, quem nomeia o bicho é o dorso e a cabeça contra o que está atrás;
 * - quem trocou no quadro passado segue trocado até o escuro cair abaixo de `keep` (sem isso a figura que anda na
 *   divisa pisca);
 * - a distância é a do ponto mais perto da figura numa grade fixa de `lattice` × `lattice` dentro da caixa: é a
 *   mesma pra todas as células dela. De perto não vale: lá o aro de papel e o tamanho bastam;
 * - caixa maior que `maxW` × `maxH` células não é figura, é cenário (o dragão em cima do jogador): fica como está;
 * - a caixa se espalha por corridas de até `reach` células, `passes` voltas alternando linha e coluna (número par).
 * A figura trocada não ganha aro de papel: o aro engordava o papel e fechava o vão entre as patas.
 */
export const COUNTER = { from: 22, dark: 0.6, keep: 0.45, min: 4, feet: 0.5, ring: 32, lattice: 5, maxW: 64, maxH: 40, reach: 24, passes: 6 } as const;
/**
 * Tom por área: de dia, uma célula sem traço cujo entorno (5 × 3 células) está a mais desta fração num tom liso
 * vai junto com ele. Abaixo de ~0,7 come peça fina de duas células; acima de ~0,8 não tira a mancha de uma.
 */
export const AREA_SNAP = 0.62;
/**
 * Crepúsculo: com o sol entre o horizonte e `to` abaixo dele (altura do vetor unitário; ~19h05 e ~4h55) ainda há luz
 * no céu. O chão já é tinta, mas o desenho de linha do dia (curvas de nível, beiras de trilha e de estrada) segue
 * valendo, e some aos poucos até `to`.
 */
/**
 * De noite fechada o chão em dois tons vira papel já acima deste tom (de dia, 0,5): o que a lanterna alcança é uma
 * poça de papel em volta do besteiro, com beira; o luar sozinho fica abaixo e o resto do chão é tinta.
 */
export const NIGHT_POOL = 0.3;
/**
 * Ao ar livre, com luz, o tom QUASE papel (acima de 1 - `PAPER_SNAP`) é papel liso. De perto esse tom passava pelo
 * pontilhado ordenado e a média da célula dava a marca mais leve da rampa em TODA célula: a face de cima de um tronco
 * deitado ao sol era um trapézio de "." em fila (print 84 da rodada 16, medido no PREP: tom 0,93 em xadrez de Bayer).
 * Ao longe a curva já aperta em dois tons; isto dá o mesmo de perto. Na cripta e de noite o meio-tom fica.
 */
export const PAPER_SNAP = 0.2;
export const TWILIGHT = { from: -0.12, to: -0.25 } as const;
export function twilightAt(sunY: number): number {
  const t = Math.min(1, Math.max(0, (sunY - TWILIGHT.to) / (TWILIGHT.from - TWILIGHT.to)));
  return t * t * (3 - 2 * t);
}
/** Um limiar da curva em S pro quanto é dia (0 noite e cripta, 1 sol alto). */
export function toneAt(night: number, day: number, k: number): number {
  return night + (day - night) * Math.min(1, Math.max(0, k));
}
/**
 * A hachura, por escrito. Encosta em sombra de dia caía inteira na tinta lisa: meia tela preta, sem forma.
 * Agora a serra em tinta ganha **curvas de nível** em papel: um traço onde a altura do mundo cruza um múltiplo
 * do passo. O passo dobra a cada dobra de distância (a densidade na tela fica a mesma); a curva que não existe
 * na oitava seguinte vai rareando ao longo da oitava, em vez de sumir num anel em volta do jogador. A curva é
 * presa ao mundo (altura e posição, nada da câmera), então não nada quando a cabeça vira.
 * **Só de longe**: de perto as curvas abrem em leque pro ponto de fuga e viram chuva; o chão em sombra perto
 * do jogador segue massa de tinta. Chão plano não leva; árvore, pedra e casa seguem massa e se soltam da serra.
 */
export const HATCH = {
  /** altura entre curvas, por metro de distância (antes de arredondar pra potência de 2) */
  step: 0.16,
  /** fração de cada curva que é traço (o resto é falha) */
  duty: 0.9,
  /** antes disto não há hachura (entra aos poucos, de 0,6× a 1,4× deste valor) */
  near: 40,
  /** além disto a encosta volta a ser massa lisa; a serra do outro lado do vale ainda leva (a 300–500 m ela enche a tela) */
  far: 900,
  /** componente "pra cima" da normal acima da qual o chão é plano demais pra hachura */
  flat: 0.97,
  /** comprimento (m) de cada trecho da curva que pode falhar */
  dash: 9,
} as const;
/** O passo entre curvas de nível a uma distância: potência de 2, pra curva de longe cair em cima da de perto. */
export function contourStep(dist: number, step: number = HATCH.step): number {
  return 2 ** Math.floor(Math.log2(Math.max(dist * step, 0.125)));
}
/** Troca, no shader de normais do three, o "alfa = 1" do material opaco pela marca da classe. Falha alto se o three mudar. */
export function stampAlpha(fragment: string, alpha: number): string {
  const out = fragment.replace(/#ifdef OPAQUE\s+gl_FragColor\.a = 1\.0;\s+#endif/, `gl_FragColor.a = ${alpha.toFixed(4)};`);
  if (out === fragment) throw new Error("obra: o shader de normais do three mudou; a marca de alfa do chão não entrou");
  return out;
}
/**
 * Material de geometria do relevo (`userData.geoMaterial` dos ladrilhos do chão). **Opaco**, com a marca escrita
 * no shader: como "transparente" o relevo ia pro fim da fila, de trás pra frente, e nada atrás do morro era
 * rejeitado cedo.
 */
/**
 * Alfa que o material de COR do relevo grava (o resto da cena grava 1). A besta fica fora do passe de cor de dia, e
 * o passe de geometria só sabe que ali é "besta": é por este alfa que o filtro sabe se o que se vê por dentro dela
 * é chão (e ganha a compensação de sol baixo) ou tronco, casa e bicho (que não ganham: viravam papel às 16h30).
 */
export const GROUND_COLOR_ALPHA = 0.5;
/** Faz um material de cor do three gravar `GROUND_COLOR_ALPHA` no alfa. Falha alto se o three mudar o shader. */
export function stampColorAlpha(fragment: string, alpha: number = GROUND_COLOR_ALPHA): string {
  const mark = "#include <opaque_fragment>";
  if (!fragment.includes(mark)) throw new Error("obra: o shader de cor do three mudou; a marca de alfa do chão não entrou");
  return fragment.replace(mark, `${mark}\n\tgl_FragColor.a = ${alpha.toFixed(4)};`);
}
export function markGroundColor<T extends THREE.Material>(material: T): T {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = stampColorAlpha(shader.fragmentShader);
  };
  material.customProgramCacheKey = () => "cor-chao";
  return material;
}
export const GROUND_GEO_MATERIAL = new THREE.MeshNormalMaterial({ side: THREE.FrontSide });
GROUND_GEO_MATERIAL.onBeforeCompile = (shader) => {
  shader.fragmentShader = stampAlpha(shader.fragmentShader, GROUND_ALPHA);
};
GROUND_GEO_MATERIAL.customProgramCacheKey = () => "geo-chao";
/**
 * Material de geometria de miúdo e marco (malhas fixas e grandes): a classe de figura, mas **opaco** e só de
 * frente, como a cor. O de gente e bicho é transparente e de dois lados: numa malha fixa de 128 m ia pro fim
 * da fila, e peça aberta (couro, estandarte) virava silhueta por trás, onde a cor não desenha nada.
 */
export const CUT_GEO_MATERIAL = new THREE.MeshNormalMaterial({ side: THREE.FrontSide });
CUT_GEO_MATERIAL.onBeforeCompile = (shader) => {
  shader.fragmentShader = stampAlpha(shader.fragmentShader, CUT_ALPHA);
};
CUT_GEO_MATERIAL.customProgramCacheKey = () => "geo-recorte";
/** Material de geometria de inimigo em combate e do dragão: figura com aro em acento. */
export const HOSTILE_GEO_MATERIAL = new THREE.MeshNormalMaterial({
  side: THREE.DoubleSide,
  transparent: true,
  forceSinglePass: true,
  opacity: HOSTILE_ALPHA,
  blending: THREE.NoBlending,
});
/** Material de geometria da água (`userData.geoMaterial` do lago e do rio). */
export const WATER_GEO_MATERIAL = new THREE.MeshNormalMaterial({
  side: THREE.DoubleSide,
  transparent: true,
  forceSinglePass: true,
  opacity: WATER_ALPHA,
  blending: THREE.NoBlending,
});
/**
 * Material de geometria de gente e bicho (`userData.geoMaterial`): a normal de sempre, com a marca
 * de figura no alfa. "Transparente" sem mistura, só pra o alfa chegar ao alvo.
 */
export const FIGURE_GEO_MATERIAL = new THREE.MeshNormalMaterial({
  side: THREE.DoubleSide,
  transparent: true,
  forceSinglePass: true, // sem isto o three desenha costas e frente em duas chamadas
  opacity: FIGURE_ALPHA,
  blending: THREE.NoBlending,
});

const RAMP_N = 24;
const GW = 48;
const GH = 80;
const ATLAS_COLS = 16;

export type Palette = { name: string; ink: number; paper: number; accent: number };

/** Paletas de duas cores e um acento, como monitores velhos. */
export const PALETTES: readonly Palette[] = [
  { name: "osso", ink: 0x0d0c0b, paper: 0xe9e2d0, accent: 0xff6a3d },
  { name: "pergaminho", ink: 0x231a12, paper: 0xf2deb0, accent: 0xc8361f },
  { name: "fósforo", ink: 0x030a05, paper: 0x7dffa0, accent: 0xfff27a },
  { name: "âmbar", ink: 0x0d0600, paper: 0xffb540, accent: 0xfff0d0 },
  { name: "geada", ink: 0x0a0f18, paper: 0xc8e4ff, accent: 0xff7860 },
];

export function gridFor(width: number, height: number, cellH: number): { cols: number; rows: number } {
  const cellW = cellH * 0.6;
  return { cols: Math.max(8, Math.floor(width / cellW)), rows: Math.max(4, Math.floor(height / cellH)) };
}

/** Atlas dos glifos, a máscara de forma (SUB_X × SUB_Y) de cada um e a rampa de tom. */
function makeGlyphs(): { atlas: THREE.CanvasTexture; masks: THREE.DataTexture; rows: number; ramp: number[] } {
  const n = SHAPE_GLYPHS.length;
  const rows = Math.ceil(n / ATLAS_COLS);
  const c = document.createElement("canvas");
  c.width = GW * ATLAS_COLS;
  c.height = GH * rows;
  const g = c.getContext("2d", { willReadFrequently: true });
  if (!g) throw new Error("sem canvas 2d pro atlas de glifos");
  g.fillStyle = "#000";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#fff";
  g.font = `bold ${GH * 0.82}px Consolas, "Cascadia Mono", Menlo, monospace`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const raw: Float32Array[] = [];
  for (let i = 0; i < n; i++) {
    const x = (i % ATLAS_COLS) * GW;
    const y = Math.floor(i / ATLAS_COLS) * GH;
    g.save();
    g.beginPath();
    g.rect(x, y, GW, GH);
    g.clip();
    g.fillText(SHAPE_GLYPHS[i], x + GW / 2, y + GH / 2 + GH * 0.04);
    g.restore();
    raw.push(cellCoverage(g.getImageData(x, y, GW, GH).data, GW, GH, 4));
  }
  const masks = normalizeMasks(raw);
  // textura SUB_Y × n em RGBA: o texel (linha r, glifo i) guarda as SUB_X amostras daquela linha
  const data = new Float32Array(SUB_Y * n * 4);
  masks.forEach((m, i) => {
    for (let r = 0; r < SUB_Y; r++) for (let k = 0; k < SUB_X; k++) data[(i * SUB_Y + r) * 4 + k] = m[r * SUB_X + k];
  });
  // rampa: pra cada um de RAMP_N tons, o glifo da rampa de tinta média mais perto
  const mean = (m: Float32Array) => m.reduce((a, b) => a + b, 0) / m.length;
  const rampIds = [...RAMP_GLYPHS].map((ch) => SHAPE_GLYPHS.indexOf(ch)).filter((i) => i >= 0);
  const top = Math.max(...rampIds.map((i) => mean(masks[i])));
  const ramp: number[] = [];
  for (let t = 0; t < RAMP_N; t++) {
    const want = (t / (RAMP_N - 1)) * top;
    let best = rampIds[0];
    for (const i of rampIds) if (Math.abs(mean(masks[i]) - want) < Math.abs(mean(masks[best]) - want)) best = i;
    ramp.push(best);
  }
  const maskTex = new THREE.DataTexture(data, SUB_Y, n, THREE.RGBAFormat, THREE.FloatType);
  maskTex.needsUpdate = true;
  const atlas = new THREE.CanvasTexture(c);
  // o atlas é bem maior que a célula na tela: sem mipmap, ponto e vírgula somem e cintilam
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  atlas.magFilter = THREE.LinearFilter;
  atlas.generateMipmaps = true;
  return { atlas, masks: maskTex, rows, ramp };
}

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

// cabeça comum ao PREP e ao voto da contratroca: uniformes e as leituras de classe, profundidade e tom
const PREP_HEAD = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tNormal;
uniform sampler2D tDepth;
uniform vec2 clip;
uniform float edges;
uniform float exposure;
uniform float gamma;
uniform float dither;
uniform float lineFar;
uniform float crease;
uniform float creaseFar;
uniform float lo;
uniform float hi;
uniform float black; // abaixo disto é tinta lisa; acima de 1 - black, papel liso
uniform float calmNear; // o pontilhado some entre calmNear e calmFar (ao longe, tom chapado)
uniform float calmFar;
uniform float simpleFar; // além disto o contorno só usa traço simples
uniform float groundFloor; // de dia, tom dos pontos do chão em sombra de perto (ver GROUND_SHADE); 0 desliga
uniform float groundFill;
uniform float groundFlat; // 0 noite e cripta .. 1 dia: o que é só do chão de dia (ar ao longe, alcance da trilha)
uniform float openLight; // 0 noite fechada e cripta .. 1 dia e crepúsculo (ver TWILIGHT): alcance da trilha e da estrada
uniform float groundCut; // tom acima do qual o chão em dois tons é papel (0,5 de dia; menos de noite: ver NIGHT_POOL)
uniform float paperSnap; // 0 = sem; > 0: tom acima de 1 - paperSnap é papel liso (ver PAPER_SNAP)
uniform float groundTwo; // 0 chão com meio-tom (cripta) .. 1 chão em dois tons (ao ar livre, a qualquer hora)
uniform float groundLift; // ganho de exposição só do chão (sol baixo): ver groundLift em lib/daylight.ts
uniform float groundNear;
uniform float groundFar;
uniform float nearFloor; // de perto, o escuro não cai abaixo disto: parede na sombra mostra grão, não breu
// aro de papel por fora de quem é "figura": 2 = de dia (gente, bicho e a besta, dois passos de célula);
// 1 = no escuro (só figura escura, um passo: dragão contra o céu do crepúsculo, lobo à noite); 0 = sem aro
uniform float halo;
uniform float day; // 0 noite .. 1 dia (a água troca de papel pra tinta)
uniform float time;
uniform float hatch; // 0 sem hachura .. 1 dia claro
uniform float hatchStep;
uniform float hatchDuty;
uniform float hatchFar;
uniform float hatchFlat;
uniform float hatchNear;
uniform float hatchDash;
uniform float skyLo; // o céu usa sempre a curva dura, e depois vira dois tons lisos
uniform float skyHi;
uniform float puppet; // 0 sem teatro de sombras .. 1 dia claro
uniform float heldOut; // 1 = a besta ficou fora do passe de cor (de dia): o miolo dela é o mundo, em dois tons
uniform float skyPaper; // < 0: céu pelo tom de cada ponto; 0..1: quanto do céu é papel liso (ver SKY_FLIP)
uniform vec3 sunDir; // rumo do sol de verdade (não o da luz, que é presa): ver SUN_SHADE
uniform float sunLow; // 0 sol alto .. 1 sol baixo; < 0 desliga a sombra do sol de verdade
uniform float duskGrain; // densidade do grão do fim de tarde no chão ao sol (0 = dia inteiro e noite)
uniform float puppetNight; // 1 = noite ao ar livre: figura hostil é tinta com contorno em papel (ver o bloco)
uniform float puppetNear; // até aqui a figura tem detalhe; depois de puppetFar é silhueta
uniform float puppetFar;
uniform float waterInk; // 1 = a água é tinta com brilhos de papel também de dia (papel liso de dia lia como areia)
uniform mat3 camRot; // rotação da câmera (espaço da câmera → mundo)
uniform vec3 camPos;
uniform vec2 tanFov; // tangente do meio ângulo de visão (x, y)
uniform sampler2D tTrail; // campo de distância da trilha (ver TRAIL_BAND); 1 x 1 vazio fora do mundo aberto
uniform vec4 trailRect; // canto do campo (x, z) e 1 / lado, em metros
uniform float trailReach; // distância (m) em que o campo vale 0

// leitura fora do alvo é indefinida no GLSL ES 3: toda leitura por texel do passe de geometria prende na borda
ivec2 cl(ivec2 p) {
  return clamp(p, ivec2(0), textureSize(tDepth, 0) - 1);
}
float invDepth(ivec2 p) {
  float z = texelFetch(tDepth, cl(p), 0).r;
  float ndc = z * 2.0 - 1.0;
  return (clip.y + clip.x - ndc * (clip.y - clip.x)) / (2.0 * clip.x * clip.y);
}
vec3 nrm(ivec2 p) {
  vec3 n = texelFetch(tNormal, cl(p), 0).rgb;
  return dot(n, n) < 0.01 ? vec3(0.0) : normalize(n * 2.0 - 1.0);
}
float bayer4(ivec2 p) {
  int i = (p.x & 3) + ((p.y & 3) << 2);
  int b[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(b[i]) + 0.5) / 16.0;
}
// marca no alfa do passe de geometria: ${FIGURE_ALPHA} gente e bicho, ${HELD_ALPHA} o que só tem silhueta (a besta)
float hash21(vec2 v) {
  return fract(sin(dot(v, vec2(127.1, 311.7))) * 43758.5453);
}
bool waterAt(ivec2 q) {
  float a = texelFetch(tNormal, q, 0).a;
  return a > ${cut(GEO_CUTS.waterLo)} && a < ${cut(GEO_CUTS.waterHi)};
}
// o vizinho (o) de um ponto de água (q) é margem? geometria comum ou céu, e não um poste ou bicho na frente da água
bool shoreAt(ivec2 o, ivec2 q) {
  float a = texelFetch(tNormal, cl(o), 0).a;
  return a > ${cut(GEO_CUTS.heldHi)} && invDepth(o) <= invDepth(q) * 1.25;
}
bool groundAt(ivec2 q) {
  float a = texelFetch(tNormal, cl(q), 0).a;
  return a > ${cut(GEO_CUTS.heldHi)} && a < ${cut(GEO_CUTS.groundHi)};
}
// o ponto do mundo visto no texel q (w = 1 / profundidade)
vec3 worldAt(ivec2 q, float w) {
  vec2 ndc = (vec2(q) + 0.5) / vec2(textureSize(tDepth, 0)) * 2.0 - 1.0;
  return camPos + camRot * (vec3(ndc * tanFov, -1.0) / max(w, 1e-6));
}
// distância (m) do ponto ao eixo da trilha mais perto (satura em trailReach)
float trailD(vec3 P) {
  return (1.0 - textureLod(tTrail, (P.xz - trailRect.xy) * trailRect.zw, 0.0).r) * trailReach;
}
// a linha mais perto deste ponto é estrada? (ver ROAD_BAND)
bool roadAt(vec3 P) {
  return textureLod(tTrail, (P.xz - trailRect.xy) * trailRect.zw, 0.0).g > 0.5;
}
// o chão naquele texel está ao sol? (a mesma curva de tom do main, sem o pontilhado)
bool sunlit(ivec2 t) {
  if (!groundAt(cl(t))) return false;
  float l = dot(texelFetch(tScene, cl(t), 0).rgb, vec3(0.299, 0.587, 0.114)) * groundLift;
  return smoothstep(lo, hi, pow(clamp(l * exposure, 0.0, 1.0), gamma)) > 0.5;
}
// distância do corte do ar ao longe naquele ponto do mundo (ver FAR_AIR): ruído de valor, lento
float farCut(vec2 xz) {
  vec2 g = xz / ${FAR_AIR.grain.toFixed(1)};
  vec2 i = floor(g);
  vec2 f = fract(g);
  f = f * f * (3.0 - 2.0 * f);
  float n = mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
  return ${FAR_AIR.from.toFixed(1)} * (${(1 - FAR_AIR.band / 2).toFixed(2)} + ${FAR_AIR.band.toFixed(2)} * n);
}
// chão escuro de dia além do corte: sai em papel (o teste barato da distância mínima vem antes do ruído)
bool farAirAt(ivec2 t, float d) {
  return groundFlat > 0.5 && d > ${(FAR_AIR.from * (1 - FAR_AIR.band / 2)).toFixed(1)} && d > farCut(worldAt(t, invDepth(t)).xz);
}
// tom de um ponto qualquer da cena pela curva do dia (sem pontilhado, hachura nem figura): papel ou tinta?
float toneOf(ivec2 t) {
  float l = dot(texelFetch(tScene, cl(t), 0).rgb, vec3(0.299, 0.587, 0.114));
  bool g = groundAt(cl(t));
  if (g) l *= groundLift;
  float w = invDepth(t);
  bool s = w * clip.y * 0.98 < 1.0;
  float tone = smoothstep(s ? skyLo : lo, s ? skyHi : hi, pow(clamp(l * exposure, 0.0, 1.0), gamma));
  // o ar ao longe já desenhou essa encosta em papel: é esse o fundo que a figura tem
  if (g && tone < 0.5 && farAirAt(cl(t), 1.0 / max(w, 1e-6))) return 1.0;
  return tone;
}
// (só a figura ganha aro: a besta na mão já é a maior massa da tela)
float mark(ivec2 q) {
  float a = texelFetch(tNormal, clamp(q, ivec2(0), textureSize(tNormal, 0) - 1), 0).a;
  return a > ${cut(GEO_CUTS.waterHi)} && a < ${cut(GEO_CUTS.figureHi)} ? 1.0 : 0.0;
}
// gente ou bicho (não o miúdo recortado): quem entra no teatro de sombras e na contratroca
bool figureAt(ivec2 q) {
  float a = texelFetch(tNormal, cl(q), 0).a;
  return a > ${cut(GEO_CUTS.cutHi)} && a < ${cut(GEO_CUTS.figureHi)};
}
`;

const PREP = /* glsl */ `${PREP_HEAD}
uniform sampler2D tFlip; // por célula: a figura dali sai em papel (ver COUNTER)
// a figura neste texel é silhueta trocada (papel sobre tinta)? O voto é da figura inteira; aqui só se lê
bool flippedAt(ivec2 q) {
  if (!figureAt(q)) return false;
  if (puppet * smoothstep(puppetNear, puppetFar, 1.0 / max(invDepth(q), 1e-6)) <= 0.5) return false;
  return texelFetch(tFlip, clamp(cl(q) / ivec2(${SUB_X * 2}, ${SUB_Y * 2}), ivec2(0), textureSize(tFlip, 0) - 1), 0).r > 0.5;
}
// há uma figura a até ~1 célula daqui, e na frente deste ponto? (o aro que a destaca do fundo)
// 0: nada; 1: aro de papel; 2: aro de TINTA (em volta da figura trocada, que é papel). (O aro em acento do golpe armado saiu na rodada 16: de perto era uma gaiola vermelha em
// volta do bicho; o aviso agora é um ponto de brasa no olho ou na arma, ver TELL em actorModels)
float haloAt(ivec2 q, float w) {
  bool dark = halo < 1.5;
  float found = 0.0;
  bool inked = false;
  // quanto a figura precisa estar na frente (ver HALO_FRONT)
  float front = mix(${HALO_FRONT.near.toFixed(3)}, ${HALO_FRONT.far.toFixed(3)}, smoothstep(${HALO_FRONT.from.toFixed(1)}, ${HALO_FRONT.to.toFixed(1)}, 1.0 / max(w, 1e-6)));
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.7853982;
    vec2 d = vec2(cos(a), sin(a));
    for (int k = 1; k <= 2; k++) {
      ivec2 o = q + ivec2(d * vec2(${SUB_X}.0, ${SUB_Y}.0) * float(k));
      if (mark(o) < 0.5 || invDepth(o) <= w * (1.0 + front)) continue;
      // figura trocada é papel: o aro dela é de TINTA, com um passo só. Sem ele o lobo em papel emendava na faixa de
      // chão ao sol atrás dele (a orla é um retalho de tinta e papel) e seguia sem contorno
      if (flippedAt(o)) {
        if (k == 1) inked = true;
        continue;
      }
      if (!dark) found = 1.0;
      // no escuro: um passo só, e só se a figura mesma é escura; osso claro já se destaca sozinho
      else if (k == 1 && dot(texelFetch(tScene, cl(o), 0).rgb, vec3(0.299, 0.587, 0.114)) * exposure < 0.3) found = 1.0;
    }
  }
  return inked && found < 0.5 ? 2.0 : found;
}
// contorno num texel do alvo grande: silhueta (profundidade) ou quina (normal)
bool edgeAt(ivec2 q) {
  float wc = invDepth(q);
  float far = 1.0 / max(wc, 1e-6);
  if (far > clip.y * 0.98) return false; // céu não tem contorno próprio
  float wl = invDepth(q + ivec2(-1, 0));
  float wr = invDepth(q + ivec2(1, 0));
  float wu = invDepth(q + ivec2(0, 1));
  float wd = invDepth(q + ivec2(0, -1));
  // silhueta: os vizinhos estão mais longe do que um plano explicaria (só o lado de perto desenha)
  float sil = (4.0 * wc - wl - wr - wu - wd) / max(wc, 1e-6);
  // ao longe só o que recorta contra o céu ou contra um plano muito mais distante: a linha das serras
  // (a crista de uma massa de CHÃO além do corte do ar ao longe pede menos: ver FAR_AIR.crest)
  if (far > lineFar) return sil > (far > ${(FAR_AIR.from * (1 - FAR_AIR.band / 2)).toFixed(1)} && groundAt(q) ? ${FAR_AIR.crest.toFixed(2)} : 1.1);
  if (sil > 0.25) return true;
  // quina só de perto: ao longe, cada faceta de árvore viraria risco
  if (1.0 / max(wc, 1e-6) > creaseFar) return false;
  vec3 nc = nrm(q);
  if (dot(nc, nc) < 0.5) return false;
  vec3 nr = nrm(q + ivec2(1, 0));
  vec3 nu = nrm(q + ivec2(0, 1));
  float cr = dot(nr, nr) > 0.5 ? 1.0 - dot(nc, nr) : 0.0;
  float cu = dot(nu, nu) > 0.5 ? 1.0 - dot(nc, nu) : 0.0;
  return max(cr, cu) > crease;
}

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 q = p * 2;
  // supersample: média de 2x2 texels do alvo grande (a cena tem detalhe menor que a amostra)
  vec3 c = 0.25 * (texelFetch(tScene, q, 0).rgb + texelFetch(tScene, q + ivec2(1, 0), 0).rgb +
                   texelFetch(tScene, q + ivec2(0, 1), 0).rgb + texelFetch(tScene, q + ivec2(1, 1), 0).rgb);
  float mx = max(c.r, max(c.g, c.b));
  float mn = min(c.r, min(c.g, c.b));
  // acento: o que brilha saturado (fogo, brasa, magia)
  float accent = step(0.6, mx - mn) * step(0.6, mx);
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  bool gnd = groundAt(q);
  float held = step(${cut(GEO_CUTS.figureHi)}, texelFetch(tNormal, q, 0).a) * step(texelFetch(tNormal, q, 0).a, ${cut(GEO_CUTS.heldHi)});
  // sol baixo: o chão ao sol segue papel (o olho se acostuma); árvore, casa e gente ficam como estão.
  // Vale também pro que se vê POR DENTRO da besta fora do passe de cor: ali a classe é "besta", não chão, e sem
  // isto o miolo dela ficava com o chão sem compensar: uma massa preta sobre o chão de papel, às 7h30 e às 16h30
  // (por dentro da besta, só onde o passe de cor gravou a marca do relevo: ver GROUND_COLOR_ALPHA)
  if (gnd || (held > 0.5 && heldOut > 0.5 && texelFetch(tScene, q, 0).a < ${cut((GROUND_COLOR_ALPHA + 1) / 2)})) lum *= groundLift;
  // curva em S: luz vira luz, sombra vira sombra, o meio fica pro pontilhado
  float dist = 1.0 / max(invDepth(q), 1e-6);
  bool sky = dist > clip.y * 0.98;
  float v = smoothstep(sky ? skyLo : lo, sky ? skyHi : hi, pow(clamp(lum * exposure, 0.0, 1.0), gamma));
  // o céu é chapado: papel ou tinta, com a fronteira onde o degradê cruza o meio (nada de grade de marcas no ar)
  if (sky) v = step(0.5, v);
  // céu de um tom só (ver SKY_FLIP): papel inteiro até virar tinta, sem fronteira no meio do ar
  if (sky && skyPaper > bayer4(ivec2(p.x / ${SUB_X}, p.y / ${SUB_Y})) - 0.03) v = 1.0;
  if (!sky && v > 1.0 - paperSnap) v = 1.0;
  // preto é preto e branco é branco: o pontilhado só vive no meio, e some com a distância
  float mid = step(black, v) * step(v, 1.0 - black);
  float calm = 1.0 - smoothstep(calmNear, calmFar, dist);
  // no chão em dois tons o pontilhado ordenado não entra: senão o meio-tom vira tabuleiro de 0 e 1 por amostra, e
  // cada 0 ganha ponto de sombra e hachura (as manchinhas de tinta soltas na campina)
  v = clamp(v + (bayer4(p) - 0.5) * dither * mid * calm * (1.0 - groundTwo * float(gnd)), 0.0, 1.0);
  // ao longe o meio-tom acaba: a curva aperta até virar dois tons lisos (a serra na névoa do crepúsculo era uma
  // parede de marcas que se lia como "céu em grade")
  float wide = mix(0.5, 0.03, smoothstep(calmNear, calmFar, dist));
  if (!sky) v = clamp((v - 0.5) / (2.0 * wide) + 0.5, 0.0, 1.0);
  if (v < black) v = 0.0;
  if (v > 1.0 - black) v = 1.0;
  // o que brilha é bloco cheio de acento: com a curva dura do dia a brasa escura caía na tinta, a rampa escolhia
  // "nenhuma marca" e o acento sumia (o olho do lobo de dia existia e não se via)
  if (accent > 0.5) v = 1.0;
  // ar ao longe (ver FAR_AIR): a encosta em sombra do outro lado do vale sai em papel; as curvas, em tinta, mais abaixo
  // (v < 0,5 e não "v <= 0": a meia distância o meio-tom ainda não fechou em dois tons, e é o tom por área que o leva à tinta)
  bool farAir = gnd && v < 0.5 && accent < 0.5 && farAirAt(q, dist);
  if (farAir) v = 1.0;
  // teatro de sombras: de dia, gente e bicho a mais de uns passos são silhueta de tinta lisa, sem risco por
  // dentro (o aro de papel os solta do fundo; olho e golpe armado seguem em acento). Com as quinas das 13 peças
  // do lobo desenhadas, ele era um borrão de colchetes: três rodadas de "atirando em manchas"
  float shade = 0.0;
  if (puppet > 0.01 && accent < 0.5 && texelFetch(tNormal, q, 0).a > ${cut(GEO_CUTS.cutHi)} && mark(q) > 0.5) {
    shade = puppet * smoothstep(puppetNear, puppetFar, dist);
    v = min(v, 1.0 - shade);
  }
  // contratroca (ver COUNTER): a silhueta ao longe cujo FUNDO é tinta sai em papel, a figura inteira de uma vez
  if (shade > 0.5 && flippedAt(q)) v = 1.0;
  // de noite, ao ar livre: bicho e gente hostil são tinta com o contorno em papel, a qualquer distância (o luar
  // fazia do lobo de perto uma máscara de papel cheia de meio-tom); quem não é hostil guarda o rosto de perto.
  // O risco de dentro fica: é ele que desenha o bicho no escuro
  if (puppetNight > 0.5 && accent < 0.5 && mark(q) > 0.5) {
    float cls = texelFetch(tNormal, q, 0).a;
    if (cls > ${cut(GEO_CUTS.hostileLo)}) v = 0.0;
    else if (cls > ${cut(GEO_CUTS.cutHi)}) v = min(v, 1.0 - smoothstep(puppetNear, puppetFar, dist));
  }
  // a besta não entra no passe de cor: o miolo é o mundo atrás dela, em dois tons lisos, e o contorno sai da
  // profundidade. (Tinta fixa era a maior massa preta da tela; papel fixo, a maior mancha clara na sombra; lendo o
  // fundo em 8 pontos, piscava.)
  if (held > 0.5 && heldOut > 0.5) v = step(0.5, v);
  // de noite e na cripta a besta entra no passe de cor, e a luz da lanterna a retalhava em meio-tom: uma dúzia de
  // manchinhas de papel soltas no canto da tela ("parece uma vila ao longe"). É a coisa mais perto da lanterna: sai em
  // papel liso, e quem a desenha é o contorno (a brasa do virote segue em acento)
  if (held > 0.5 && heldOut < 0.5 && accent < 0.5) v = 1.0;
  // de perto e de dia, o escuro guarda um grão (a besta, silhueta chapada, fica de fora)
  v = max(v, nearFloor * (1.0 - smoothstep(calmNear * 0.5, calmNear * 1.4, dist)) * (1.0 - held));

  // chão em dois tons: ao sol é papel liso, na sombra é tinta (com pontos de perto e hachura de longe).
  // O meio-tom no chão era o campo de ":" e "+" que não deixava a estrada e a campina serem papel. Ao ar livre vale
  // a qualquer hora (ver groundTwo): no crepúsculo e de noite o meio-tom do chão era uma cortina de pontos em fila,
  // meia tela sem forma; em dois tons a luz da lanterna é uma poça de papel com beira, e o resto é tinta
  // (o corte desce de noite, ver NIGHT_POOL: o chão que a lanterna alcança é uma poça de papel em volta do besteiro)
  if (groundTwo > 0.01 && gnd) v = mix(v, step(groundCut, v), groundTwo);

  float line = 0.0;
  // trilha pisada (ver TRAIL_BAND). A distância ao eixo e quanto ela varia de uma amostra pra outra saem aqui,
  // fora de qualquer if (derivada não vale em fluxo não uniforme): a beira é onde a distância cruza a meia largura,
  // sem ler vizinho nenhum (eram 12 leituras por amostra de chão perto de trilha)
  float trailDist = trailD(worldAt(q, invDepth(q)));
  float trailStep = length(vec2(dFdx(trailDist), dFdy(trailDist)));
  bool trail = false;
  // na sombra: a faixa da trilha mais uma margem (~2 células de cada lado) fica tinta lisa, sem hachura nem vinco
  // de terreno. As duas beiras em papel têm de ser as linhas mais claras e contínuas dali: no meio das curvas de
  // nível a trilha era mais um risco entre dezenas
  bool trailClear = false;
  bool trailEdge = false;
  vec3 trailP = worldAt(q, invDepth(q));
  // a estrada vai mais longe que a trilha pisada e aceita passo maior do campo (ver ROAD_BAND)
  bool road = gnd && trailDist < trailReach * 0.98 && roadAt(trailP);
  float bandFar = road ? ${ROAD_BAND.far.toFixed(1)} : ${TRAIL_BAND.far.toFixed(1)};
  float bandEnd = road ? ${ROAD_BAND.end.toFixed(1)} : ${TRAIL_BAND.end.toFixed(1)};
  // de noite só a que a lanterna alcança
  if (gnd && dist < mix(${TRAIL_BAND.night.toFixed(1)}, bandEnd, openLight)) {
    vec3 P = trailP;
    // ao longe a trilha rareia aos pedaços (presos ao mundo) em vez de acabar num anel em volta do besteiro
    bool live = hash21(floor(P.xz / 1.7) + 3.0) >= smoothstep(bandFar, bandEnd, dist);
    if (trailDist < trailReach * 0.98 && live) {
      bool lit = v > 0.5;
      bool in0 = trailDist < ${TRAIL_BAND.half.toFixed(2)};
      // miolo: ao sol o chão já é papel e a trilha é o papel entre duas beiras. Na sombra o miolo NÃO vira papel:
      // de perto a faixa enchia meia tela, uma lâmina branca num campo de tinta. Fica tinta lisa (sem hachura), e
      // as duas beiras saem em traço de papel: o negativo da versão ao sol
      if (in0 && lit) trail = true;
      if (!lit && trailDist < ${TRAIL_BAND.half.toFixed(2)} + max(${TRAIL_BAND.clearMin.toFixed(2)}, dist * ${TRAIL_BAND.clearK.toFixed(3)})) trailClear = true;
      // beira: faixa de duas amostras centrada no cruzamento (com uma só, o casamento de glifo perdia o traço).
      // Passo grande demais é borda de objeto na frente do chão, ou chão rasante ao longe: ali não há beira
      bool cross = abs(trailDist - ${TRAIL_BAND.half.toFixed(2)}) < trailStep && trailStep < (road ? ${ROAD_BAND.step.toFixed(2)} : ${(TRAIL_BAND.half * 0.75).toFixed(2)});
      if (cross && (!lit || hash21(floor(P.xz / ${TRAIL_BAND.dash.toFixed(2)})) < ${TRAIL_BAND.duty.toFixed(2)})) {
        trail = true;
        trailEdge = true;
        line = 1.0;
      }
    }
  }
  // hachura: a serra em tinta ganha curvas de nível em papel (ver HATCH)
  bool hatched = false;
  // "pra cima" do mundo: a normal sai do passe de geometria no espaço da câmera
  vec3 nWorld = gnd ? camRot * nrm(q) : vec3(0.0, 1.0, 0.0);
  float up = nWorld.y;
  // paredão (ver STEEP): curva de nível desde perto, e sem pontos de sombra
  float steep = 1.0 - smoothstep(${STEEP.lo.toFixed(2)}, ${STEEP.hi.toFixed(2)}, up);
  float hNear = mix(hatchNear, ${STEEP.near.toFixed(1)}, steep);
  // encosta em papel virada contra o sol de verdade (ver SUN_SHADE): as mesmas curvas, em tinta
  float facing = gnd && sunLow > 0.01 && v > 0.5 ? dot(nWorld, sunDir) : 1.0;
  bool sunShade = (facing < ${SUN_SHADE.from.toFixed(2)} && dist > ${SUN_SHADE.near.toFixed(1)}) || farAir;
  if (hatch > 0.01 && (v <= 0.0 || sunShade) && dist > hNear * 0.6 && dist < hatchFar && gnd && !trailClear) {
    hatched = true;
    if (up < (farAir ? ${FAR_AIR.flat.toFixed(2)} : hatchFlat)) {
      float w0 = invDepth(q);
      vec3 P = worldAt(q, w0);
      ivec2 qu = q + ivec2(0, 2);
      ivec2 qr = q + ivec2(2, 0);
      float wu = invDepth(qu);
      float wr = invDepth(qr);
      bool upOk = groundAt(qu) && abs(wu - w0) < w0 * 0.12;
      float yu = upOk ? worldAt(qu, wu).y : P.y;
      float t = log2(max(dist * hatchStep, 0.125));
      float h = exp2(floor(t));
      // sombra do sol de verdade: o passo sai da tela, não da distância. É o menor passo (potência de 2) que deixa
      // pelo menos rows amostras-de-cima entre duas curvas: nunca cabem duas curvas entre q e a amostra de cima (com
      // o passo preso à distância, encosta íngreme ao longe dava moiré), e o tom é o mesmo em encosta suave e em
      // paredão: uma linha a cada 2 a 4 linhas de célula
      if (farAir) {
        // ar ao longe: passo do mundo (ver FAR_AIR), a densidade na tela é a inclinação da encosta
        t = log2(max(dist * ${FAR_AIR.step.toFixed(3)}, 0.125));
        h = exp2(floor(t));
      } else if (sunShade) {
        t = log2(max(abs(yu - P.y) * ${SUN_SHADE.rows.toFixed(1)}, 0.03125));
        h = exp2(floor(t) + 1.0);
      }
      float b0 = floor(P.y / h);
      // cruza uma curva entre esta amostra e a de cima ou a do lado (do mesmo pano de chão): traço de uma amostra
      float k = -1e9;
      if (upOk) {
        float bu = floor(yu / h);
        if (bu != b0) k = max(b0, bu);
      }
      // (a sombra do sol só lê a de cima: sem ela não há passo de tela pra medir)
      if (k < -1e8 && !sunShade && groundAt(qr) && abs(wr - w0) < w0 * 0.12) {
        float br = floor(worldAt(qr, wr).y / h);
        if (br != b0) k = max(b0, br);
      }
      // ar ao longe: a curva sai em MEIOS DEGRAUS de célula. Só duas alturas de traço por célula: a fila de baixo
      // ("_", que emenda no vizinho) e a do meio ("-"). O terço de cima cai no "_" da célula de cima. Com o traço na
      // altura exata, a curva era uma fila de "'", "," e "." soltos: lia como chuvisco, não como encosta; e só com
      // "_" (degrau inteiro) ela perdia a inclinação e a serra virava papel pautado
      if (farAir) {
        k = -1e9;
        int sub = p.y - (p.y / ${SUB_Y}) * ${SUB_Y};
        // fila 0: curva entre 2 filas abaixo e 2 acima; fila 3: entre a fila 2 e a 4 (1 fila = 2 texels)
        int reach = sub == 0 ? 4 : sub == 3 ? 2 : 0;
        if (reach > 0) {
          ivec2 qa = q - ivec2(0, reach);
          ivec2 qb = q + ivec2(0, reach);
          float wa = invDepth(qa);
          float wb = invDepth(qb);
          if (groundAt(qa) && groundAt(qb) && abs(wa - w0) < w0 * 0.2 && abs(wb - w0) < w0 * 0.2) {
            float ba = floor(worldAt(qa, wa).y / h);
            float bb = floor(worldAt(qb, wb).y / h);
            if (ba != bb) k = max(ba, bb);
          }
        }
      }
      if (k > -1e8) {
        float keep = hatchDuty * hatch;
        keep *= smoothstep(hNear * 0.6, hNear * 1.4, dist) * (1.0 - smoothstep(hatchFar * 0.6, hatchFar, dist));
        keep *= mix(0.6, 1.0, smoothstep(hatchFlat, 0.6, up));
        if (sunShade) {
          // ar ao longe: curva inteira (nem a falha da hachura nem o rareio com a distância: é a única tinta dali)
          if (farAir) keep = 2.0;
          else keep *= ${SUN_SHADE.duty.toFixed(2)} * min(1.0, sunLow * ${SUN_SHADE.ramp.toFixed(1)}) * smoothstep(${SUN_SHADE.from.toFixed(2)}, ${SUN_SHADE.full.toFixed(2)}, facing);
          // encosta em papel vista de cima não leva curva, nem a do ar ao longe nem a do sol da tarde (ver FAR_AIR.down)
          keep *= 1.0 - smoothstep(${FAR_AIR.down[0].toFixed(2)}, ${FAR_AIR.down[1].toFixed(2)}, (camPos.y - P.y) / max(dist, 1.0));
          // rareia até a crista: perto do céu (acima, na tela) a encosta fica limpa e a crista segue sendo o contorno
          ivec2 top = textureSize(tDepth, 0) - 1;
          bool skyClose = invDepth(min(q + ivec2(0, ${SUN_SHADE.crest[0]}), top)) * clip.y * 0.98 < 1.0;
          bool skyNear = invDepth(min(q + ivec2(0, ${SUN_SHADE.crest[1]}), top)) * clip.y * 0.98 < 1.0;
          keep *= skyClose ? 0.0 : skyNear && !farAir ? 0.5 : 1.0;
        }
        // curva ímpar não existe na oitava seguinte: vai rareando ao longo desta, em vez de acabar num anel
        // (no ar ao longe ela acaba de uma vez no meio da oitava: curva pela metade é tracinho solto)
        if (mod(k, 2.0) > 0.5) keep *= farAir ? step(fract(t), 0.5) : 1.0 - smoothstep(0.25, 0.85, fract(t));
        // as falhas são da curva (altura em metros e posição no mundo), não da oitava nem da câmera
        float along = floor((P.x + P.z * 0.6) / hatchDash);
        if (hash21(vec2(along, k * h)) < keep) line = 1.0;
      }
    }
  }
  // sombra no chão de perto: pontos de papel presos ao mundo, e não breu. A grade tem ~1,5 célula de tela a 72°
  // (fixo: com o campo de visão da mira na conta, o padrão fervia ao mirar) e dobra com a distância; as duas
  // oitavas vizinhas se revezam por fract(log2 d), então não há anel de costura em volta do besteiro
  bool floored = false;
  // o miolo da trilha na sombra leva o mesmo pontilhado, cheio e sem depender da beira da sombra: uma faixa de chão
  // pisado mais clara que a tinta em volta (duas beiras finas num quadro todo preto não liam como caminho, e o
  // miolo em papel liso era uma lâmina branca)
  bool trailCore = trailClear && trailDist < ${TRAIL_BAND.half.toFixed(2)};
  // (o tom do chão aqui antes do miolo: de noite o luar deixa o chão em meio-tom, não em tinta)
  float coreTone = v;
  if (trailCore) v = 0.0;
  if (groundFloor > 0.001 && v < groundFloor && gnd && (dist < groundFar || trailCore)) {
    float lg = log2(max(dist, 0.5));
    float g = exp2(floor(lg)) * ${(0.7265 * 3 / 45).toFixed(5)};
    float oct = smoothstep(0.15, 0.85, fract(lg));
    vec3 P = worldAt(q, invDepth(q));
    vec3 c1 = floor(P / g);
    vec3 c2 = floor(P / (2.0 * g));
    // os pontos RAREIAM com a distância (o limiar cai) em vez de só perder tom: em 1 bit ponto fraco ainda é ponto,
    // e a encosta em sombra a 40 m era um céu estrelado ao meio-dia
    float fill = groundFill * (1.0 - smoothstep(groundNear, groundFar, dist)) * (1.0 - steep * step(0.01, hatch));
    // só na beira da sombra (ver SHADE_EDGE): sombra funda é tinta lisa
    int sun = 0;
    for (int k = 0; k < 8; k++) {
      ivec2 o = k < 2 ? ivec2(k == 0 ? ${Math.round(SHADE_EDGE.x * SUB_X * 2)} : -${Math.round(SHADE_EDGE.x * SUB_X * 2)}, 0) : k < 4 ? ivec2(0, k == 2 ? ${Math.round(SHADE_EDGE.y * SUB_Y * 2)} : -${Math.round(SHADE_EDGE.y * SUB_Y * 2)}) : ivec2((k & 1) == 0 ? ${Math.round(SHADE_EDGE.x * SUB_X * 1.4)} : -${Math.round(SHADE_EDGE.x * SUB_X * 1.4)}, k < 6 ? ${Math.round(SHADE_EDGE.y * SUB_Y * 1.4)} : -${Math.round(SHADE_EDGE.y * SUB_Y * 1.4)});
      if (sunlit(q + o)) sun++;
      // dois toques ao sol já saturam: não lê o resto do anel
      if (sun >= 2) break;
    }
    fill *= min(1.0, float(sun) * 0.5);
    // o miolo da trilha é o NEGATIVO do chão em volta: onde a sombra é tinta lisa ele leva pontos; onde o chão já
    // está pontilhado (beira de sombra) ou em meio-tom (luar) ele fica tinta lisa entre as duas beiras. Com os mesmos pontos dos
    // dois lados a trilha de noite sumia no pontilhado
    if (trailCore) fill = ${TRAIL_BAND.dots.toFixed(2)} * (1.0 - clamp(fill / max(groundFill, 1e-4), 0.0, 1.0)) * (1.0 - smoothstep(0.05, 0.25, coreTone));
    bool on = hash21(c1.xz + c1.y * 17.0 + g) < fill * (1.0 - oct) || hash21(c2.xz + c2.y * 17.0 + 2.0 * g) < fill * oct;
    float f = on ? groundFloor : 0.0;
    if (f > v) {
      v = f;
      floored = f > 0.01;
    }
  }
  // grão do fim de tarde (ver DUSK_GRAIN): o chão AO SOL ganha pontos de tinta presos ao mundo, que adensam com o
  // sol descendo. A trilha pisada e a estrada ficam limpas. (As derivadas ficam fora do if: fluxo não uniforme.)
  vec3 grainP = trailP;
  vec2 grainDx = dFdx(grainP.xz);
  vec2 grainDy = dFdy(grainP.xz);
  if (duskGrain > 0.001 && gnd && v > 0.5 && accent < 0.5 && dist < ${DUSK_GRAIN.far.toFixed(1)} && trailDist > ${(TRAIL_BAND.half * 1.5).toFixed(2)}) {
    float lg = log2(max(dist, 0.5));
    float g = exp2(floor(lg)) * ${(0.7265 * 3 / 45).toFixed(5)};
    float oct = smoothstep(0.15, 0.85, fract(lg));
    float fill = duskGrain * (1.0 - smoothstep(${DUSK_GRAIN.near.toFixed(1)}, ${DUSK_GRAIN.far.toFixed(1)}, dist));
    // o ponto tem tamanho de TELA (dot amostras de lado) em volta do centro de uma casa da grade do mundo: a casa
    // inteira, vista rasante, era uma barra de 3 células por meia (lia como pedra espalhada), e um miolo fixo em
    // metros tinha uma amostra de altura e sumia. O lugar é do mundo; só o tamanho é da tela
    float lx = max(dot(grainDx, grainDx), 1e-8);
    float ly = max(dot(grainDy, grainDy), 1e-8);
    for (int o = 0; o < 2; o++) {
      float gg = o == 0 ? g : 2.0 * g;
      vec2 c = floor(grainP.xz / gg);
      vec2 off = grainP.xz - (c + 0.5) * gg;
      // quantas amostras de tela este ponto está do centro da casa, na horizontal e na vertical
      bool inDot = abs(dot(off, grainDx)) / lx < ${DUSK_GRAIN.dot[0].toFixed(1)} && abs(dot(off, grainDy)) / ly < ${DUSK_GRAIN.dot[1].toFixed(1)};
      if (inDot && hash21(c + gg + 7.0) < fill * (o == 0 ? 1.0 - oct : oct)) {
        v = 0.0;
        // guarda o tom da amostra (como o ponto de sombra): senão o tom por área e o passe de maioria apagam o ponto
        floored = true;
      }
    }
  }
  if (edges > 0.5 && (edgeAt(q) || edgeAt(q + ivec2(1, 0)) || edgeAt(q + ivec2(0, 1)) || edgeAt(q + ivec2(1, 1)))) {
    // vinco de chão em volta da trilha na sombra não se desenha (ver trailClear); recorte de pedra ou tronco, sim
    bool crease = trailClear && !trailEdge && groundAt(q + ivec2(1, 0)) && groundAt(q + ivec2(0, 1)) && groundAt(q + ivec2(1, 1));
    if (!crease) line = 1.0;
  }
  // teatro de sombras: some o risco de dentro da figura; o do recorte fica (é ele que dá forma à silhueta)
  if (shade > 0.5 && mark(q + ivec2(3, 0)) > 0.5 && mark(q - ivec2(3, 0)) > 0.5 && mark(q + ivec2(0, 3)) > 0.5 && mark(q - ivec2(0, 3)) > 0.5) line = 0.0;
  // água: tom liso (papel de dia, tinta de noite) e traços horizontais que correm e rareiam com a distância
  bool water = waterAt(q);
  if (water) {
    v = day > 0.45 && waterInk < 0.5 ? 1.0 : 0.0;
    accent = 0.0;
    ivec2 cw = ivec2(p.x / ${SUB_X}, p.y / ${SUB_Y});
    int sub = p.y - cw.y * ${SUB_Y};
    // ondas em fiadas de 2 a 3 células que correm de lado, cada linha pro seu lado
    float dir = (cw.y & 1) == 0 ? 1.0 : -1.0;
    float x = float(cw.x) + floor(time * 1.3 + float(cw.y) * 0.37) * dir + hash21(vec2(float(cw.y), 7.0)) * 9.0;
    float run = floor(x / 4.0);
    float h = hash21(vec2(run, float(cw.y)));
    float density = mix(0.34, 0.05, smoothstep(6.0, 120.0, dist));
    bool gap = x - run * 4.0 > 2.5 - h * 4.0;
    line = (h < density && !gap && (sub == 2 || sub == 3)) ? 1.0 : 0.0;
    // margem: onde a água encosta em terra ou em céu, um traço (sem ele o lago de dia é areia e não tem horizonte)
    if (shoreAt(q + ivec2(0, 2), q) || shoreAt(q + ivec2(0, -2), q) || shoreAt(q + ivec2(2, 0), q) || shoreAt(q + ivec2(-2, 0), q)) line = 1.0;
  }
  bool ringed = false;
  // (o que já é acento fica: o olho do lobo de longe é maior que a cabeça, cai no aro, e o aro o apagava)
  if (halo > 0.5 && held < 0.5 && mark(q) < 0.5 && accent < 0.5) {
    float ring = haloAt(q, invDepth(q));
    if (ring > 0.5) {
      ringed = true;
      v = ring > 1.5 ? 0.0 : 1.0;
      line = 0.0;
      accent = 0.0;
    }
  }
  // alfa: zona de distância + marca (ver PREP_A). Chão hachurado nunca conta como "de perto": curva de nível é
  // traço simples, colchete ali vira texto solto
  float keepTone = shade > 0.5 ? ${cut(PREP_A.figure)} : (mark(q) > 0.5 || held > 0.5 || accent > 0.5 || floored || ringed || trail) ? ${cut(PREP_A.keep)} : 0.0;
  // (a beira da trilha também: em colchete ela lia como texto solto, não como caminho)
  // (figura de noite também: tinta com contorno em papel; em colchete e chave o lobo era uma sopa de sinais)
  bool nightFigure = puppetNight > 0.5 && figureAt(q);
  float zone = dist < simpleFar && !hatched && !trailEdge && !trailClear && !nightFigure ? ${cut(PREP_A.near)} : dist < (calmNear + calmFar) * 0.45 * (${(1 - FAR_AREA.blend).toFixed(2)} + ${(2 * FAR_AREA.blend).toFixed(2)} * bayer4(p)) ? ${cut(PREP_A.mid)} : ${cut(PREP_A.far)};
  gl_FragColor = vec4(v, accent, line, water ? 0.0 : zone + keepTone);
}`;

/** Caixa de figura vazia (mínimo acima do máximo), no alvo de 8 bits. */
const FIG_EMPTY = "vec4(1.0, 0.0, 1.0, 0.0)";
// caixa da figura por célula (ver COUNTER): R, G = coluna mínima e máxima; B, A = linha mínima e máxima
const FIG_INIT = /* glsl */ `
uniform sampler2D tNormal;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  ivec2 last = textureSize(tNormal, 0) - 1;
  bool fig = false;
  // as mesmas amostras que o PREP lê (uma a cada 2 texels do alvo grande)
  for (int r = 0; r < ${SUB_Y}; r++) {
    for (int k = 0; k < ${SUB_X}; k++) {
      float a = texelFetch(tNormal, min((c * ivec2(${SUB_X}, ${SUB_Y}) + ivec2(k, r)) * 2, last), 0).a;
      if (a > ${cut(GEO_CUTS.cutHi)} && a < ${cut(GEO_CUTS.figureHi)}) fig = true;
    }
  }
  gl_FragColor = fig ? vec4(float(c.x), float(c.x), float(c.y), float(c.y)) / 255.0 : ${FIG_EMPTY};
}`;
// espalha a caixa pela figura conexa: os 8 vizinhos e a corrida de células de figura ao longo de um eixo
const FIG_GROW = /* glsl */ `
uniform sampler2D tFig;
uniform vec2 dir;
ivec4 box(ivec2 c) {
  return ivec4(texelFetch(tFig, c, 0) * 255.0 + 0.5);
}
ivec4 join(ivec4 a, ivec4 b) {
  return ivec4(min(a.r, b.r), max(a.g, b.g), min(a.b, b.b), max(a.a, b.a));
}
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  ivec2 size = textureSize(tFig, 0);
  ivec4 b = box(c);
  if (b.r > b.g) {
    gl_FragColor = ${FIG_EMPTY};
    return;
  }
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      ivec2 o = c + ivec2(x, y);
      if (o.x < 0 || o.y < 0 || o.x >= size.x || o.y >= size.y) continue;
      ivec4 n = box(o);
      if (n.r <= n.g) b = join(b, n);
    }
  }
  ivec2 d = ivec2(dir);
  for (int s = -1; s <= 1; s += 2) {
    for (int k = 1; k <= ${COUNTER.reach}; k++) {
      ivec2 o = c + d * s * k;
      if (o.x < 0 || o.y < 0 || o.x >= size.x || o.y >= size.y) break;
      ivec4 n = box(o);
      if (n.r > n.g) break;
      b = join(b, n);
    }
  }
  gl_FragColor = vec4(b) / 255.0;
}`;
// um voto por caixa: tudo aqui é função só da caixa, então toda célula da figura chega ao mesmo resultado
const FIG_VOTE = /* glsl */ `${PREP_HEAD}
uniform sampler2D tFig;
uniform sampler2D tPrev; // o voto do quadro passado
ivec2 texelOf(ivec2 cell, ivec2 sub) {
  return (cell * ivec2(${SUB_X}, ${SUB_Y}) + sub) * 2;
}
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  ivec2 size = textureSize(tFig, 0);
  ivec4 b = ivec4(texelFetch(tFig, c, 0) * 255.0 + 0.5);
  gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
  if (b.r > b.g) return;
  ivec2 lo = b.rb;
  ivec2 span = b.ga - b.rb + 1;
  if (span.x > ${COUNTER.maxW} || span.y > ${COUNTER.maxH}) return;
  // grade fixa dentro da caixa: o ponto mais perto da figura, e se ela estava trocada no quadro passado
  float wNear = 0.0;
  bool was = false;
  for (int j = 0; j < ${COUNTER.lattice}; j++) {
    for (int i = 0; i < ${COUNTER.lattice}; i++) {
      ivec2 cell = lo + ivec2((vec2(float(i), float(j)) + 0.5) * vec2(span) / ${COUNTER.lattice}.0);
      if (texelFetch(tPrev, cell, 0).r > 0.5) was = true;
      for (int k = 0; k < 6; k++) {
        ivec2 t = texelOf(cell, ivec2(1 + (k & 1) * 2, k / 2 * 2 + 1));
        if (figureAt(t)) wNear = max(wNear, invDepth(t));
      }
    }
  }
  if (wNear > 0.0 && 1.0 / wNear <= ${COUNTER.from.toFixed(1)} - (was ? 2.0 : 0.0)) return;
  // o anel de células em volta da caixa
  int W = span.x + 2;
  int H = span.y + 2;
  int per = 2 * W + 2 * H - 4;
  int n = min(per, ${COUNTER.ring});
  float seen = 0.0;
  float dark = 0.0;
  for (int i = 0; i < n; i++) {
    int t = (i * per) / n;
    ivec2 cell;
    float weight = 1.0;
    if (t < W) {
      cell = lo + ivec2(t - 1, -1);
      weight = ${COUNTER.feet.toFixed(2)};
    } else if (t < W + H - 1) cell = ivec2(lo.x + span.x, lo.y + t - W);
    else if (t < 2 * W + H - 2) cell = ivec2(lo.x + span.x - 1 - (t - (W + H - 1)), lo.y + span.y);
    else cell = ivec2(lo.x - 1, lo.y + span.y - 1 - (t - (2 * W + H - 2)));
    if (cell.x < 0 || cell.y < 0 || cell.x >= size.x || cell.y >= size.y) continue;
    for (int k = 0; k < 2; k++) {
      ivec2 q = texelOf(cell, k == 0 ? ivec2(1, 1) : ivec2(2, 4));
      if (figureAt(q)) continue;
      seen += weight;
      if (toneOf(q) < 0.5) dark += weight;
    }
  }
  if (seen >= ${COUNTER.min.toFixed(1)} && dark >= seen * (was ? ${COUNTER.keep.toFixed(2)} : ${COUNTER.dark.toFixed(2)})) gl_FragColor = vec4(1.0);
}`;

const MATCH = /* glsl */ `
uniform sampler2D tPrep;
uniform sampler2D tMasks;
uniform int nGlyphs;
uniform int nSimple;
uniform int ramp[${RAMP_N}];
uniform float flatness; // fração da célula em contorno acima da qual é borrão (vai pela rampa)
uniform float cellDither; // pontilhado ordenado entre glifos vizinhos da rampa, por célula
uniform float polDither; // faixa de tom em que a polaridade alterna entre células vizinhas (o cinza de 50%)
uniform float rampGamma; // curva da densidade de marca (1 = linear)
uniform float area; // 0 sem tom por área .. 1 de dia
uniform float areaSnap; // fração da vizinhança num tom liso a partir da qual a célula sem traço vai junto
uniform float farEdge; // 1 = borda de massa ao longe vira traço (ver FAR_AREA)
uniform float edgePull; // 1 = traço encostado na borda lateral da célula é puxado pra dentro (ver EDGE_PULL)

void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy);
  vec4 p[${SUB_Y}];
  vec4 l[${SUB_Y}];
  float acc = 0.0;
  float glow = 0.0;
  float mean = 0.0;
  float lines = 0.0;
  float near = 0.0;
  float midN = 0.0;
  float prot = 0.0;
  float fig = 0.0;
  for (int r = 0; r < ${SUB_Y}; r++) {
    // linha r do glifo (de cima) = linha ${SUB_Y - 1} - r do alvo (que cresce pra cima)
    int y = cell.y * ${SUB_Y} + ${SUB_Y - 1} - r;
    vec4 row;
    vec4 lrow;
    for (int k = 0; k < ${SUB_X}; k++) {
      vec4 t = texelFetch(tPrep, ivec2(cell.x * ${SUB_X} + k, y), 0);
      row[k] = t.r;
      lrow[k] = t.b;
      acc += t.g;
      // o PREP só grava dois acentos: 0 e 1 (o que brilha)
      glow += step(${ACCENT_GLOW_CUT.toFixed(2)}, t.g);
      near += step(${cut(PREP_CUTS.near)}, t.a);
      midN += step(${cut(PREP_CUTS.mid)}, t.a);
      // a marca: o que sobra do alfa tirando a zona
      float flag = t.a < ${cut(PREP_A.far / 2)} ? 0.0 : t.a - (t.a >= ${cut(PREP_CUTS.near)} ? ${cut(PREP_A.near)} : t.a >= ${cut(PREP_CUTS.mid)} ? ${cut(PREP_A.mid)} : ${cut(PREP_A.far)});
      prot += step(${cut(PREP_CUTS.keep)}, flag);
      fig += step(${cut(PREP_CUTS.figure)}, flag);
    }
    // Traço só na coluna da borda: nenhum glifo tem marca ali, e o vazio ganhava (a vertical de 1 amostra sumia em
    // 2 de cada 4 fases; a de 2, quando caía metade em cada célula, sumia nas duas). Puxa uma amostra pra dentro; e
    // quando o traço continua na célula ao lado, só uma das duas fica com ele (senão saía traço dobrado)
    if (edgePull > 0.5) {
      ivec2 last = textureSize(tPrep, 0) - 1;
      if (lrow[0] > 0.5 && lrow[1] < 0.5) {
        int x = cell.x * ${SUB_X} - 1;
        // o vizinho da esquerda já desenha (tem as duas últimas colunas)? então este pedaço é sobra dele
        bool theirs = x >= 1 && texelFetch(tPrep, ivec2(x, y), 0).b > 0.5 && texelFetch(tPrep, ivec2(x - 1, y), 0).b > 0.5;
        if (theirs) lrow[0] = 0.0;
        else lrow[1] = 1.0;
      }
      if (lrow[${SUB_X - 1}] > 0.5 && lrow[${SUB_X - 2}] < 0.5) {
        int x = cell.x * ${SUB_X} + ${SUB_X};
        // o traço segue na célula da direita: é ela que desenha
        bool theirs = x <= last.x && texelFetch(tPrep, ivec2(x, y), 0).b > 0.5;
        if (theirs) lrow[${SUB_X - 1}] = 0.0;
        else lrow[${SUB_X - 2}] = 1.0;
      }
    }
    p[r] = row;
    l[r] = lrow;
    mean += dot(row, vec4(0.25));
    lines += dot(lrow, vec4(1.0));
  }
  mean /= ${SUB_Y}.0;
  acc /= ${SUB_X * SUB_Y}.0;
  // o acento que o FINAL lê (ver ACCENT_CELL): célula com metade ou mais de brilho pode ser bloco; a FRANJA de um
  // brilho (menos da metade da célula) não tinge nada. Era a soma crua: a franja do olho do lobo tingia os glifos
  // vizinhos (vermelho sem dono em volta do bloco)
  // (a franja guarda QUANTO brilha, encolhido pra baixo do corte de tinta: é com isso que o FINAL acha a
  // célula dona de um brilho pequeno que caiu dividido entre vizinhas; ver ACCENT_PEAK)
  float accOut = glow >= ${ACCENT_SOLID.toFixed(2)} * ${SUB_X * SUB_Y}.0 ? max(acc, ${ACCENT_SOLID.toFixed(2)}) : glow / ${SUB_X * SUB_Y}.0 * ${ACCENT_CELL.fringe.toFixed(2)};
  // célula de longe, de dia, sem figura nem acento: o passe de maioria (MERGE) pode levá-la com a vizinhança
  bool loose = area > 0.01 && midN < ${SUB_X * SUB_Y}.0 * 0.5 && prot < 0.5 && acc < 0.02;
  // polaridade: célula clara é papel com tinta por cima (vídeo inverso); escura, tinta com papel.
  // o que brilha em cor de acento fica sempre sobre tinta
  // no meio da escala as duas se alternam em xadrez (Bayer por célula): é o único jeito de ter 50%
  // de tinta, já que a marca mais pesada da rampa cobre uns 20% da célula
  int bm[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  float th = (float(bm[(cell.x & 3) + ((cell.y & 3) << 2)]) + 0.5) / 16.0 - 0.5;
  // longe e no céu não há xadrez: lá ele vira uma toalha de "+"; o tom troca de lado de uma vez
  float pol = midN > ${SUB_X * SUB_Y}.0 * 0.5 ? polDither : 0.0;
  float inv = mean + th * pol >= 0.5 && acc < 0.12 ? 1.0 : 0.0;
  // sem contorno na célula (ou contorno demais, um borrão de detalhe): tom pela rampa
  if (lines < 1.5 || lines > ${SUB_X * SUB_Y}.0 * flatness) {
    bool rim = false;
    // tom por área: de dia, célula sem traço num entorno quase todo de um tom liso vai junto com ele.
    // A curva dura decide célula a célula e deixava manchas do tamanho de uma letra (o chiado de antes, em outra
    // forma); assim a mancha solta some e a massa fica massa. Figura, besta e acento ficam de fora.
    if (area > 0.01 && prot < 0.5 && acc < 0.02) {
      ivec2 last = textureSize(tPrep, 0) - 1;
      // quanto da célula é "de longe" (além da zona do meio): 0 perto .. 1 longe. Ao longe a janela cresce e
      // basta maioria (ver FAR_AREA); no meio do caminho as duas janelas e os dois limiares se misturam
      float farK = 1.0 - midN / ${SUB_X * SUB_Y}.0;
      float snap = mix(areaSnap, ${FAR_AREA.snap.toFixed(2)}, farK);
      float sumIn = 0.0;
      float sumOut = 0.0;
      float midIn = 0.0;
      for (int dy = -${FAR_AREA.ry}; dy <= ${FAR_AREA.ry}; dy++) {
        for (int dx = -${FAR_AREA.rx}; dx <= ${FAR_AREA.rx}; dx++) {
          bool inner = abs(dx) <= 2 && abs(dy) <= 1;
          if (!inner && farK < 0.01) continue;
          ivec2 o = (cell + ivec2(dx, dy)) * ivec2(${SUB_X}, ${SUB_Y});
          // 6 das 24 amostras de cada célula vizinha (uma por linha) bastam pra média. As colunas (0, 2, 1, 3, 2, 0)
          // pegam metade alta e metade baixa da matriz de Bayer em qualquer fase da grade: na diagonal reta
          // (r & 3, r) caíam todas na metade baixa, e um pontilhado de 50% lia mais escuro do que é
          float sum = 0.0;
          for (int r = 0; r < ${SUB_Y}; r++) sum += texelFetch(tPrep, clamp(o + ivec2((r * 2 + (r >> 1)) & 3, r), ivec2(0), last), 0).r;
          if (inner) {
            sumIn += sum;
            // vizinha em meio-tom (nem tinta nem papel)
            if (sum > ${(SUB_Y * 0.2).toFixed(1)} && sum < ${(SUB_Y * 0.8).toFixed(1)}) midIn += 1.0;
          } else sumOut += sum;
        }
      }
      float nOut = float((2 * ${FAR_AREA.rx} + 1) * (2 * ${FAR_AREA.ry} + 1) - 15);
      float around = (sumIn + farK * sumOut) / ((15.0 + farK * nOut) * ${SUB_Y}.0);
      if (around > snap) mean = 1.0;
      else if (around < 1.0 - snap) mean = 0.0;
      else if (farK > 0.5) {
        // ao longe não sobra meio-tom: o que a vizinhança não decidiu vai pro lado do próprio tom. E se a célula
        // tem os dois tons dentro dela, a fronteira vira traço (borda de massa: contorno, não escada de blocos)
        float e = 0.0;
        for (int r = 0; r < ${SUB_Y}; r++) {
          for (int k = 0; k < ${SUB_X}; k++) {
            float b = step(0.5, p[r][k]);
            bool x = (k < ${SUB_X - 1} && step(0.5, p[r][k + 1]) != b) || (r < ${SUB_Y - 1} && step(0.5, p[r + 1][k]) != b);
            l[r][k] = x ? 1.0 : 0.0;
            e += l[r][k];
          }
        }
        rim = farEdge > 0.5 && e >= 2.0 && e <= ${SUB_X * SUB_Y}.0 * flatness;
        mean = step(0.5, mean);
      } else if (midIn >= ${Math.ceil(15 * TILE_FIELD)}.0) {
        // campo de meio-tom (ver TILE_FIELD): a mesma marca repetida em bloco é ladrilho. O miolo vira o tom liso
        // da vizinhança; a fileira de fora (que tem vizinha lisa) guarda a marca e vira a borda do campo
        mean = step(0.5, around);
      }
      inv = mean >= 0.5 ? 1.0 : 0.0;
    }
    if (!rim) {
      // borda de silhueta sem traço: tinta ou papel, nunca meio-tom (a franja de "+" em volta do lobo)
      if (fig > 0.5) {
        mean = step(0.5, mean);
        inv = mean;
      }
      // densidade de marca: 0 no tom liso (preto ou branco), 1 no meio-tom
      // (curva: a maior parte do cinza fica nas marcas mais leves)
      float d = pow(clamp((inv > 0.5 ? 1.0 - mean : mean) * 2.0, 0.0, 1.0), rampGamma);
      // o pontilhado por amostra some na média da célula; este, por célula, quebra as faixas de tom
      float mv = d > 0.05 ? d + th * cellDither : 0.0;
      int t = int(clamp(mv, 0.0, 0.999) * ${RAMP_N}.0);
      gl_FragColor = vec4(float(ramp[t]) / 255.0, accOut, loose ? ${MERGE_B.flat.toFixed(1)} : 0.0, inv);
      return;
    }
  }
  // com contorno: o traço manda na forma, o tom de fundo entra fraco
  for (int r = 0; r < ${SUB_Y}; r++) p[r] = max(l[r], (inv > 0.5 ? 1.0 - p[r] : p[r]) * 0.3);
  int best = 0;
  float bc = 1e9;
  // perto vale todo traço; longe, só os simples
  int n = near > ${SUB_X * SUB_Y}.0 * 0.5 ? nGlyphs : nSimple;
  for (int g = 0; g < n; g++) {
    float c = 0.0;
    for (int r = 0; r < ${SUB_Y}; r++) {
      vec4 d = p[r] - texelFetch(tMasks, ivec2(r, g), 0);
      c += dot(d, d);
    }
    if (c < bc) {
      bc = c;
      best = g;
    }
  }
  gl_FragColor = vec4(float(best) / 255.0, accOut, loose ? ${MERGE_B.stroke.toFixed(1)} : 0.0, inv);
}`;

/**
 * Passe de maioria, na resolução de célula, só ao longe e de dia (ver FAR_MERGE): a célula troca de tom quando
 * `flip` ou mais das 8 vizinhas têm o tom oposto. Duas voltas matam ilha e dente de até 2 células, que o casamento
 * (célula a célula) não tem como ver. Na última volta, a reta vertical longa entre tinta e papel ganha um traço.
 */
const MERGE = /* glsl */ `
uniform sampler2D tCells;
uniform float lastPass;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  ivec2 last = textureSize(tCells, 0) - 1;
  vec4 me = texelFetch(tCells, c, 0);
  gl_FragColor = me;
  if (me.b < 0.25) return;
  bool paper = me.a > 0.5;
  float opp = 0.0;
  float n = 0.0;
  // só contam as vizinhas que existem: na beira e no canto da tela a maioria é a mesma fração de menos células
  // (ver flipNeed; contando a célula da beira no lugar da que falta, o canto nunca trocava)
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      ivec2 o = c + ivec2(dx, dy);
      if ((dx == 0 && dy == 0) || o.x < 0 || o.y < 0 || o.x > last.x || o.y > last.y) continue;
      n += 1.0;
      if ((texelFetch(tCells, o, 0).a > 0.5) != paper) opp += 1.0;
    }
  }
  if (opp >= ceil(${FAR_MERGE.flip}.0 * n / 8.0)) {
    // quem tem traço guarda o traço na outra polaridade (poste fino vira risco); marca de tom some
    gl_FragColor = vec4(me.b > 0.75 ? me.r : 0.0, me.g, me.b, paper ? 0.0 : 1.0);
    return;
  }
  // reta vertical: célula lisa de tinta com papel de um lado, e o mesmo nas vizinhas de cima e de baixo
  if (lastPass > 0.5 && !paper && me.r * 255.0 < 0.5) {
    for (int side = -1; side <= 1; side += 2) {
      int run = 1;
      for (int sgn = -1; sgn <= 1; sgn += 2) {
        for (int k = 1; k < ${FAR_MERGE.straight}; k++) {
          ivec2 o = c + ivec2(0, k * sgn);
          if (o.y < 0 || o.y > last.y) break;
          bool ink = texelFetch(tCells, o, 0).a < 0.5;
          bool lit = texelFetch(tCells, clamp(o + ivec2(side, 0), ivec2(0), last), 0).a > 0.5;
          if (!ink || !lit) break;
          run++;
        }
      }
      ivec2 n = clamp(c + ivec2(side, 0), ivec2(0), last);
      if (texelFetch(tCells, n, 0).a > 0.5 && run >= ${FAR_MERGE.straight}) {
        gl_FragColor = vec4(${BAR_GLYPH}.0 / 255.0, me.g, me.b, 0.0);
        return;
      }
    }
  }
}`;

/** O que o passe de acento grava no verde da célula: 0 nada, `tint` a marca sai em acento, `block` a célula é bloco. */
export const ACCENT_OUT = { tint: 0.5, block: 1 } as const;
// acento por célula: a decisão de bloco (pico de franja, mancha compacta) depende da vizinhança da CÉLULA, não do
// pixel. No FINAL ela era refeita em cada um dos ~72 pixels da célula (8 a 18 leituras cada); aqui roda uma vez
const ACCENT = /* glsl */ `
uniform sampler2D tCells;
// a mancha de acento que passa por c tem no máximo n células seguidas na direção d? (ver ACCENT_RUN)
bool accentRun(ivec2 c, ivec2 d, int n) {
  ivec2 size = textureSize(tCells, 0);
  int len = 1;
  for (int sgn = -1; sgn <= 1; sgn += 2) {
    for (int k = 1; k <= n; k++) {
      ivec2 o = c + d * (k * sgn);
      if (o.x < 0 || o.y < 0 || o.x >= size.x || o.y >= size.y) break;
      if (texelFetch(tCells, o, 0).g < ${ACCENT_SOLID.toFixed(2)}) break;
      len++;
    }
  }
  return len <= n;
}
void main() {
  ivec2 ci = ivec2(gl_FragCoord.xy);
  ivec2 size = textureSize(tCells, 0);
  vec4 cs = texelFetch(tCells, ci, 0);
  // acento é sim ou não: a célula meio tingida saía num salmão que não é nenhuma das três cores
  float g = cs.g >= ${ACCENT_TINT.toFixed(2)} ? ${ACCENT_OUT.tint.toFixed(2)} : 0.0;
  // brasa é bloco: célula com metade ou mais de acento sai cheia (o risco em acento sobre tinta, fino e escuro,
  // não se via a 30 m: o olho do lobo de longe era um "|" vermelho); abaixo disso, a marca em acento
  // Só a fonte compacta (olho, brasa, chama pequena): mancha grande de acento em bloco era placa (caveira virava
  // disco, tocha virava ladrilho); ali segue a marca em acento sobre tinta
  if (cs.g < ${ACCENT_TINT.toFixed(2)} && cs.g >= ${(ACCENT_PEAK.min * ACCENT_CELL.fringe).toFixed(4)}) {
    // franja com brilho bastante e sem célula cheia por perto: a maior da vizinhança é a dona (ver ACCENT_PEAK;
    // accentPeak é o espelho testado). Só roda em célula de franja: 8 leituras
    bool peak = true;
    for (int dy = -1; dy <= 1 && peak; dy++) {
      for (int dx = -1; dx <= 1; dx++) {
        if (dx == 0 && dy == 0) continue;
        ivec2 o = ci + ivec2(dx, dy);
        if (o.x < 0 || o.y < 0 || o.x >= size.x || o.y >= size.y) continue;
        float n = texelFetch(tCells, o, 0).g;
        if (n >= ${ACCENT_SOLID.toFixed(2)}) { peak = false; break; }
        if (n > cs.g || (n == cs.g && (dy < 0 || (dy == 0 && dx < 0)))) { peak = false; break; }
      }
    }
    if (peak) g = ${ACCENT_OUT.block.toFixed(1)};
  }
  if (cs.g >= ${ACCENT_SOLID.toFixed(2)}) {
    // no máximo 18 leituras, e só nas células de acento (ver ACCENT_RUN; accentCompact é o espelho testado)
    if (accentRun(ci, ivec2(1, 0), ${ACCENT_RUN.w}) && accentRun(ci, ivec2(0, 1), ${ACCENT_RUN.h}) && accentRun(ci, ivec2(1, 1), ${ACCENT_RUN.d}) && accentRun(ci, ivec2(1, -1), ${ACCENT_RUN.d})) g = ${ACCENT_OUT.block.toFixed(1)};
  }
  gl_FragColor = vec4(cs.r, g, cs.b, cs.a);
}`;

const FINAL = /* glsl */ `
uniform sampler2D tCells;
uniform sampler2D tAtlas;
uniform vec2 grid;
uniform vec2 atlasGrid;
uniform float lod; // nível do mipmap do atlas pro tamanho da célula na tela
uniform vec3 ink;
uniform vec3 paper;
uniform vec3 accentColor;
uniform float hurt;
uniform vec2 hurtDir; // de que lado veio o golpe (x direita, y cima); zero = por igual
uniform float danger;
uniform float focus;
uniform float fade;
uniform float time;
varying vec2 vUv;

float glyph(float idx, vec2 cu) {
  float col = mod(idx, atlasGrid.x);
  float row = floor(idx / atlasGrid.x);
  vec2 q = clamp(cu, 0.0, 1.0);
  // nível explícito: a derivada de fract() na borda da célula escolheria o mip errado
  return textureLod(tAtlas, vec2((col + q.x) / atlasGrid.x, 1.0 - (row + 1.0 - q.y) / atlasGrid.y), lod).r;
}

void main() {
  vec2 g = vUv * grid;
  vec2 cell = floor(g);
  vec2 cu = fract(g);
  vec4 cs = texelFetch(tCells, ivec2(cell), 0);
  float idx = floor(cs.r * 255.0 + 0.5);
  float m = glyph(idx, cu);
  // o verde já vem decidido por célula pelo passe de acento (ver ACCENT_OUT): aqui é uma leitura por pixel
  vec3 fg = mix(paper, accentColor, step(${(ACCENT_OUT.tint / 2).toFixed(2)}, cs.g));
  // moldura: perigo e foco pulsam no acento; o dano acende a borda (tela inteira em acento apaga o desenho)
  vec2 q = vUv - 0.5;
  float rim = smoothstep(0.3, 0.78, length(q * vec2(1.0, 1.25)));
  fg = mix(fg, accentColor, rim * danger * (0.55 + 0.45 * sin(time * 7.0)));
  fg = mix(fg, accentColor, rim * focus * 0.7);
  // o dano é uma faixa lisa de acento na borda da tela, do lado de onde veio o golpe (sem lado, a moldura toda).
  // Tingir as marcas e semear cruzes na tinta era uma chuva vermelha por cima da cena: não se lia lado nem inimigo
  bool sided = dot(hurtDir, hurtDir) > 0.01;
  // distância à borda em linhas de texto (a coluna tem meia linha de largura)
  float ex = (hurtDir.x > 0.0 ? grid.x - 1.0 - cell.x : cell.x) * 0.5;
  float ey = hurtDir.y > 0.0 ? grid.y - 1.0 - cell.y : cell.y;
  float anyEdge = min(min(cell.x, grid.x - 1.0 - cell.x) * 0.5, min(cell.y, grid.y - 1.0 - cell.y));
  float bandW = floor(1.0 + hurt * ${HURT_BAND - 1}.5);
  // uma borda só: a do eixo dominante do golpe (na diagonal acendiam duas, e a segunda não era "de onde veio")
  bool band = hurt > 0.02 && (sided ? (abs(hurtDir.x) >= abs(hurtDir.y) ? ex < bandW : ey < bandW) : anyEdge < bandW);
  // duas cores e mais nada: tinta com marca de papel, ou (célula clara) papel com marca de tinta
  vec3 col = cs.a > 0.5 ? mix(fg, ink, m) : mix(ink, fg, m);
  if (cs.g > ${((ACCENT_OUT.tint + ACCENT_OUT.block) / 2).toFixed(2)}) col = accentColor;
  if (band) col = accentColor;
  gl_FragColor = vec4(mix(col, ink, fade), 1.0);
}`;

/** `day`: 0 de noite ou debaixo da terra, 1 com sol. Liga o grão de perto e o aro das figuras. */
export type Frame = {
  hurt: number;
  danger: number;
  focus: number;
  time: number;
  fade: number;
  day: number;
  /** Redesenha o mapa de sombra neste quadro (omitido = sim). Quem decide é o `ShadowGate`. */
  shadow?: boolean;
  /** Há gente, bicho ou dragão à vista? `false` desliga o aro (16 leituras por amostra à toa). */
  figures?: boolean;
  /** De que lado veio o golpe, em radianos na tela (0 = direita, π/2 = cima); omitido = moldura por igual. */
  hurtDir?: number;
  /** Ganho de exposição do chão com o sol baixo (`groundLift` em `lib/daylight.ts`); omitido = 1. */
  groundLift?: number;
  /** Ao ar livre (não na cripta): de noite, figura hostil vira tinta com contorno em papel. Na cripta o osso claro segue claro. */
  openNight?: boolean;
  /** Quanto do céu é papel liso, 0..1 (ver `SKY_FLIP`); sem o campo, o céu sai pelo tom de cada ponto. */
  skyPaper?: number;
  /** Rumo do sol de verdade (unitário, mundo): liga a sombra do sol de verdade nas encostas (ver `SUN_SHADE`). */
  sun?: { x: number; y: number; z: number };
};

type TuneKey =
  | "exposure"
  | "gamma"
  | "dither"
  | "lineFar"
  | "crease"
  | "creaseFar"
  | "flatness"
  | "cellDither"
  | "lo"
  | "hi"
  | "black"
  | "calmNear"
  | "calmFar"
  | "simpleFar"
  | "nearFloor"
  | "groundFloor"
  | "groundFill"
  | "groundFlat"
  | "groundLift"
  | "groundNear"
  | "groundFar"
  | "loDay"
  | "hiDay"
  | "polDither"
  | "rampGamma"
  | "hatch"
  | "hatchStep"
  | "paperSnap"
  | "hatchDuty"
  | "hatchFar"
  | "hatchFlat"
  | "hatchNear"
  | "hatchDash"
  | "waterInk"
  | "puppet"
  | "sunDir"
  | "sunLow"
  | "duskGrain"
  | "skyPaper"
  | "puppetNear"
  | "puppetFar"
  | "area"
  | "areaSnap"
  | "farEdge"
  | "edgePull"
  | "merge";

/** Sem trilha: um texel vazio (a arena e a cripta não têm campo de distância). */
const NO_TRAIL = new THREE.DataTexture(new Uint8Array([0]), 1, 1, THREE.RedFormat, THREE.UnsignedByteType);
NO_TRAIL.needsUpdate = true;
// voto vazio da contratroca (sem figura na cena, noite, cripta): nenhuma célula trocada
const NO_FLIP = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
NO_FLIP.needsUpdate = true;

export class ObraPass {
  private scene: THREE.WebGLRenderTarget;
  private geo: THREE.WebGLRenderTarget;
  private prep: THREE.WebGLRenderTarget;
  private cells: THREE.WebGLRenderTarget;
  private cells2: THREE.WebGLRenderTarget;
  // contratroca por figura (ver COUNTER): caixa por célula (vai e volta) e o voto deste quadro e do passado
  private fig: THREE.WebGLRenderTarget;
  private fig2: THREE.WebGLRenderTarget;
  private vote: THREE.WebGLRenderTarget;
  private votePrev: THREE.WebGLRenderTarget;
  /** Há gente ou bicho na cena neste quadro? Sem figura os passes da contratroca não rodam. */
  private figures = 0;
  /** Piso de tom de perto com sol a pino (0 = desligado). */
  private nearFloorDay = 0;
  /** Tom do chão em sombra de perto com sol a pino (0 = breu; `?tune=groundFloor:0`). */
  private groundFloorDay: number = GROUND_SHADE.tone;
  /** Chão em dois tons com sol a pino (0 = com meio-tom; `?tune=groundFlat:0`). */
  private groundFlatDay = 1;
  /** Face clara com luz vira papel liso (ver `PAPER_SNAP`; `?tune=paperSnap:0` desliga). */
  private paperSnapDay: number = PAPER_SNAP;
  /** Quanto de hachura com sol a pino (0 desliga; `?tune=hatch:0`). */
  private hatchDay = 1;
  /** Quanto de tom por área com sol a pino (0 desliga; `?tune=area:0`). */
  private areaDay = 1;
  /** Quanto de teatro de sombras com sol a pino (0 desliga; `?tune=puppet:0`). */
  private puppetDay = 1;
  private rot4 = new THREE.Matrix4();
  /** Curva de tom: de noite larga (o pouco de luz vira pontilhado), de dia dura (ver `TONE_DAY`). */
  private tone: { lo: number; hi: number; loDay: number; hiDay: number } = { lo: TONE_NIGHT.lo, hi: TONE_NIGHT.hi, loDay: TONE_DAY.lo, hiDay: TONE_DAY.hi };
  /**
   * Normais do passe de geometria, um por lado: a malha usa o MESMO lado do material de cor dela. Se a cor
   * some por dentro (face única) e a normal não, a câmera dentro de uma copa vê o céu na cor e uma parede
   * a um palmo na profundidade: a tela inteira vira "superfície de perto".
   */
  private normalMat = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
  private normalFront = new THREE.MeshNormalMaterial({ side: THREE.FrontSide });
  private normalBack = new THREE.MeshNormalMaterial({ side: THREE.BackSide });
  /** Normal constante (virada pra câmera): nenhuma quina dispara, só a profundidade desenha. */
  private flatMat = new THREE.MeshBasicMaterial({
    color: 0x8080ff,
    side: THREE.DoubleSide,
    fog: false,
    // "transparente" sem mistura: é só pra o alfa (a marca de quem só tem silhueta) chegar ao alvo
    transparent: true,
    forceSinglePass: true,
    opacity: HELD_ALPHA,
    blending: THREE.NoBlending,
  });
  private prepMat: THREE.ShaderMaterial;
  private matchMat: THREE.ShaderMaterial;
  private mergeMat: THREE.ShaderMaterial;
  private finalMat: THREE.ShaderMaterial;
  private accentMat: THREE.ShaderMaterial;
  private figInitMat: THREE.ShaderMaterial;
  private figGrowMat: THREE.ShaderMaterial;
  private figVoteMat: THREE.ShaderMaterial;
  /** Passe de maioria ao longe ligado (`?tune=merge:0` desliga). */
  private mergeOn = true;
  private quad: THREE.Mesh;
  private quadScene = new THREE.Scene();
  // rascunho do passe de geometria (troca de material sem alocar por quadro)
  private meshes: THREE.Mesh[] = [];
  private stash: (THREE.Material | THREE.Material[])[] = [];
  private hidden: THREE.Object3D[] = [];
  private clearColor = new THREE.Color();
  /**
   * Raiz de quem só tem silhueta (a besta na mão). Com ela, o passe de silhueta desenha só essa árvore
   * em vez de percorrer a cena inteira atrás da camada; sem ela, cai no caminho da camada.
   */
  silhouetteRoot: THREE.Object3D | null = null;
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  cols = 1;
  rows = 1;
  palette = 0;

  constructor() {
    const nearest = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
    this.scene = new THREE.WebGLRenderTarget(2, 2, { ...nearest, depthBuffer: true });
    this.geo = new THREE.WebGLRenderTarget(2, 2, { ...nearest, depthBuffer: true, depthTexture: new THREE.DepthTexture(2, 2) });
    this.prep = new THREE.WebGLRenderTarget(2, 2, { ...nearest, depthBuffer: false });
    this.cells = new THREE.WebGLRenderTarget(2, 2, { ...nearest, depthBuffer: false });
    this.cells2 = new THREE.WebGLRenderTarget(2, 2, { ...nearest, depthBuffer: false });
    this.fig = new THREE.WebGLRenderTarget(2, 2, { ...nearest, depthBuffer: false });
    this.fig2 = new THREE.WebGLRenderTarget(2, 2, { ...nearest, depthBuffer: false });
    this.vote = new THREE.WebGLRenderTarget(2, 2, { ...nearest, depthBuffer: false });
    this.votePrev = new THREE.WebGLRenderTarget(2, 2, { ...nearest, depthBuffer: false });
    const { atlas, masks, rows, ramp } = makeGlyphs();

    this.prepMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: PREP,
      depthTest: false,
      uniforms: {
        tScene: { value: this.scene.texture },
        tNormal: { value: this.geo.texture },
        tDepth: { value: this.geo.depthTexture },
        clip: { value: new THREE.Vector2(0.1, 1000) },
        edges: { value: 1 },
        // `lo` e `hi` são reescritos a cada quadro (`toneAt`)
        exposure: { value: 1.8 },
        gamma: { value: 1.0 },
        dither: { value: 0.18 },
        lineFar: { value: 70 },
        crease: { value: 0.55 },
        creaseFar: { value: 14 },
        lo: { value: 0.04 },
        hi: { value: 0.95 },
        black: { value: 0.06 },
        calmNear: { value: 25 },
        calmFar: { value: 110 },
        simpleFar: { value: 8 },
        nearFloor: { value: 0 },
        groundFloor: { value: 0 },
        groundFill: { value: GROUND_SHADE.fill },
        groundFlat: { value: 0 },
        groundTwo: { value: 0 },
        paperSnap: { value: 0 },
        groundCut: { value: 0.5 },
        openLight: { value: 0 },
        groundLift: { value: 1 },
        groundNear: { value: GROUND_SHADE.near },
        groundFar: { value: GROUND_SHADE.far },
        halo: { value: 0 },
        day: { value: 1 },
        time: { value: 0 },
        // `hatch`, `camRot`, `camPos` e `tanFov` são reescritos a cada quadro
        hatch: { value: 0 },
        hatchStep: { value: HATCH.step },
        hatchDuty: { value: HATCH.duty },
        hatchFar: { value: HATCH.far },
        hatchFlat: { value: HATCH.flat },
        hatchNear: { value: HATCH.near },
        hatchDash: { value: HATCH.dash },
        skyLo: { value: TONE_DAY.lo },
        skyHi: { value: TONE_DAY.hi },
        waterInk: { value: 1 },
        // `puppet` é reescrito a cada quadro (só de dia)
        puppet: { value: 0 },
        puppetNight: { value: 0 },
        skyPaper: { value: -1 },
        sunDir: { value: new THREE.Vector3(0, 1, 0) },
        sunLow: { value: -1 },
        duskGrain: { value: 0 },
        heldOut: { value: 1 },
        puppetNear: { value: PUPPET.near },
        puppetFar: { value: PUPPET.far },
        camRot: { value: new THREE.Matrix3() },
        camPos: { value: new THREE.Vector3() },
        tanFov: { value: new THREE.Vector2(1, 1) },
        tTrail: { value: NO_TRAIL },
        trailRect: { value: new THREE.Vector4(0, 0, 1, 1) },
        trailReach: { value: 1 },
        tFlip: { value: NO_FLIP },
      },
    });
    this.figInitMat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FIG_INIT, depthTest: false, uniforms: { tNormal: { value: this.geo.texture } } });
    this.figGrowMat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FIG_GROW, depthTest: false, uniforms: { tFig: { value: this.fig.texture }, dir: { value: new THREE.Vector2(1, 0) } } });
    // o voto lê o tom do fundo com as MESMAS funções e os mesmos uniformes do PREP (os objetos são compartilhados)
    this.figVoteMat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FIG_VOTE, depthTest: false, uniforms: { ...this.prepMat.uniforms, tFig: { value: this.fig.texture }, tPrev: { value: this.votePrev.texture } } });
    this.matchMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: MATCH,
      depthTest: false,
      uniforms: {
        tPrep: { value: this.prep.texture },
        tMasks: { value: masks },
        nGlyphs: { value: SHAPE_N },
        nSimple: { value: SIMPLE.length },
        ramp: { value: ramp },
        flatness: { value: 0.55 },
        // os dois em zero: xadrez de polaridade e mistura de glifos vizinhos faziam tecido, não volume.
        // O meio-tom é uma marca só por faixa, e a fronteira entre tons segue a luz da cena
        cellDither: { value: 0 },
        polDither: { value: 0 },
        rampGamma: { value: 1.0 },
        // `area` é reescrito a cada quadro (só de dia)
        area: { value: 0 },
        farEdge: { value: 1 },
        edgePull: { value: EDGE_PULL },
        areaSnap: { value: AREA_SNAP },
      },
    });
    this.mergeMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: MERGE,
      depthTest: false,
      uniforms: { tCells: { value: this.cells.texture }, lastPass: { value: 0 } },
    });
    this.accentMat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: ACCENT, depthTest: false, uniforms: { tCells: { value: this.cells.texture } } });
    this.finalMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FINAL,
      depthTest: false,
      uniforms: {
        tCells: { value: this.cells2.texture },
        tAtlas: { value: atlas },
        grid: { value: new THREE.Vector2(1, 1) },
        atlasGrid: { value: new THREE.Vector2(ATLAS_COLS, rows) },
        lod: { value: 0 },
        ink: { value: new THREE.Color() },
        paper: { value: new THREE.Color() },
        accentColor: { value: new THREE.Color() },
        hurt: { value: 0 },
        hurtDir: { value: new THREE.Vector2() },
        danger: { value: 0 },
        focus: { value: 0 },
        fade: { value: 0 },
        time: { value: 0 },
      },
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.prepMat);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
    this.setPalette(0);
  }

  get edges(): boolean {
    return this.prepMat.uniforms.edges.value > 0.5;
  }

  set edges(on: boolean) {
    this.prepMat.uniforms.edges.value = on ? 1 : 0;
  }

  /** Ajustes finos (exposição, curva, pontilhado, alcance e ângulo do contorno). */
  tune(k: Partial<Record<TuneKey, number>>): void {
    for (const [name, v] of Object.entries(k)) {
      if (v === undefined) continue;
      if (name === "nearFloor") {
        this.nearFloorDay = v; // o uniforme é este valor × o quanto é dia
        continue;
      }
      if (name === "groundFloor") {
        this.groundFloorDay = v;
        continue;
      }
      if (name === "groundFlat") {
        this.groundFlatDay = v;
        continue;
      }
      if (name === "paperSnap") {
        this.paperSnapDay = v;
        continue;
      }
      if (name === "hatch") {
        this.hatchDay = v;
        continue;
      }
      if (name === "area") {
        this.areaDay = v;
        continue;
      }
      if (name === "merge") {
        this.mergeOn = v > 0.5;
        continue;
      }
      if (name === "puppet") {
        this.puppetDay = v;
        continue;
      }
      if (name === "lo" || name === "hi" || name === "loDay" || name === "hiDay") {
        this.tone[name] = v; // os uniformes `lo` e `hi` saem destes quatro, pelo quanto é dia
        continue;
      }
      const u = this.prepMat.uniforms[name] ?? this.matchMat.uniforms[name];
      if (u) u.value = v;
    }
  }

  /**
   * O campo de distância da trilha (ver `TRAIL_BAND` e `trailField` em `lib/world/trails.ts`): textura de um canal,
   * `n` × `n`, do canto `min` (x e z), um texel a cada `step` m, valendo 0 a `reach` m do eixo.
   */
  setTrail(tex: THREE.Texture, f: { n: number; min: number; step: number; reach: number }): void {
    const u = this.prepMat.uniforms;
    u.tTrail.value = tex;
    const side = 1 / (f.n * f.step);
    (u.trailRect.value as THREE.Vector4).set(f.min - f.step / 2, f.min - f.step / 2, side, side);
    u.trailReach.value = f.reach;
  }

  setPalette(i: number): Palette {
    this.palette = ((i % PALETTES.length) + PALETTES.length) % PALETTES.length;
    const p = PALETTES[this.palette];
    const u = this.finalMat.uniforms;
    (u.ink.value as THREE.Color).setHex(p.ink);
    (u.paper.value as THREE.Color).setHex(p.paper);
    (u.accentColor.value as THREE.Color).setHex(p.accent);
    return p;
  }

  setSize(width: number, height: number, cellH: number, pixelRatio = 1): void {
    const { cols, rows } = gridFor(width, height, cellH);
    this.finalMat.uniforms.lod.value = Math.max(0, Math.log2(GH / ((height * pixelRatio) / rows)) - 0.35);
    this.cols = cols;
    this.rows = rows;
    // a cena e a geometria em 2x2 por amostra (supersample); o preparo, em 1 por amostra
    this.scene.setSize(cols * SUB_X * 2, rows * SUB_Y * 2);
    this.geo.setSize(cols * SUB_X * 2, rows * SUB_Y * 2);
    this.prep.setSize(cols * SUB_X, rows * SUB_Y);
    this.cells.setSize(cols, rows);
    this.cells2.setSize(cols, rows);
    for (const t of [this.fig, this.fig2, this.vote, this.votePrev]) t.setSize(cols, rows);
    (this.finalMat.uniforms.grid.value as THREE.Vector2).set(cols, rows);
  }

  /** As voltas do passe de maioria: lê `src`, termina em `a` (número par de voltas, com `b` de rascunho). */
  private merge(renderer: THREE.WebGLRenderer, src: THREE.Texture, a: THREE.WebGLRenderTarget, b: THREE.WebGLRenderTarget): void {
    const u = this.mergeMat.uniforms;
    for (let i = 0; i < FAR_MERGE.passes; i++) {
      u.tCells.value = i === 0 ? src : i % 2 === 1 ? b.texture : a.texture;
      u.lastPass.value = i === FAR_MERGE.passes - 1 ? 1 : 0;
      this.pass(renderer, this.mergeMat, i % 2 === 0 ? b : a);
    }
  }

  /** Sonda de teste: roda o passe MERGE de verdade sobre uma grade de células sintética (RGBA por célula, linha 0 embaixo). */
  probeMerge(renderer: THREE.WebGLRenderer, cells: Uint8Array, cols: number, rows: number): Uint8Array {
    if (cells.length !== cols * rows * 4) throw new Error(`sonda: ${cells.length} bytes pra ${cols} x ${rows} células`);
    const nearest = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false };
    const tex = new THREE.DataTexture(cells, cols, rows, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.needsUpdate = true;
    const a = new THREE.WebGLRenderTarget(cols, rows, nearest);
    const b = new THREE.WebGLRenderTarget(cols, rows, nearest);
    const target = renderer.getRenderTarget();
    const px = new Uint8Array(cols * rows * 4);
    try {
      this.merge(renderer, tex, a, b);
      renderer.readRenderTargetPixels(a, 0, 0, cols, rows, px);
    } finally {
      this.mergeMat.uniforms.tCells.value = this.cells.texture;
      renderer.setRenderTarget(target);
      tex.dispose();
      a.dispose();
      b.dispose();
    }
    return px;
  }

  /** Apaga o voto da contratroca do quadro passado: cada sonda mede um quadro só, sem a memória do anterior. */
  private forgetVote(renderer: THREE.WebGLRenderer): void {
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(this.clearColor);
    renderer.setClearColor(0x000000, 1);
    for (const t of [this.vote, this.votePrev]) {
      renderer.setRenderTarget(t);
      renderer.clear();
    }
    renderer.setClearColor(this.clearColor, alpha);
  }

  /** Os passes da contratroca por figura (ver COUNTER); deixa o voto em `tFlip` do PREP. Sem figura ou sem dia, nada roda. */
  private counterchange(renderer: THREE.WebGLRenderer): void {
    const pu = this.prepMat.uniforms;
    if (this.figures === 0 || (pu.puppet.value as number) <= 0.01) {
      pu.tFlip.value = NO_FLIP;
      return;
    }
    this.pass(renderer, this.figInitMat, this.fig);
    const gu = this.figGrowMat.uniforms;
    for (let i = 0; i < COUNTER.passes; i++) {
      gu.tFig.value = (i % 2 === 0 ? this.fig : this.fig2).texture;
      (gu.dir.value as THREE.Vector2).set(i % 2 === 0 ? 1 : 0, i % 2 === 0 ? 0 : 1);
      this.pass(renderer, this.figGrowMat, i % 2 === 0 ? this.fig2 : this.fig);
    }
    // número par de voltas: a caixa final está em `fig`
    const spare = this.votePrev;
    this.votePrev = this.vote;
    this.vote = spare;
    this.figVoteMat.uniforms.tPrev.value = this.votePrev.texture;
    pu.tFlip.value = NO_FLIP; // o voto não lê o próprio alvo
    this.pass(renderer, this.figVoteMat, this.vote);
    pu.tFlip.value = this.vote.texture;
  }

  /** Chamado no fim de cada passe do quadro (só medida: `tools/orcamento.mjs` sincroniza e marca o tempo aqui). */
  onPass: ((name: "cor" | "geometria" | "contratroca" | "prep" | "match" | "merge" | "final") => void) | null = null;

  private pass(renderer: THREE.WebGLRenderer, mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = mat;
    renderer.setRenderTarget(target);
    renderer.render(this.quadScene, this.quadCam);
  }

  /**
   * Sonda de teste: roda o shader FINAL de verdade sobre uma grade de células sintética (RGBA por célula, como a
   * saída do MATCH; linha 0 embaixo) e devolve um pixel RGBA por célula, lido no centro dela. É por aqui que
   * `tools/sonda.mjs` confere o GLSL contra os espelhos em TS, no navegador (ver `obraProbe.ts`).
   */
  probeFinal(renderer: THREE.WebGLRenderer, cells: Uint8Array, cols: number, rows: number): Uint8Array {
    if (cells.length !== cols * rows * 4) throw new Error(`sonda: ${cells.length} bytes pra ${cols} x ${rows} células`);
    const tex = new THREE.DataTexture(cells, cols, rows, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.needsUpdate = true;
    const out = new THREE.WebGLRenderTarget(cols, rows, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    // o acento por célula roda antes, como no quadro de verdade
    const mid = new THREE.WebGLRenderTarget(cols, rows, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    const u = this.finalMat.uniforms;
    const grid = u.grid.value as THREE.Vector2;
    const keep = { cells: u.tCells.value as THREE.Texture, gx: grid.x, gy: grid.y, hurt: u.hurt.value as number, danger: u.danger.value as number, focus: u.focus.value as number, fade: u.fade.value as number };
    const target = renderer.getRenderTarget();
    const px = new Uint8Array(cols * rows * 4);
    try {
      this.accentMat.uniforms.tCells.value = tex;
      this.pass(renderer, this.accentMat, mid);
      u.tCells.value = mid.texture;
      grid.set(cols, rows);
      u.hurt.value = 0;
      u.danger.value = 0;
      u.focus.value = 0;
      u.fade.value = 0;
      this.pass(renderer, this.finalMat, out);
      renderer.readRenderTargetPixels(out, 0, 0, cols, rows, px);
    } finally {
      u.tCells.value = keep.cells;
      this.accentMat.uniforms.tCells.value = this.cells.texture;
      mid.dispose();
      grid.set(keep.gx, keep.gy);
      u.hurt.value = keep.hurt;
      u.danger.value = keep.danger;
      u.focus.value = keep.focus;
      u.fade.value = keep.fade;
      renderer.setRenderTarget(target);
      tex.dispose();
      out.dispose();
    }
    return px;
  }

  /**
   * Sonda de teste: desenha a cena pelo filtro inteiro e devolve a saída do PREP (RGBA por amostra: tom, acento,
   * traço, zona + marca; `cols * SUB_X` × `rows * SUB_Y`, linha 0 embaixo). Serve pra conferir, no shader de
   * verdade, regra que depende de profundidade e de classe (trilha, corte de tom do chão).
   */
  probePrep(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, frame: Frame): { data: Uint8Array; width: number; height: number } {
    const target = renderer.getRenderTarget();
    this.forgetVote(renderer);
    this.render(renderer, scene, camera, frame);
    const width = this.prep.width;
    const height = this.prep.height;
    const data = new Uint8Array(width * height * 4);
    renderer.readRenderTargetPixels(this.prep, 0, 0, width, height, data);
    renderer.setRenderTarget(target);
    return { data, width, height };
  }

  /**
   * Sonda de teste: desenha a cena pelo filtro inteiro e devolve as células depois do MATCH e do MERGE (RGBA por
   * célula: glifo, acento, marca de troca, papel; `cols` × `rows`, linha 0 embaixo).
   */
  probeCells(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, frame: Frame): { data: Uint8Array; cols: number; rows: number } {
    const target = renderer.getRenderTarget();
    this.forgetVote(renderer);
    this.render(renderer, scene, camera, frame);
    const data = new Uint8Array(this.cols * this.rows * 4);
    renderer.readRenderTargetPixels(this.cells, 0, 0, this.cols, this.rows, data);
    renderer.setRenderTarget(target);
    return { data, cols: this.cols, rows: this.rows };
  }

  /**
   * Sonda de teste: roda o shader MATCH de verdade sobre um preparo sintético (RGBA por amostra, como a saída do
   * PREP: tom, acento, traço, zona; `cols * SUB_X` × `rows * SUB_Y`, linha 0 embaixo) e devolve as células (glifo,
   * acento, tom, polaridade). `area` e `farEdge` valem só nesta chamada.
   */
  probeMatch(renderer: THREE.WebGLRenderer, prep: Uint8Array, cols: number, rows: number, opts: { area: number; farEdge: number; edgePull?: number }): Uint8Array {
    const w = cols * SUB_X;
    const h = rows * SUB_Y;
    if (prep.length !== w * h * 4) throw new Error(`sonda: ${prep.length} bytes pra ${w} x ${h} amostras`);
    const nearest = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
    const tex = new THREE.DataTexture(prep, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.needsUpdate = true;
    const out = new THREE.WebGLRenderTarget(cols, rows, { ...nearest, depthBuffer: false });
    const u = this.matchMat.uniforms;
    const keep = { prep: u.tPrep.value as THREE.Texture, area: u.area.value as number, farEdge: u.farEdge.value as number, edgePull: u.edgePull.value as number };
    const target = renderer.getRenderTarget();
    const px = new Uint8Array(cols * rows * 4);
    try {
      u.tPrep.value = tex;
      u.area.value = opts.area;
      u.farEdge.value = opts.farEdge;
      u.edgePull.value = opts.edgePull ?? keep.edgePull;
      this.pass(renderer, this.matchMat, out);
      renderer.readRenderTargetPixels(out, 0, 0, cols, rows, px);
    } finally {
      u.tPrep.value = keep.prep;
      u.area.value = keep.area;
      u.farEdge.value = keep.farEdge;
      u.edgePull.value = keep.edgePull;
      renderer.setRenderTarget(target);
      tex.dispose();
      out.dispose();
    }
    return px;
  }

  private normalFor(color: THREE.Material | THREE.Material[]): THREE.Material {
    const side = Array.isArray(color) ? THREE.DoubleSide : color.side;
    return side === THREE.FrontSide ? this.normalFront : side === THREE.BackSide ? this.normalBack : this.normalMat;
  }

  /** Passe de geometria: troca o material de cada malha e esconde o que não tem normal (sem closure por quadro). */
  private collect = (o: THREE.Object3D): void => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      this.meshes.push(m);
      this.stash.push(m.material);
      const geo = m.userData.geoMaterial as THREE.Material | undefined;
      if (geo === FIGURE_GEO_MATERIAL || geo === HOSTILE_GEO_MATERIAL) this.figures++;
      m.material = geo ?? (m.layers.isEnabled(SILHOUETTE_LAYER) ? this.flatMat : this.normalFor(m.material));
    } else if ((o as THREE.Points).isPoints || (o as THREE.Line).isLine || (o as THREE.Sprite).isSprite) {
      this.hidden.push(o); // faísca e risco não têm normal: ficam fora
    }
  };

  /**
   * Compila de antemão o que só aparece depois (a cripta, com as tochas acesas), com o alvo de cor ligado:
   * o espaço de cor do alvo entra na chave do programa. `root` é o que se quer compilar; `scene`, de onde vêm as luzes
   * (a raiz tem de estar visível enquanto isto roda, pra suas luzes contarem).
   */
  precompile(renderer: THREE.WebGLRenderer, root: THREE.Object3D, camera: THREE.PerspectiveCamera, scene: THREE.Scene): Promise<unknown> {
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.scene);
    const done = renderer.compileAsync(root, camera, scene);
    renderer.setRenderTarget(prev);
    return done;
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, frame: Frame): void {
    const pu = this.prepMat.uniforms;
    (pu.clip.value as THREE.Vector2).set(camera.near, camera.far);
    pu.time.value = frame.time;
    pu.nearFloor.value = this.nearFloorDay * frame.day;
    pu.lo.value = toneAt(this.tone.lo, this.tone.loDay, frame.day);
    pu.hi.value = toneAt(this.tone.hi, this.tone.hiDay, frame.day);
    pu.halo.value = frame.figures === false ? 0 : frame.day > 0.45 ? 2 : 1;
    pu.day.value = frame.day;
    // o tom por área é coisa do dia: de noite a mancha solta é a luz da tocha, e é ela que conta
    const dayK = Math.min(1, Math.max(0, (frame.day - 0.35) / 0.4));
    // enquanto há luz no céu (ver TWILIGHT) a estrada e a trilha se veem longe e o corte do chão segue o do dia: no
    // crepúsculo o chão já é tinta e o céu ainda é papel, e sem as beiras da estrada a metade de baixo da tela era uma
    // massa sem forma (antes disso, uma cortina de pontos). A HACHURA não entra nessa conta: com ela cheia no
    // crepúsculo a serra de papel ao fundo virava um campo de tracinhos de ponta a ponta (print 22)
    const openK = frame.sun ? Math.max(dayK, twilightAt(frame.sun.y)) : dayK;
    pu.hatch.value = this.hatchDay * dayK;
    pu.openLight.value = openK;
    this.matchMat.uniforms.area.value = this.areaDay * dayK;
    pu.puppet.value = this.puppetDay * dayK;
    pu.skyPaper.value = frame.skyPaper ?? -1;
    if (frame.sun) (pu.sunDir.value as THREE.Vector3).set(frame.sun.x, frame.sun.y, frame.sun.z).normalize();
    pu.sunLow.value = frame.sun ? sunLowAt(frame.sun.y) : -1;
    pu.duskGrain.value = frame.sun ? duskGrainAt(frame.sun.y) * this.groundFlatDay * dayK : 0;
    pu.puppetNight.value = frame.openNight === true && frame.day < 0.35 ? this.puppetDay : 0;
    pu.groundFloor.value = this.groundFloorDay * dayK;
    pu.groundFlat.value = this.groundFlatDay * dayK;
    // ao ar livre (há sol no quadro, mesmo abaixo do horizonte) o chão é de dois tons a qualquer hora; na cripta não
    pu.groundTwo.value = this.groundFlatDay * (frame.sun ? 1 : dayK);
    pu.groundCut.value = NIGHT_POOL + (0.5 - NIGHT_POOL) * openK;
    // com luz (dia, ou crepúsculo ao ar livre); de noite e na cripta o meio-tom claro fica
    pu.paperSnap.value = this.paperSnapDay * openK;
    pu.groundLift.value = frame.groundLift ?? 1;
    (pu.camRot.value as THREE.Matrix3).setFromMatrix4(this.rot4.extractRotation(camera.matrixWorld));
    (pu.camPos.value as THREE.Vector3).setFromMatrixPosition(camera.matrixWorld);
    const tanY = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom;
    (pu.tanFov.value as THREE.Vector2).set(tanY * camera.aspect, tanY);
    const fu = this.finalMat.uniforms;
    fu.hurt.value = frame.hurt;
    const hd = fu.hurtDir.value as THREE.Vector2;
    if (frame.hurtDir === undefined) hd.set(0, 0);
    else hd.set(Math.cos(frame.hurtDir), Math.sin(frame.hurtDir));
    fu.danger.value = frame.danger;
    fu.focus.value = frame.focus;
    fu.fade.value = frame.fade;
    fu.time.value = frame.time;

    // sombra só no passe de cor (o de normais não precisa dela) e só quando pode ter mudado
    if (frame.shadow !== false) renderer.shadowMap.needsUpdate = true;
    renderer.setRenderTarget(this.scene);
    {
      // quem só tem silhueta (a besta na mão) fica fora da cor: o que se vê por dentro dela é o mundo
      // (só de dia: de noite e na cripta só o contorno era um fiapo, e a brasa do virote sumia junto)
      const mask = camera.layers.mask;
      const out = frame.day > HELD_OUT_DAY;
      pu.heldOut.value = out ? 1 : 0;
      if (out) camera.layers.disable(SILHOUETTE_LAYER);
      renderer.render(scene, camera);
      camera.layers.mask = mask;
    }
    this.onPass?.("cor");

    {
      const background = scene.background;
      const fog = scene.fog;
      const layers = camera.layers.mask;
      const autoClear = renderer.autoClear;
      const clearAlpha = renderer.getClearAlpha();
      renderer.getClearColor(this.clearColor);
      scene.background = null;
      scene.fog = null;
      // cada malha troca de material neste passe: o de normais, o chapado (só silhueta) ou o
      // `userData.geoMaterial` dela (quem balança com o vento precisa balançar aqui também)
      this.meshes.length = 0;
      this.stash.length = 0;
      this.figures = 0;
      this.hidden.length = 0;
      scene.traverseVisible(this.collect);
      for (const o of this.hidden) o.visible = false;
      camera.layers.set(0);
      renderer.setRenderTarget(this.geo);
      renderer.setClearColor(0x000000, 1);
      renderer.render(scene, camera);
      // por cima, quem só tem silhueta: mesma profundidade, normal chapada
      camera.layers.set(SILHOUETTE_LAYER);
      renderer.autoClear = false;
      renderer.render(this.silhouetteRoot ?? scene, camera);
      renderer.autoClear = autoClear;
      camera.layers.mask = layers;
      renderer.setClearColor(this.clearColor, clearAlpha);
      for (let i = 0; i < this.meshes.length; i++) this.meshes[i].material = this.stash[i];
      for (const o of this.hidden) o.visible = true;
      scene.background = background;
      scene.fog = fog;
    }
    this.onPass?.("geometria");

    this.counterchange(renderer);
    this.onPass?.("contratroca");
    this.pass(renderer, this.prepMat, this.prep);
    this.onPass?.("prep");
    this.pass(renderer, this.matchMat, this.cells);
    this.onPass?.("match");
    if (this.mergeOn) this.merge(renderer, this.cells.texture, this.cells, this.cells2);
    this.onPass?.("merge");
    // (o MERGE termina em `cells`; o acento decidido por célula vai pra `cells2`, que é o que o FINAL lê)
    this.pass(renderer, this.accentMat, this.cells2);
    this.pass(renderer, this.finalMat, null);
    this.onPass?.("final");
  }
}
