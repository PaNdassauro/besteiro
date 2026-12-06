/**
 * Quanto cada coisa que paga se deixa ver de longe: altura do topo do sinal (m acima do chão) e alcance (m) até
 * onde o olho a distingue. `visibleReport` (`density.ts`) mede o vale com isto e uma linha de visão. Os miúdos têm
 * os deles em `MINOR_SIGN` (`minor.ts`); aqui o resto. Puro: nada de three.
 */
import { sample, field, type Field } from "./field";
import type { Find, FindKind } from "./finds";

export type Sign = {
  x: number;
  z: number;
  /** topo, m acima do chão do pé do sinal */
  top: number;
  /** alcance, m */
  range: number;
  type: string;
};

/** Altura dos olhos do besteiro acima do chão. */
export const EYE = 1.7;
/** Passo (m) da amostra do relevo ao longo do raio. */
export const RAY_STEP = 2;
/**
 * Quanto de mata densa (m) o raio atravessa antes de o sinal se perder: 12 m, do print da mata fechada a 11 h, onde a
 * 25 m já não se via nada. Um modelo, não árvore por árvore.
 */
export const FOREST_MAX = 12;
/** O valor otimista de antes (25 m), só pra comparar na impressão de `tools/densidade.ts`. */
export const FOREST_MAX_OLD = 25;
/** Mata "densa" é onde a máscara de floresta passa disto. */
export const FOREST_DENSE = 0.5;

/**
 * Topo (m) de cada tipo de achado: cópia de `SIGN_MIN_TOP` em `render/world/findSigns.ts` (que o teste de lá trava).
 * Se subir lá, suba aqui.
 */
export const FIND_TOP: Readonly<Record<FindKind, number>> = {
  eremita: 8,
  mirante: 11,
  carroca: 8,
  ruina: 6,
  bote: 6.5,
  altar: 8,
  cova: 3.5,
  esconderijo: 3,
};

export const FIND_RANGE = 60;
/** Alcance de quem solta fumaça ou tem mastro alto (de 10 m pra cima). */
export const FIND_RANGE_TALL = 200;
const TALL_MAST = 10;

/** A cabana do eremita que promete fumaça (cópia de `promisesSmoke` em `findSigns.ts`). */
const promisesSmoke = (f: Pick<Find, "kind" | "hint">): boolean => f.kind === "eremita" && /fuma[çc]a|chamin[ée]/i.test(f.hint);

export function findSign(f: Find): Sign {
  const top = FIND_TOP[f.kind];
  return { x: f.x, z: f.z, top, range: promisesSmoke(f) || top >= TALL_MAST ? FIND_RANGE_TALL : FIND_RANGE, type: "achado" };
}

/** Os fixos: marco (poste de 6,5 m), lugar (silhueta), santuário, gente e bicho. */
export const FIXED_SIGN = {
  marco: { top: 6.5, range: 70 },
  lugar: { top: 6, range: 150 },
  santuario: { top: 3, range: 50 },
  gente: { top: 1.8, range: 40 },
  bicho: { top: 1.2, range: 35 },
} as const satisfies Record<string, { top: number; range: number }>;

const groundY = (x: number, z: number): number => sample(field().height, x, z);

/**
 * Altura da copa da mata densa pra linha de visada: a mata só tapa o trecho do raio que passa ABAIXO disto. Um
 * farol de 20 m se vê por cima da mata de quem está fora dela (o raio sobe antes de chegar nas árvores), mas não de
 * dentro: ali o raio ainda está baixo e as copas em volta o tapam, como tapam qualquer outro sinal.
 */
export const CANOPY_BLOCK = 12;

/**
 * Onde o espalhador NUNCA põe árvore alta, mesmo com a máscara de mata em ~1: a menos disto (m) da borda de um lugar aplainado ou da
 * estrada (`clear` das regras "pine", "pineTall" e "birch" em `scatter.ts`; o teste de lá trava a cópia). O lago e o largo do Vau têm
 * máscara alta e nenhuma árvore: sem isto o raio "atravessava mata" por cima d'água.
 */
export const TREE_CLEAR = 4;

/**
 * E da água: a árvore que mais se aproxima dela é a bétula, que nasce a partir de 3 m (o pinheiro pede 4 e o pinheiro alto 5). Era 4
 * (a regra do pinheiro) e a régua negava mata onde a bétula existe (rodada 16, o teste de `density.test.ts` confere pinheiro, pinheiro alto e bétula).
 */
export const TREE_WATER_CLEAR = 3;

/** O raio passa por mata densa de verdade em (x, z)? Máscara alta E chão onde alguma árvore alta nasce. */
export function denseTrees(f: Field, x: number, z: number): boolean {
  if (sample(f.forest, x, z) <= FOREST_DENSE) return false;
  return sample(f.water, x, z) >= TREE_WATER_CLEAR && sample(f.place, x, z) >= TREE_CLEAR && sample(f.road, x, z) >= TREE_CLEAR;
}

/**
 * De (x, z) a olho (`EYE` acima do chão) se vê o topo do sinal? (i) dentro do alcance; (ii) o raio do olho ao topo
 * não bate no relevo (amostra a cada `RAY_STEP`); (iii) atravessa no máximo `forestMax` (`FOREST_MAX`) de mata densa
 * por baixo da copa (`CANOPY_BLOCK`). Devolve a distância horizontal se vê, ou null.
 */
export function seen(x: number, z: number, s: Sign, forestMax = FOREST_MAX): number | null {
  const d = Math.hypot(s.x - x, s.z - z);
  if (d > s.range) return null;
  const y0 = groundY(x, z) + EYE;
  const y1 = groundY(s.x, s.z) + s.top;
  const n = Math.max(1, Math.ceil(d / RAY_STEP));
  const f = field();
  let inForest = 0;
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const px = x + (s.x - x) * t;
    const pz = z + (s.z - z) * t;
    const gy = groundY(px, pz);
    const ry = y0 + (y1 - y0) * t;
    if (gy > ry) return null;
    if (ry - gy < CANOPY_BLOCK && denseTrees(f, px, pz)) {
      inForest += d / n;
      if (inForest > forestMax) return null;
    }
  }
  return d;
}
