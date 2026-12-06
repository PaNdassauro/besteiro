/**
 * Miúdos: achados pequenos que tapam os vazios da medida de densidade (`src/lib/density.ts`), principalmente o
 * miolo das matas. Cada um tem um objeto no chão e uma interação única (E) que paga pouco. Posições fixas em
 * dados, geradas por `tools/miudos.ts` (preenchimento guloso: o ponto pisável mais longe de qualquer coisa que
 * paga); `minor.test.ts` confere que seguem em chão seco, alcançável e livre. Nada aqui lê o mundo: `world()`
 * depende dos sites, e os sites (`sites.ts`) desenham os miúdos a partir daqui.
 */
import type { StructureKind } from "./types";

export type MinorKind = "aljava" | "erva" | "alforje" | "pedra" | "toca" | "laco" | "marca" | "jirau" | "colmeia" | "ossada";

/**
 * Os três tipos de MATA (rodada 14): objetos de verdade, não bandeirinhas. O desenho do sinal É a coisa (um jirau, uma árvore
 * oca, uma ossada), então não some quando se usa (`MINOR_PERMANENT`), e a coisa barra o passo (`MINOR_BODY`). Moram ao pé de uma
 * trilha de caçador que já existe (`MINOR_BESIDE_TRAIL`): não pedem trilha de borda, que estouraria o teto de metros.
 */
export const MINOR_PERMANENT: ReadonlySet<MinorKind> = new Set<MinorKind>(["jirau", "colmeia", "ossada"]);
export const MINOR_BESIDE_TRAIL: ReadonlySet<MinorKind> = MINOR_PERMANENT;
/** Quanto o corpo do tipo barra (raio do círculo no chão, m); sem entrada: se pisa. */
export const MINOR_BODY: Readonly<Partial<Record<MinorKind, number>>> = { jirau: 1.2, colmeia: 0.8 };

/** A ordem em que o gerador reparte os tipos (a cada 11 miúdos: 4 tocas, 3 aljavas, 2 pedras, 1 alforje e 1 erva; o que rende ouro ou frasco é raro de propósito, ver `economy.test.ts`). */
export const MINOR_CYCLE: readonly MinorKind[] = ["aljava", "toca", "pedra", "alforje", "toca", "aljava", "erva", "pedra", "toca", "toca", "aljava"];

export type Minor = { id: number; kind: MinorKind; x: number; z: number };

/** Raio (m) em volta do miúdo em que a tecla de interagir o alcança. */
export const MINOR_REACH = 2.2;

/** A peça que desenha cada tipo (e o tamanho dela): as que já existem, e três pequenas só deles. */
export const MINOR_PIECE: Readonly<Record<MinorKind, { piece: StructureKind; w: number; d: number; h: number }>> = {
  aljava: { piece: "crates", w: 1.4, d: 1.4, h: 1 },
  erva: { piece: "herb", w: 1, d: 1, h: 0.6 },
  alforje: { piece: "bones", w: 1.3, d: 2.6, h: 0.4 },
  pedra: { piece: "standingStone", w: 1.1, d: 0.8, h: 1.8 },
  toca: { piece: "den", w: 2.2, d: 2.2, h: 0.9 },
  // laço de caçador: a trave do varal, pequena, com as tiras de couro (a corda e o laço estão no sinal)
  laco: { piece: "rack", w: 1.8, d: 1, h: 1.5 },
  // marca de batedor: o montinho de pedras empilhadas, ~1,2 m
  marca: { piece: "cairn", w: 1.1, d: 1.1, h: 1.2 },
  // as três de mata: a peça do chão é só o pé da coisa (o resto é o sinal, que fica)
  jirau: { piece: "cairn", w: 1.2, d: 1.2, h: 0.6 }, // pedras de lastro no pé de uma das pernas
  colmeia: { piece: "herb", w: 1.4, d: 1.4, h: 0.5 }, // samambaia nas raízes da árvore oca
  ossada: { piece: "bones", w: 1.6, d: 2.8, h: 0.4 }, // as costelas no chão
};

/**
 * Até onde (m) o sinal de um miúdo se lê num quadro parado. Medido em print a 12, 16, 20 e 25 m: a 25 m o pano tem
 * 3 colunas de largura e é mais uma mancha entre os arbustos; a 12 m já se distingue. Os 24–32 m que estavam aqui
 * eram o que se queria, não o que se via, e inflavam a medida "o que se vê de onde estou".
 */
export const MINOR_READ = 12;

/**
 * O sinal que cada tipo levanta acima do mato, pra se achar de vista e não de tropeço: `top` é a altura (m acima
 * do chão) e `range` de quão longe ele se lê (m, `MINOR_READ`). O desenho mora em `render/world/findSigns.ts`; a
 * medida "o que se vê de onde estou" (`density.ts`) usa os mesmos números. Miúdo é achado de perto: quem chama de
 * longe são lugar, achado e marco.
 */
