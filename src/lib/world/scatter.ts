import { field, groundAt, sample, slopeField } from "./field";
import { HALF } from "./layout";
import { hash2, smoothstep } from "./noise";
import { PEAK, SNOW_LINE } from "./terrain";
import { SCENERY_CLEAR, sceneryDist } from "./scenery";
import { clearedAt } from "./clearings";
import { TRAIL_CLEAR, trailDist } from "./trails";
import type { Prop, PropKind } from "./types";

/** Até onde além do vale jogável ainda nasce mato (só pra paisagem da serra). */
export const SCATTER_EDGE = HALF + 90;

/** O que o espalhador sabe de um ponto, calculado uma vez por amostra. */
export type Spot = {
  x: number;
  z: number;
  h: number;
  slope: number;
  forest: number;
  road: number; // distância à estrada
  water: number; // distância à água (margem do rio ou do lago; negativa dentro)
  place: number; // distância à borda do lugar mais perto (negativa dentro)
  rim: number;
};

type Rule = {
  kind: PropKind;
  cell: number; // lado da célula da grade com tremor
  scale: [number, number];
  /** Probabilidade de nascer ali, 0..1. */
  density: (s: Spot) => number;
  /** Folga mínima de estrada e de lugar. */
  clear: number;
};

const snowy = (s: Spot) => smoothstep(SNOW_LINE - 6, SNOW_LINE + 22, s.h);

/** Regras de cada tipo: a ordem não importa, cada um tem sua grade. */
export const RULES: readonly Rule[] = [
  {
    kind: "pine",
    cell: 4.4,
    scale: [0.85, 1.35], // o menor ainda deixa a saia acima do olho (teste "copa acima do olho")
    clear: 4,
    density: (s) => (s.slope > 1.2 ? 0 : (0.04 + 0.86 * s.forest) * (1 - smoothstep(70, 95, s.h)) * (s.water < 4 ? 0 : 1)),
  },
  {
    kind: "pineTall",
    cell: 8,
    scale: [0.8, 1.25],
    clear: 5,
    density: (s) => (s.slope > 1 ? 0 : 0.5 * s.forest * (1 - snowy(s)) * (s.water < 5 ? 0 : 1)),
  },
  {
    kind: "birch",
    cell: 7,
    scale: [0.75, 1.2],
    clear: 4,
    density: (s) =>
      s.slope > 0.9 || s.water < 3
        ? 0
        : (0.42 * (1 - smoothstep(8, 45, s.water)) + 0.18 * s.forest * (1 - s.forest) * 4) * (1 - snowy(s)),
  },
  {
    kind: "deadTree",
    cell: 11,
    scale: [0.7, 1.3],
    clear: 4,
    density: (s) => 0.02 + 0.3 * smoothstep(50, 75, s.h) * (1 - smoothstep(90, 110, s.h)),
  },
  {
    kind: "rock",
    cell: 5.5,
    scale: [0.5, 1.6],
    clear: 2.5,
    density: (s) => Math.min(0.8, 0.07 + 0.45 * s.slope + 0.3 * s.rim),
  },
  {
    kind: "boulder",
    cell: 15,
    scale: [0.6, 1.8],
    clear: 5,
    density: (s) => Math.min(0.85, 0.07 + 0.35 * s.slope + 0.5 * s.rim),
  },
  {
    kind: "bush",
    cell: 3.8,
    scale: [0.6, 1.4],
    clear: 2.5,
    density: (s) => (0.08 + 0.22 * s.forest + 0.4 * s.forest * (1 - s.forest)) * (1 - snowy(s)) * (s.water < 1 ? 0 : 1),
  },
  {
    kind: "fern",
    cell: 2.6,
    scale: [0.7, 1.5],
    clear: 2,
    density: (s) => 0.5 * s.forest * (1 - snowy(s)) * (s.slope > 1 ? 0 : 1),
  },
  {
    kind: "log",
    cell: 16,
    scale: [0.8, 1.3],
    clear: 4,
    density: (s) => (s.slope > 0.5 ? 0 : 0.3 * s.forest * (1 - snowy(s))),
  },
  {
    kind: "stump",
    cell: 12,
    scale: [0.8, 1.4],
    clear: 2.5,
    density: (s) => (0.18 * s.forest + 0.35 * (1 - smoothstep(10, 60, s.place))) * (1 - snowy(s)),
  },
  {
    kind: "grass",
    cell: 2.1,
    scale: [0.8, 1.7],
    clear: 1.4,
    density: (s) => (s.slope > 0.8 || s.water < 0.5 ? 0 : 0.62 * (1 - 0.8 * s.forest) * (1 - snowy(s))),
  },
  {
    kind: "flowers",
    cell: 4.5,
    scale: [0.8, 1.5],
    clear: 1.5,
    density: (s) => (s.slope > 0.6 || s.water < 1 ? 0 : 0.3 * (1 - s.forest) * (1 - snowy(s))),
  },
  {
    kind: "reeds",
    cell: 2.3,
    scale: [0.7, 1.3],
    clear: 1,
    density: (s) => (s.water > -2.5 && s.water < 2.2 ? 0.75 : 0),
  },
];

