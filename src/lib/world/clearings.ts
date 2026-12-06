/**
 * Clareiras de leitura: faixas (cápsulas) em que o espalhador não põe árvore alta. Servem às peças de cenário que o
 * print mostrou sumindo entre pinheiros: a forca de perfil a 35 m (a copa cobria o braço) e a trave do totem a 30 m
 * de dentro da mata (só a brasa aparecia). A faixa corre do pé da peça até a beira aberta, na direção de onde se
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