export const MINOR_SIGN: Readonly<Record<MinorKind, { top: number; range: number }>> = {
  aljava: { top: 3.4, range: MINOR_READ }, // vara com flâmula
  alforje: { top: 3, range: MINOR_READ }, // forquilha com o saco pendurado
  erva: { top: 2.1, range: MINOR_READ }, // leque de lâminas escuras e claras
  pedra: { top: 2.6, range: MINOR_READ }, // a pedra com um pano amarrado
  toca: { top: 2.8, range: MINOR_READ }, // estaca em T com ossos
  laco: { top: 2.7, range: MINOR_READ }, // arco de vara com a corda e a laçada no chão
  marca: { top: 2.6, range: MINOR_READ }, // poste com travessa e três tiras de pano
  jirau: { top: 3.9, range: MINOR_READ }, // plataforma de caçador em quatro pernas, com a escada
  colmeia: { top: 4.4, range: MINOR_READ }, // tronco oco quebrado no alto, com a colmeia clara pendurada
  ossada: { top: 2.9, range: MINOR_READ }, // crânio de alce com a galhada aberta, e as costelas
};

/** O que o aviso do HUD chama cada tipo. */
export const MINOR_LABEL: Readonly<Record<MinorKind, string>> = {
  aljava: "revirar a aljava esquecida",
  erva: "colher a erva de frasco",
  alforje: "abrir o alforje do viajante",
  pedra: "ler a pedra riscada",
  toca: "espiar a toca",
  laco: "examinar o laço de caçador",
  marca: "ler a marca do batedor",
  jirau: "subir no jirau e olhar em volta",
  colmeia: "tirar o mel da árvore oca",
  ossada: "examinar a ossada do alce",
};

