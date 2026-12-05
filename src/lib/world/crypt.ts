/**
 * O interior do Túmulo de Ossofundo: um espaço à parte, bem abaixo do mundo, desenhado como mapa
 * ASCII. Puro (sem three, sem DOM): grade, coisas, inimigos, tochas e colisão.
 * O jogador é levado pra dentro e pra fora pela escada.
 */
import { WORLD_MOVE, type Env } from "../player";
import { ColliderGrid, type Shape } from "./collide";
import { allSites } from "./sites";

/** Altura do chão da cripta. */
export const CRYPT_Y = -400;
/** Metros por ladrilho da grade. */
export const TILE = 3;

export type CryptTile = "wall" | "floor" | "pit";

export type CryptThing = {
  kind: "pillar" | "sarcophagus" | "urn" | "torch" | "brazier" | "bones" | "rubble" | "statue" | "altar" | "chest" | "door" | "stairs";
  x: number;
  z: number;
  rot: number;
};

export type Crypt = {
  cols: number;
  rows: number;
  tile(cx: number, cz: number): CryptTile;
  /** Centro do ladrilho em coordenadas de mundo. */
  centre(cx: number, cz: number): { x: number; z: number };
  things: CryptThing[];
  colliders: ColliderGrid;
  entry: { x: number; z: number; yaw: number };
  exit: { x: number; z: number; r: number };
  altar: { x: number; z: number; r: number };
  chests: { x: number; z: number; id: number }[];
  enemies: { kind: "morto" | "guardiao"; x: number; z: number }[];
  /** Posição da chama (mundo, com y). */
  torches: { x: number; y: number; z: number }[];
  /** Altura do teto sobre o chão (a maior parte; os salões grandes são mais altos). */
  ceiling: number;
};

/**
 * Mapa. `#` parede, `.` chão. Letras (todas sobre chão): S escada/entrada, P pilar, C sarcófago, U urna,
 * T tocha (na parede mais próxima), B braseiro, o ossos, r entulho, G estátua, A altar, X baú, D batente
 * de porta, m morto, M Guardião. A escada sobe pro sul (pra dentro da parede) e a cripta se abre pro norte.
 */
export const CRYPT_MAP: readonly string[] = [
  "##################################",
  "##################################",
  "######################B.TG.T.B####",
  "###########.TB########........####",
  "#####...D...m..T.D.T....P..P..####",
  "#####..####...########......m.####",
  "#####T.#####.#########.m.....T####",
  "#####..#####.#########T.P..P..####",
  "###T....T###T#########....m...####",
  "##U.C..C.U##.#########.......X####",
  "###..m...###m#############.#######",
  "##o.C..C.G##.#############.#######",
  "###...m..###T#U..C.U######D#######",
  "##X.C..C.o##.#..o.m.######T#######",
  "###..m...###.D..m...######.#######",
  "###T....T###.#...o..###B.....B####",
  "#####..#####T#.o...X###......X####",
  "#####T.#####.##########.P...P.####",
  "#####..#####.##########T..M..T####",
  "#####.T..T...T..#######.......####",
  "#####.....m.....#######.P...P.####",
  "########.######T#######T.....T####",
  "########r######D#######G..A..G####",
  "########r####G...G################",
  "########.####.o...################",
  "#######r.o###T...T################",
  "#######.Xr###...r.################",
  "#############B.S.B################",
  "##################################",
  "##################################",
];

/** Retângulos (colunas, linhas, inclusivos) com teto mais alto. */
const TALL: readonly { c0: number; c1: number; r0: number; r1: number; h: number }[] = [
  { c0: 3, c1: 8, r0: 8, r1: 15, h: 5.5 }, // salão dos sarcófagos
  { c0: 22, c1: 29, r0: 2, r1: 9, h: 6.5 }, // grande salão
  { c0: 23, c1: 29, r0: 15, r1: 22, h: 7.5 }, // câmara do Guardião
];

const BASE_CEILING = 4.5;

const ROWS = CRYPT_MAP.length;
const COLS = CRYPT_MAP[0].length;

