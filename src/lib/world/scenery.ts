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
 * (`scenery.test.ts` mede). `foot` é o tipo de miúdo que mora ao pé: a pedra riscada no cruzeiro e na forca (nomes
 * raspados no poste), a toca nos escombros do moinho.
 */
export const SCENERY_KIND: Readonly<Record<SceneryKind, { top: number; width: number; label: string; foot: "pedra" | "toca" }>> = {
  // na escala de um moinho de verdade: torre de pedra de 9 m e pá inteira de ~7 m. A largura que conta pro alcance é a
  // do CORPO (torre de 5,6 m na base e 3,8 m no topo): a pá é uma vara de 30 cm, que a 70 m não enche um quinto de coluna
  moinho: { top: 12, width: 4.7, label: "moinho quebrado", foot: "toca" },
  forca: { top: 6.2, width: 3, label: "forca vazia", foot: "pedra" }, // dois postos e a trave de 3 m, a corda solta
  cruzeiro: { top: 6.5, width: 2.4, label: "cruzeiro de pedra", foot: "pedra" }, // fuste alto e braços de 2,4 m sobre três degraus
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
  { kind: "forca", name: "Forca Sem Corda", x: -236, z: 10, yaw: 1.2, minor: 18 },
  { kind: "forca", name: "Forca do Juiz Cego", x: 124, z: 82, yaw: -0.7, minor: 13 },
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
  return { x: s.x, z: s.z, type: "cenario", top: k.top, range: sceneryRange(k.width) };
}
