/**
 * Cenário alto em campo aberto: seis peças de silhueta fina que se leem de longe (moinho quebrado, forca vazia,
 * cruzeiro de pedra), duas de cada, cada uma com nome próprio e com um miúdo que já existia no pé. Elas existem pra
 * a medida "o que se vê de onde estou" (`density.ts`) não ter só marcos de inscrição iguais como sinal de longe:
 * dados puros aqui, malha em `render/world/scenery.ts`. Nada aqui lê o mundo (o espalhador, `scatter.ts`, é que se
 * afasta delas, por `sceneryDist`); a posição vem de `tools/cenario.ts` (a busca que mais ajuda a medida) e
 * `scenery.test.ts` confere que cada uma está em chão seco, em campo aberto e com o miúdo ao pé.
 */
import type { Sign } from "./signReach";

export type SceneryKind = "moinho" | "forca" | "cruzeiro";

/**
 * Por tipo: `top` é a altura (m acima do chão) e `width` o ponto mais largo da silhueta (m). A malha respeita os dois
 * (`scenery.test.ts` mede). `mass` é a largura do CORPO CHEIO, a que entra na conta do alcance: pá de moinho e braço
 * de forca são finos e não seguram 4 colunas (em print, o moinho a 97 m sumia entre pinheiros e a forca a 37 m era um
 * emaranhado: o moinho conta a torre de 4 m, o cruzeiro os braços, e a forca, redesenhada em Γ de peças grossas, 2,6 m: a largura real é 4,8 m, mas o print só a provou a 45 m, então o alcance fica em 40), o cruzeiro os braços de 3 × 0,6 m). `foot` é o tipo de miúdo que mora ao pé: a pedra riscada no cruzeiro e na forca (nomes
 * raspados no poste), a toca nos escombros do moinho.
 */
export const SCENERY_KIND: Readonly<Record<SceneryKind, { top: number; width: number; mass: number; label: string; foot: "pedra" | "toca" }>> = {
  moinho: { top: 14.6, width: 8, mass: 4, label: "moinho quebrado", foot: "toca" }, // torre tronco-cônica (base de 4,2 m) com telhado em cone e quatro pás em X de chapa cheia (2 × 8,4 m, rodada 16): de frente o X tem ~13 m, de lado ~2 m
  forca: { top: 8, width: 4.8, mass: 2.6, label: "forca de gibão", foot: "pedra" }, // Γ: um poste grosso de 8 m, braço de 4 m pra um lado só, mão-francesa curta e a gaiola maciça (1 × 1,6 m) numa corda
  cruzeiro: { top: 6.5, width: 3, mass: 3, label: "cruzeiro de pedra", foot: "pedra" }, // cruz latina: fuste de 0,7 m, braços de 3 m × 0,6 m a 2/3 da altura, três degraus de 3,5 m
};

/**
 * Quantos metros de largura a silhueta precisa ter por metro de distância pra se ler: 4 colunas do quadro (1 coluna
 * ~ 0,016·d m), então `alcance = largura / 0,064`. Com 2 colunas (a primeira conta) o alcance dava 70 a 100 m, e o
 * print a 40 e a 70 m não sustentou: a 70 m a peça é um cisco de 2 × 2 células (a mesma lição dos miúdos, que com 3
 * colunas a 25 m não chamavam).
 */
export const SCENERY_COLUMN = 0.064;
/** Teto do alcance: além disso a forma é só um traço, mesmo larga. */
export const SCENERY_RANGE_MAX = 100;

/** Alcance (m) de uma silhueta de `width` m: a distância em que ela ainda tem 4 colunas, em dezenas de metros, até `SCENERY_RANGE_MAX`. */
export const sceneryRange = (width: number): number => Math.min(SCENERY_RANGE_MAX, Math.floor(width / SCENERY_COLUMN / 10) * 10);

export type Scenery = {
  kind: SceneryKind;
  /** nome próprio da peça (o do mapa e do aviso) */
  name: string;
  x: number;
  z: number;
  /** rumo da peça (rad), pra não ficarem todas viradas igual */
  yaw: number;
  /** id (em `minors()`) do miúdo que mora ao pé dela */
  minor: number;
};

export const SCENERY: readonly Scenery[] = [
  { kind: "cruzeiro", name: "Cruzeiro da Viúva", x: 46, z: 76, yaw: 0.4, minor: 24 },
  { kind: "cruzeiro", name: "Cruzeiro dos Três Dias", x: -44, z: -116, yaw: 2.1, minor: 73 },
  // forca: o braço corre no eixo x local; `yaw` põe o braço de perfil pro eixo de onde mais se chega (a estrada, ver `scenery.test.ts`)
  { kind: "forca", name: "Forca Sem Corda", x: -236, z: 10, yaw: 0.4, minor: 18 },
  { kind: "forca", name: "Forca do Juiz Cego", x: 124, z: 82, yaw: -1.54, minor: 13 },
  { kind: "moinho", name: "Moinho do Moleiro Surdo", x: -248, z: -80, yaw: 0.3, minor: 86 },
  { kind: "moinho", name: "Moinho da Estiagem", x: -8, z: 184, yaw: 2.6, minor: 37 },
];

/** Raio (m) em volta da peça em que o espalhador não põe árvore, moita nem pedra. */
export const SCENERY_CLEAR = 3.4;

/** Distância (m) do ponto à peça de cenário mais perto. */
export function sceneryDist(x: number, z: number): number {
  let d = Infinity;
  for (const s of SCENERY) d = Math.min(d, Math.hypot(s.x - x, s.z - z));
  return d;
}

/** A peça como sinal fixo da medida do que se vê. */
export function scenerySign(s: Scenery): Sign {
  const k = SCENERY_KIND[s.kind];
  return { x: s.x, z: s.z, type: "cenario", top: k.top, range: sceneryRange(k.mass) };
}
