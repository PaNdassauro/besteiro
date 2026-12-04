/**
 * Tipos do mundo aberto que a simulação (pura) e o desenho (three) compartilham.
 * Metros; y pra cima; yaw 0 olha pra -Z (norte).
 */

/** Vegetação e pedras espalhadas pelo relevo, aos milhares. */
export type PropKind =
  | "pine" // pinheiro, ~9 m
  | "pineTall" // pinheiro alto e magro, ~14 m
  | "birch" // bétula, ~8 m, tronco claro
  | "deadTree" // árvore seca, galhos nus, ~6 m
  | "rock" // pedra média, ~1 m
  | "boulder" // pedregulho, ~3 m
  | "bush" // arbusto, ~1 m
  | "fern" // samambaia, ~0,6 m
  | "log" // tronco caído, ~4 m de comprido
  | "stump" // toco, ~0,5 m
  | "grass" // tufo de capim, ~0,4 m
  | "flowers" // tufo com flores, ~0,3 m
  | "reeds"; // junco na beira d'água, ~1,2 m

export const PROP_KINDS: readonly PropKind[] = [
  "pine",
  "pineTall",
  "birch",
  "deadTree",
  "rock",
  "boulder",
  "bush",
  "fern",
  "log",
  "stump",
  "grass",
  "flowers",
  "reeds",
];

/** Uma planta ou pedra: posição da base, giro em torno de y e escala uniforme. */
export type Prop = { kind: PropKind; x: number; y: number; z: number; rot: number; s: number };

/** Construções e peças dos lugares. */
export type StructureKind =
  | "house"
  | "longhouse"
  | "forge"
  | "mill"
  | "palisade"
  | "gate"
  | "tower"
  | "ruinWall"
  | "ruinTower"
  | "standingStone"
  | "barrow"
  | "mineEntrance"
  | "tent"
  | "campfire"
  | "rack"
  | "well"
  | "cart"
  | "signpost"
  | "bridge"
  | "dock"
  | "fence"
  | "shrine"
  | "pillar"
  | "brazier"
  | "crates";

/**
 * Uma construção. (x, y, z) é o centro da base (y = chão no centro), `rot` gira em torno de y,
 * `w` × `d` é a planta (x × z, antes de girar) e `h` a altura. `seed` varia os detalhes.
 */
export type Structure = {
  kind: StructureKind;
  x: number;
  y: number;
  z: number;
  rot: number;
  w: number;
  d: number;
  h: number;
  seed: number;
};
