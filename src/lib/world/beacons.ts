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
 * A largura (m) do corpo CHEIO de cada farol, o que de fato se lê de longe: a malha tem de ter pelo menos isso
 * (`render/world/beacons.test.ts` mede). Árvore morta: leque de galhos grossos de papel claro acima da copa (~9 m de
 * ponta a ponta, mas galho é galho: conta só a metade, 4,5 m, como massa); totem: o vão de 4,6 m do andar de baixo (braços caídos em dois planos, com um aro no topo, rodada 16); fogo: a base da coluna de fumaça, 4,8 m, que afina até ~1,4 m no alto.
 */
export const BEACON_BODY: Readonly<Record<BeaconKind, number>> = { arvore: 4.5, totem: 4.6, fogo: 4.8 };

/**
 * Topo (m acima do chão) e alcance (m) de cada farol. O alcance é a distância em que o corpo cheio ainda ocupa 4
 * colunas de tela (1 coluna ≈ 0,016·d m, então a largura W dá d = W / 0,064, em dezenas de metros): árvore morta de
 * 4,5 m de massa → 70 m; totem de 4,6 m → 70 m na conta, mas o alcance fica em 30 m até se conferir em print (a silhueta é nova); fogo de 4,8 m na base da coluna → 70 m. Brasa e chama NÃO somam
 * alcance: o acento chama a atenção, mas o corpo é o que se lê. Antes eram 40 / 30 / 90 m, de silhuetas que as
 * personas não leram (a árvore, um fiapo claro entre pinheiros; o totem, só um ponto vermelho; o fogo, uma bola
 * preta): o desenho mudou e a largura declarada acompanha o que ficou. Dá pra subir a árvore a 100 m se em print o
 * leque for massa e não galho fino.
 * Como passam da copa, vêem-se por cima da mata de quem está FORA dela; de dentro, as copas em volta tapam o raio
 * enquanto ele está baixo (`CANOPY_BLOCK` em `signReach.ts`): vale a mesma regra dos 12 m de mata de todo sinal.
 */
export const BEACON: Readonly<Record<BeaconKind, { top: number; range: number }>> = {
  arvore: { top: 20, range: 70 },
  totem: { top: 24.2, range: 30 }, // 40 não se sustentou em print (a 30 m só se lia a brasa); o topo subiu pra trave e os chifres passarem da copa (17,5 m); o alcance só sobe depois do print
  fogo: { top: 20, range: 70 },
};

/** O sinal de um farol, pra medida do que se vê. */
export const beaconSign = (x: number, z: number, kind: BeaconKind): Sign => ({ x, z, type: "farol", ...BEACON[kind] });