export function spotAt(x: number, z: number): Spot {
  const f = field();
  return {
    x,
    z,
    h: groundAt(x, z),
    slope: slopeField(x, z),
    forest: sample(f.forest, x, z),
    road: sample(f.road, x, z),
    water: sample(f.water, x, z),
    place: sample(f.place, x, z),
    rim: sample(f.rim, x, z),
  };
}

/** Distância ao cume (a arena do dragão fica limpa e o caminho até lá, ralo). */
const peakDist = (x: number, z: number): number => Math.hypot(x - PEAK.x, z - PEAK.z);

/**
 * Espalha um tipo pelo mundo inteiro. `keepout(x, z, r)` diz se um ponto está em cima de alguma
 * construção. Determinístico: a grade e o sorteio só dependem do tipo e da célula.
 */
export function scatterKind(rule: Rule, seed: number, keepout: (x: number, z: number, r: number) => boolean): Prop[] {
  const out: Prop[] = [];
  const n = Math.ceil(SCATTER_EDGE / rule.cell);
  for (let ix = -n; ix < n; ix++) {
    for (let iz = -n; iz < n; iz++) {
      const r0 = hash2(ix, iz, seed);
      const x = (ix + 0.1 + 0.8 * hash2(ix, iz, seed + 1)) * rule.cell;
      const z = (iz + 0.1 + 0.8 * hash2(ix, iz, seed + 2)) * rule.cell;
      // cortes baratos antes de avaliar o relevo
      if (Math.abs(x) > SCATTER_EDGE || Math.abs(z) > SCATTER_EDGE) continue;
      if (r0 > 0.92) continue;
      if (peakDist(x, z) < 46) continue;
      const s = spotAt(x, z);
      if (s.road < rule.clear || s.place < rule.clear) continue;
      // trilha pisada na mata: nada nasce em cima dela
      if (trailDist(x, z) < TRAIL_CLEAR) continue;
      if (sceneryDist(x, z) < SCENERY_CLEAR) continue;
      if (clearedAt(rule.kind, x, z)) continue; // clareira de leitura da forca e dos totens
      if (rule.kind !== "reeds" && s.water < 0) continue;
      if (r0 >= rule.density(s)) continue;
      const k = hash2(ix, iz, seed + 3);
      const sc = rule.scale[0] + (rule.scale[1] - rule.scale[0]) * k * k;
      if (keepout(x, z, rule.cell * 0.3 + sc)) continue;
      out.push({ kind: rule.kind, x, y: s.h, z, rot: hash2(ix, iz, seed + 4) * Math.PI * 2, s: sc });
    }
  }
  return out;
}

/** Variante de forma de uma planta, fixa pela posição. */
export function variantOf(p: Prop, variants: number): number {
  return Math.floor(hash2(Math.round(p.x * 7), Math.round(p.z * 7), 99) * variants) % variants;
}
