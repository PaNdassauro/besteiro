/**
 * Clareiras de leitura: faixas (cápsulas) em que o espalhador não põe árvore alta. Servem às peças de cenário que o
 * print mostrou sumindo entre pinheiros: a forca de perfil a 35 m (a copa cobria o braço), a trave do totem a 30 m
 * de dentro da mata (só a brasa aparecia) e o moinho a 60 m. A faixa corre do pé da peça até a beira aberta, na direção de onde se
 * chega, e a peça ganha ainda um círculo limpo em volta. Mato rasteiro (capim, samambaia, flor) segue nascendo.
 * Só mexe no que nasce: a medida do que se vê usa a máscara de mata, que não muda.
 */
import type { PropKind } from "./types";

export type Clearing = {
  readonly name: string;
  readonly x: number;
  readonly z: number;
  /** Rumo da faixa (rad, atan2(z, x)) e comprimento (m). */
  readonly bearing: number;
  readonly length: number;
  /** Meia-largura da faixa (m) e raio do círculo em volta do pé da peça (m). */
  readonly half: number;
  readonly round: number;
};

const DEG = Math.PI / 180;

export const CLEARINGS: readonly Clearing[] = [
  // forca de (-236, 10): chega-se pelo sul
  { name: "forca sem corda", x: -236, z: 10, bearing: 80 * DEG, length: 40, half: 5.5, round: 8 },
  // totens: a beira aberta fica a ~20 m a sudoeste do primeiro e a oeste-sudoeste do segundo
  { name: "totem do norte", x: 64, z: 240, bearing: 240 * DEG, length: 34, half: 5, round: 9 },
  { name: "totem do oeste", x: -100, z: 224, bearing: 195 * DEG, length: 34, half: 5, round: 9 },
  // Corredores de DENTRO da mata (rodada 15): a faixa da beira só serve a quem vem de fora; de dentro da mata densa, a 20 m ou mais, a
  // copa tapava a trave (a linha do olho, a 1,7 m, ainda passa dentro de um pinheiro de 9 a 17 m). Mais rumos por totem: o norte tem o da
  // beira (240°) e dois novos, o oeste três novos (bearing = atan2(z, x): 0° é leste, 90° é sul). Escolhidos por busca em rumos de 5°: chão
  // seco, encosta até ~0,9, mata densa a 20 m ou mais, rumos a 60° ou mais um do outro e o menor número de árvores a tirar. O teste
  // `clearings.sight.test.ts` prova a linha de visão (a 20 e a 23 m de altura, com 2 m de folga de cada lado do eixo); `tools/vista.ts` dá o
  // ponto de vista. Faixa de 6 m (não 5): quem anda 2 m ao lado do eixo ainda vê o topo por cima das copas da orla da faixa.
  { name: "totem do norte, sul-sudoeste", x: 64, z: 240, bearing: 125 * DEG, length: 36, half: 6, round: 9 },
  { name: "totem do norte, oeste", x: 64, z: 240, bearing: 185 * DEG, length: 36, half: 6, round: 9 },
  { name: "totem do oeste, lés-sudeste", x: -100, z: 224, bearing: 30 * DEG, length: 36, half: 6, round: 9 },
  { name: "totem do oeste, nor-noroeste", x: -100, z: 224, bearing: 245 * DEG, length: 36, half: 6, round: 9 },
  { name: "totem do oeste, nor-nordeste", x: -100, z: 224, bearing: 310 * DEG, length: 36, half: 6, round: 9 },
  // moinhos (print 58, rodada 14: "moinho a 60 m" não mostra o moinho): o alcance de leitura é 60 m e a peça só tem as quatro pás de frente (de
  // lado é uma torre de 4 m). Faixa de 66 m na frente da peça, de onde o X se lê inteiro: o do Moleiro Surdo tinha pinheiros de campo no raio do olho
  // em 11 dos 24 rumos a 60 m (de frente, 2 árvores na altura do topo e 4 na do meio); o da Estiagem já abria de frente, a faixa só garante. O rumo da frente é
  // atan2(z, x) do vetor (sen yaw, cos yaw) da peça (`scenery.ts`).
  { name: "moinho do moleiro surdo, de frente", x: -248, z: -80, bearing: Math.atan2(Math.cos(0.3), Math.sin(0.3)), length: 66, half: 5, round: 8 },
  { name: "moinho da estiagem, de frente", x: -8, z: 184, bearing: Math.atan2(Math.cos(2.6), Math.sin(2.6)), length: 66, half: 5, round: 8 },
];

/** Tipos de peça que a clareira afasta: o que sobe acima do olho. O rasteiro fica. */
const TALL: ReadonlySet<PropKind> = new Set<PropKind>(["pine", "pineTall", "birch", "deadTree", "boulder", "stump", "log"]);

/** Distância (m) do ponto à clareira mais perto, menos a meia-largura: negativa = dentro. */
export function clearingDist(x: number, z: number): number {
  let d = Infinity;
  for (const c of CLEARINGS) {
    const ux = Math.cos(c.bearing);
    const uz = Math.sin(c.bearing);
    const t = Math.min(c.length, Math.max(0, (x - c.x) * ux + (z - c.z) * uz));
    const lane = Math.hypot(x - (c.x + ux * t), z - (c.z + uz * t)) - c.half;
    const disc = Math.hypot(x - c.x, z - c.z) - c.round;
    d = Math.min(d, lane, disc);
  }
  return d;
}

/** O espalhador deve pular este tipo neste ponto? */
export function clearedAt(kind: PropKind, x: number, z: number): boolean {
  return TALL.has(kind) && clearingDist(x, z) < 0;
}
