/**
 * Os faróis de mata: uma peça alta no miolo de cada mancha de mata densa, mais alta que a copa, de silhueta própria
 * (árvore morta descascada, totem de caveiras de lobo, fogo de caçador com fumaça). Cada um fica no pé de um marco
 * (`WAYMARKS`, campo `beacon`). Aqui só os dados; o desenho mora em `render/world/beacons.ts`, e a medida do que se
 * vê (`density.ts`) lê `beaconSign`. Puro: nada de three.
 */
import type { Sign } from "./signReach";

export type BeaconKind = "arvore" | "totem" | "fogo";

/**
 * A copa mais alta da mata: o pinheiro alto tem ~14 m e escala até 1,25 (`scatter.ts`), ou seja ~17,5 m. O farol tem
 * de passar disso pra se ver por cima.
 */
export const CANOPY_TOP = 17.5;

/**
 * Topo (m acima do chão) e alcance (m) de cada farol. O alcance é a distância em que a silhueta ainda ocupa 4 colunas
 * de tela (1 coluna ≈ 0,016·d m, então a largura W dá d = W / 0,064, em dezenas de metros): copa da árvore morta de
 * ~3 m → 40 m; cacho de caveiras do totem de ~2,2 m → 30 m; a pluma de fumaça de ~6 m → 90 m. Era 2 colunas e
 * 100/70/200 m, e o print do cenário a 40 e a 70 m mostrou que 2 colunas é um cisco de 2 × 2 células: a mesma régua
 * dos miúdos (3 colunas a 25 m não chamavam) vale aqui.
 * Como passam da copa, vêem-se por cima da mata de quem está FORA dela; de dentro, as copas em volta tapam o raio
 * enquanto ele está baixo (`CANOPY_BLOCK` em `signReach.ts`): vale a mesma regra dos 12 m de mata de todo sinal.
 */
export const BEACON: Readonly<Record<BeaconKind, { top: number; range: number }>> = {
  arvore: { top: 20, range: 40 },
  totem: { top: 18, range: 30 },
  fogo: { top: 20, range: 90 },
};

/** O sinal de um farol, pra medida do que se vê. */
export const beaconSign = (x: number, z: number, kind: BeaconKind): Sign => ({ x, z, type: "farol", ...BEACON[kind] });