const DATA: readonly (readonly [MinorKind, number, number])[] = [
  ["aljava", -60.2, -9],
  ["toca", 40, -90],
  ["pedra", -206.1, -88.6],
  ["alforje", -106.5, -230.4],
  ["toca", 268.3, -87.2],
  ["aljava", -123.6, -121.7],
  ["erva", 80, 70],
  ["pedra", 10, -30],
  ["toca", 30, 210],
  ["toca", -174.6, -232.3],
  ["aljava", -104.1, 266.6],
  ["aljava", -231.5, -158.7],
  ["toca", -267, 78.9],
  ["pedra", 121.6, 79.8], // no pé de "Forca do Juiz Cego" (`scenery.ts`)
  ["alforje", 268.2, 107.7],
  ["toca", 98.2, -270],
  ["aljava", -180, 120],
  ["erva", -103.6, 198.3],
  ["pedra", -234, 12.5], // no pé de "Forca Sem Corda" (`scenery.ts`)
  ["toca", 283.4, 27.5],
  ["toca", -42, 80.3],
  ["aljava", 40.8, -149.4],
  ["aljava", 230, -210],
  ["toca", -109.8, 119],
  ["pedra", 44.1, 78.6], // no pé de "Cruzeiro da Viúva" (`scenery.ts`)
  ["alforje", -100.8, -70.6],
  ["toca", -273, 193.8],
  ["aljava", -230, -220],
  ["erva", -290, -70],
  ["pedra", 195.9, 199],
  ["toca", -90.7, -276.1],
  ["toca", 180, -40],
  ["aljava", 198.6, -269.1],
  ["aljava", -14.1, 266.6],
  ["toca", -89, -184.8],
  ["pedra", -200, 230],
  ["alforje", 90, -80],
  ["toca", -6.5, 188], // no pé de "Moinho da Estiagem" (`scenery.ts`)
  ["aljava", 140.3, 242],
  ["erva", 0.2, -121],
  ["pedra", 30, -210],
  ["toca", -183.6, -131.7],
  ["toca", 267, -190],
  ["aljava", 219.8, -69],
  ["aljava", -150, 80],
  ["toca", -50, -210],
  ["pedra", 120, -180],
  ["alforje", 253.2, 198.2],
  ["toca", -269, 156.9],
  ["aljava", -61.5, 42.6],
  ["erva", -249.2, -89.4],
  ["pedra", 49.6, -269],
  ["toca", 210, -170],
  ["toca", 163.1, 136.1],
  ["aljava", -19.2, 10.6],
  ["aljava", 60, -50],
  ["toca", 230, -110],
  ["pedra", -189, 262.1],
  ["alforje", -80, -110],
  ["toca", -110, -30],
  ["aljava", -160.2, -89],
  ["erva", -30, -40],
  ["pedra", -10, -220],
  ["toca", 0, -70],
  ["toca", 50, 30],
  ["aljava", 70, 110],
  ["aljava", 128.5, -88.7],
  ["toca", 268.5, 144],
  ["pedra", 281.1, 68.8],
  ["alforje", -178, -274.3],
  ["toca", 130, -220],
  ["aljava", -230, 0],
  ["erva", -170.2, 201],
  ["pedra", -41.2, -114.5], // no pé de "Cruzeiro dos Três Dias" (`scenery.ts`)
  ["toca", -60, 200],
  ["toca", -60.8, 265.1],
  ["aljava", 190, -230],
  // acrescentados depois (ids 77 a 91) por `tools/miudos.ts --mais 15`, mirando a medida "o que se vê" (sem aljava: o teto de virotes, ver `economy.test.ts`)
  ["pedra", 92, 200],
  ["toca", 132, 116],
  ["pedra", -184, 16],
  ["alforje", -44, -128],
  ["toca", -8, 176],
  ["pedra", -16, 100],
  ["erva", -200, -48],
  ["pedra", 220, 84],
  ["toca", 100, 264],
  ["toca", -244.5, -82.4], // no pé de "Moinho do Moleiro Surdo" (`scenery.ts`)
  ["toca", 180, -140],
  ["pedra", 240, 4],
  ["toca", -76, -236],
  ["pedra", -56, -68],
  ["alforje", 4, 256],
  // ids 92 a 97: mais seis, sem aljava, nos pontos em aberto que o mato e o relevo escondiam (a medida `nothingOpen`)
  ["toca", -186, -110],
  ["pedra", -126, -152],
  ["alforje", -272, -160],
  ["pedra", -260, -232],
  ["alforje", -260, 118],
  ["toca", -92, 178],
  // ids 98 a 127: trinta miúdos só de pedra riscada e alforje (nada de ouro, frasco nem virote: `economy.test.ts` está no limite),
  // nos buracos que a medida "o que se vê" ainda tinha, sem contar as trilhas, e em aberto (`tools/miudos.ts --sem-trilha 30`)
  ["alforje", -176, -60],
  ["pedra", -76, -260],
  ["alforje", -40, 104],
  ["alforje", -160, 16],
  ["alforje", 132, 132],
  ["pedra", -80, -224],
  ["alforje", -103.5, 148],
  ["alforje", -212.5, -217.5],
  ["alforje", 156, -40],
  ["pedra", 20, -164],
  ["pedra", -196, 20],
  ["pedra", -80, 200],
  ["alforje", 160, -75],
  ["pedra", -140, -76],
  ["alforje", 20, 268],
  ["pedra", -232, 40],
  ["pedra", -100, 160],
  ["pedra", -40, 44],
  ["pedra", 196, -80],
  ["pedra", -60, -164],
  ["pedra", 220, -24],
  ["pedra", 260, -64],
  ["pedra", -120, -56],
  ["pedra", -160, -4],
  ["pedra", -24, -200],
  ["pedra", 0, -196],
  ["alforje", 200, 144],
  ["pedra", -44, 120],
  ["pedra", 0, 92],
  ["pedra", -180, 36],
  // ids 128 a 143: dezesseis miúdos de mata, nos maiores vazios que a medida "o que se vê" ainda tem SEM contar as trilhas
  // (`tools/miudos.ts --sem-trilha 24 --peso-b 3`). Seis laços de caçador e seis marcas de batedor (tipos novos), duas pedras
  // riscadas e dois alforjes: só XP, nota e pista, nada de ouro, frasco nem virote (`economy.test.ts` está no limite).
  ["laco", 160, -4],
  ["marca", -252, 180],
  ["laco", -140, -24],
  ["marca", 136, -60],
  ["pedra", -116, -80],
  ["laco", -80, 108],
  ["marca", -80, 252],
  ["alforje", -60, -184],
  ["laco", -40, 20],
  ["marca", -12, -140],
  ["laco", 44, 260],
  ["marca", 180, 148],
  ["alforje", -236, 200],
  ["pedra", -176, -40],
  ["laco", -28, 76],
  ["marca", 64, -260],
  // ids 144 a 161: dezoito miúdos USÁVEIS de mata (rodada 14), seis jiraus, seis árvores ocas e seis ossadas, ao pé de uma trilha de
  // caçador que já existe (a 3,4 a 6 m do eixo: `MINOR_BESIDE_TRAIL`), nos vazios que a medida SEM trilhas ainda tem (`tools/miudos.ts --mata 18t,40`)
  ["jirau", -270, -144],
  ["colmeia", -270, 218],
  ["ossada", -214, -260],
  ["jirau", -206, -20],
  ["colmeia", -164, -30],
  ["ossada", -130, -44],
  ["jirau", -86, -80],
  ["colmeia", -66, 94],
  ["ossada", -62, -240],
  ["jirau", -34, -180],
  ["colmeia", 10, -156],
  ["ossada", 18, -180],
  ["jirau", 24, 250],
  ["colmeia", 146, -30],
  ["ossada", 160, 124],
  ["jirau", 170, 14],
  ["colmeia", 182, -10],
  ["ossada", 240, -82],
  // ids 162 a 211: cinquenta achados da rodada 15, postos pelo corte "só o que paga ou tem nome" (sem trilhas e sem as coisas de mata que só se
  // veem, `payingSigns` em `density.ts`): 17 árvores ocas e 17 ossadas, de pé e a 3,4 a 6,2 m do eixo de uma trilha que já existe (nenhum metro de trilha
  // novo: `MINOR_BESIDE_TRAIL`); 9 tocas de ninho (só XP: ficam nos ids em que `tocaOutcome` dá ninho, 169 a 203) e 7 alforjes (nota, XP e pista),
  // em chão que não é mata densa (sem trilha de borda). Nada de ouro, frasco nem virote: `economy.test.ts` está no limite.
  ["colmeia", -50, 65],
  ["ossada", 221, -6],
  ["colmeia", 219, -86],
  ["ossada", 256, 170],
  ["colmeia", -40, -232],
  ["ossada", -26, -249],
  ["colmeia", -58, -53],
  ["toca", 221, -253],
  ["ossada", 38, -184],
  ["toca", -147, -133],
  ["toca", -145, -110],
  ["colmeia", -202, -259],
  ["toca", 200, 163],
  ["toca", 110, 124],
  ["toca", -202, -60],
  ["ossada", -118, -97],
  ["colmeia", -70, -208],
  ["ossada", -55, 29],
  ["toca", -94, -245],
  ["colmeia", -31, -164],
  ["toca", -242, 60],
  ["ossada", 69, 263],
  ["colmeia", 140, -84],
  ["ossada", 144, -9],
  ["colmeia", 167, -19],
  ["ossada", 218, -51],
  ["colmeia", 238, -100],
  ["ossada", -215, 30],
  ["colmeia", 124, -49],
  ["ossada", 149, 129],
  ["colmeia", -237, 188],
  ["ossada", 34, 269],
  ["colmeia", 16, -138],
  ["ossada", -40, 0],
  ["colmeia", -97, 119],
  ["ossada", 86, 260],
  ["colmeia", -224, -250],
  ["ossada", -128, -28],
  ["colmeia", -106, -108],
  ["ossada", -105, -86],
  ["colmeia", -101, 131],
  ["toca", -91, 195],
  ["ossada", -76, -69],
  ["alforje", -68, -269],
  ["alforje", -260, -155],
  ["alforje", -61, -84],
  ["alforje", 178, 30],
  ["alforje", 100, -256],
  ["alforje", 204, -250],
  ["alforje", -95, -225],
  // ids 212 a 242: trinta e um achados da rodada 16, postos pelos cegos da régua SEM o cume (a régua honesta: o portal lê a 36 m, não a 60) e no corte
  // "só o que paga ou tem nome": 6 jiraus (cada um aponta um achado e diz o rumo), 6 árvores ocas, 6 ossadas (cada uma aponta o achado ou lugar por descobrir mais
  // perto, a 40 a 150 m), 9 tocas de ninho e 4 alforjes (cada um com um alvo que nenhum outro alforje tem). As quatro primeiras categorias moram ao pé de uma trilha que já
  // existe (3,2 a 6,5 m do eixo); tocas e alforjes, em chão que não é mata densa. Nada de ouro, frasco, virote nem cura: só XP, nota e pista.
  ["toca", -140, -214],
  ["alforje", -208, -128],
  ["alforje", -250, -248],
  ["jirau", -220, -266],
  ["alforje", -204, -148],
  ["colmeia", -186, -272],
  ["alforje", -178, -84],
  ["jirau", -250, 188],
  ["toca", -168, -112],
  ["jirau", 150, -66],
  ["colmeia", -204, -224],
  ["jirau", -170, -74],
  ["toca", -174, -130],
  ["colmeia", -132, -116],
  ["toca", -164, -226],
  ["toca", -124, -184],
  ["toca", -228, -194],
  ["ossada", -72, -200],
  ["ossada", -70, -254],
  ["colmeia", -70, 82],
  ["toca", -224, -140],
  ["colmeia", -46, -192],
  ["jirau", -42, 30],
  ["colmeia", -24, -158],
  ["ossada", 110, 260],
  ["ossada", 174, -58],
  ["jirau", 216, 36],
  ["ossada", 234, -10],
  ["toca", -126, -192],
  ["ossada", 264, -110],
  ["toca", -88, -220],
];

let cache: Minor[] | null = null;

/** Os miúdos do vale, sempre os mesmos e na mesma ordem (o `id` é o índice). */
export function minors(): Minor[] {
  if (cache) return cache;
  cache = DATA.map(([kind, x, z], id) => ({ id, kind, x, z }));
  return cache;
}