function charAt(cx: number, cz: number): string {
  if (cz < 0 || cz >= ROWS || cx < 0 || cx >= COLS) return "#";
  return CRYPT_MAP[cz][cx];
}

/** Altura do teto sobre o ladrilho (cx, cz). */
export function ceilingAt(cx: number, cz: number): number {
  for (const t of TALL) if (cx >= t.c0 && cx <= t.c1 && cz >= t.r0 && cz <= t.r1) return t.h;
  return BASE_CEILING;
}

const centreOf = (cx: number, cz: number): { x: number; z: number } => ({
  x: (cx - COLS / 2 + 0.5) * TILE,
  z: (cz - ROWS / 2 + 0.5) * TILE,
});

/** Vizinhos 4-conexos: [dx, dz]. */
const DIRS: readonly (readonly [number, number])[] = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
];

/** Direção (unitária) da parede adjacente mais próxima, ou null. */
function wallDir(cx: number, cz: number): readonly [number, number] | null {
  for (const [dx, dz] of DIRS) if (charAt(cx + dx, cz + dz) === "#") return [dx, dz];
  return null;
}

function validate(): void {
  for (const row of CRYPT_MAP) {
    if (row.length !== COLS) throw new Error("mapa da cripta não é retangular");
    if (!/^[#.SPCUTBorGAXDmM]+$/.test(row)) throw new Error(`caractere inválido no mapa da cripta: ${row}`);
  }
}

/** Colisão das paredes: corridas de ladrilhos de parede por linha viram caixas longas. */
function wallBoxes(): Shape[] {
  const out: Shape[] = [];
  const near = (cx: number, cz: number): boolean => {
    if (charAt(cx, cz) !== "#") return false;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (charAt(cx + dx, cz + dz) !== "#") return true;
    return false;
  };
  for (let cz = 0; cz < ROWS; cz++) {
    let cx = 0;
    while (cx < COLS) {
      if (!near(cx, cz)) {
        cx++;
        continue;
      }
      let end = cx;
      while (end + 1 < COLS && near(end + 1, cz)) end++;
      const a = centreOf(cx, cz);
      const b = centreOf(end, cz);
      out.push({ kind: "box", x: (a.x + b.x) / 2, z: a.z, hw: ((end - cx + 1) * TILE) / 2, hd: TILE / 2, rot: 0 });
      cx = end + 1;
    }
  }
  return out;
}

let cache: Crypt | null = null;

/** A cripta inteira, sempre a mesma; calculada uma vez. */
export function crypt(): Crypt {
  if (cache) return cache;
  validate();

  const things: CryptThing[] = [];
  const chests: Crypt["chests"] = [];
  const enemies: Crypt["enemies"] = [];
  const torches: Crypt["torches"] = [];
  const grid = new ColliderGrid();
  for (const s of wallBoxes()) grid.add(s);

  let entry = { x: 0, z: 0, yaw: 0 };
  let exit = { x: 0, z: 0, r: 2.6 };
  let altar = { x: 0, z: 0, r: 3.4 };

  for (let cz = 0; cz < ROWS; cz++) {
    for (let cx = 0; cx < COLS; cx++) {
      const ch = CRYPT_MAP[cz][cx];
      if (ch === "#" || ch === ".") continue;
      const { x, z } = centreOf(cx, cz);
      const wd = wallDir(cx, cz);
      // de costas pra parede mais próxima, de frente pro salão
      const away = wd ? Math.atan2(-wd[0], -wd[1]) : 0;
      switch (ch) {
        case "S":
          // a frente (+z local) olha pro norte; a escada sobe pra dentro da parede, ao sul
          things.push({ kind: "stairs", x, z, rot: Math.PI });
          entry = { x, z: z - 0.8, yaw: 0 };
          exit = { x, z: z + 0.4, r: 2.6 };
          break;
        case "P":
          things.push({ kind: "pillar", x, z, rot: 0 });
          grid.add({ kind: "box", x, z, hw: 0.6, hd: 0.6, rot: 0 });
          break;
        case "C": {
          // eixo comprido pelo sentido do salão (norte-sul) nas fileiras; girado nos cantos
          const rot = (cx + cz) % 5 === 0 ? Math.PI / 2 : 0;
          things.push({ kind: "sarcophagus", x, z, rot });
          grid.add({ kind: "box", x, z, hw: 0.75, hd: 1.4, rot });
          break;
        }
        case "U":
          things.push({ kind: "urn", x, z, rot: (cx * 7 + cz * 3) % 6 });
          break;
        case "T": {
          const d = wd ?? [0, -1];
          const tx = x + d[0] * (TILE / 2);
          const tz = z + d[1] * (TILE / 2);
          const rot = Math.atan2(-d[0], -d[1]);
          things.push({ kind: "torch", x: tx, z: tz, rot });
          torches.push({ x: tx - d[0] * 0.35, y: CRYPT_Y + 2.75, z: tz - d[1] * 0.35 });
          break;
        }
        case "B":
          things.push({ kind: "brazier", x, z, rot: (cx + cz) * 0.9 });
          grid.add({ kind: "circle", x, z, r: 0.55 });
          torches.push({ x, y: CRYPT_Y + 1.5, z });
          break;
        case "o":
          things.push({ kind: "bones", x, z, rot: (cx * 5 + cz * 11) % 7 });
          break;
        case "r":
          things.push({ kind: "rubble", x, z, rot: (cx * 3 + cz * 5) % 7 });
          break;
        case "G":
          things.push({ kind: "statue", x, z, rot: away });
          grid.add({ kind: "box", x, z, hw: 0.6, hd: 0.6, rot: away });
          break;
        case "A": {
          // a frente olha pro norte; a parede fica atrás (sul)
          things.push({ kind: "altar", x, z, rot: Math.PI });
          grid.add({ kind: "box", x, z: z - 0.3, hw: 3, hd: 1.8, rot: 0 }); // o estrado
          altar = { x, z, r: 3.4 };
          break;
        }
        case "X":
          things.push({ kind: "chest", x, z, rot: away });
          grid.add({ kind: "box", x, z, hw: 0.55, hd: 0.4, rot: away });
          chests.push({ x, z, id: chests.length });
          break;
        case "D": {
          const ns = charAt(cx, cz - 1) !== "#" && charAt(cx, cz + 1) !== "#";
          things.push({ kind: "door", x, z, rot: ns ? 0 : Math.PI / 2 });
          break;
        }
        case "m":
          enemies.push({ kind: "morto", x, z });
          break;
        case "M":
          enemies.push({ kind: "guardiao", x, z });
          break;
        default:
          throw new Error(`caractere sem tratamento: ${ch}`);
      }
    }
  }

  cache = {
    cols: COLS,
    rows: ROWS,
    tile: (cx, cz) => (charAt(cx, cz) === "#" ? "wall" : "floor"),
    centre: centreOf,
    things,
    colliders: grid,
    entry,
    exit,
    altar,
    chests,
    enemies,
    torches,
    ceiling: BASE_CEILING,
  };
  return cache;
}

const HALF_X = (COLS * TILE) / 2 - 0.5;
const HALF_Z = (ROWS * TILE) / 2 - 0.5;

/** O ambiente do jogador na cripta: chão plano, paredes e coisas sólidas, sem água. */
export const CRYPT_ENV: Env = {
  ground: () => CRYPT_Y,
  collide: (pos, r) => {
    crypt().colliders.resolve(pos, r);
  },
  water: () => null,
  clampXZ: (pos) => {
    pos.x = Math.max(-HALF_X, Math.min(HALF_X, pos.x));
    pos.z = Math.max(-HALF_Z, Math.min(HALF_Z, pos.z));
  },
  maxSlope: Infinity,
  move: WORLD_MOVE,
};

/** No mundo aberto: onde ficar pra entrar (diante da porta de pedra do túmulo). */
export function barrowDoor(): { x: number; z: number; r: number } {
  const s = allSites().find((a) => a.kind === "barrow");
  if (!s) throw new Error("sem o túmulo (barrow) nas construções");
  const k = s.d / 2 + 1.5;
  return { x: s.x + Math.sin(s.rot) * k, z: s.z + Math.cos(s.rot) * k, r: 3.2 };
}
