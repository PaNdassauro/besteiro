import { DAY_SECONDS } from "./daylight";
import { createPlayer, NO_INPUT, stepPlayer, type Env, type Input, type Player } from "./player";
import { baseStats, type Stats } from "./upgrades";
import { v3 } from "./vec";
import { groundAt, waterLevel } from "./world/field";
import { HALF, PLACES, place, type PlaceId } from "./world/layout";
import { world } from "./world/world";

/** O que aconteceu no passo, pro som, o HUD e o desenho. */
export type WorldEvent =
  | { type: "discover"; place: PlaceId }
  | { type: "enter"; place: PlaceId }
  | { type: "jump" | "land" | "dash" | "splash" };

export type Overworld = {
  time: number; // segundos de jogo desde o começo
  hours: number; // hora do dia, 0..24
  player: Player;
  stats: Stats;
  discovered: PlaceId[];
  /** Lugar em que o besteiro está agora (dentro do raio de descoberta), se algum. */
  at: PlaceId | null;
  wet: boolean;
  events: WorldEvent[];
};

/** Brumafria como o besteiro pisa: relevo, pontes, colisão, água e a serra como borda. */
export const WORLD_ENV: Env = {
  ground(x, z, footY) {
    const g = groundAt(x, z);
    const f = world().colliders.floorAt(x, z, footY);
    return f !== null && f > g ? f : g;
  },
  collide(pos, r) {
    world().colliders.resolve(pos, r);
  },
  water: waterLevel,
  clampXZ(pos) {
    const lim = HALF - 6;
    pos.x = Math.max(-lim, Math.min(lim, pos.x));
    pos.z = Math.max(-lim, Math.min(lim, pos.z));
  },
  maxSlope: 1.05,
};

export const START_HOURS = 7.2;

export function createOverworld(): Overworld {
  const stats = baseStats();
  const player = createPlayer(stats);
  const start = place("estrada");
  player.pos = v3(start.x, groundAt(start.x, start.z), start.z);
  player.yaw = 0; // olhando pro norte, pro vale
  return { time: 0, hours: START_HOURS, player, stats, discovered: [], at: null, wet: false, events: [] };
}

/** Um passo fixo do mundo aberto. Muta `s`. */
export function stepOverworld(s: Overworld, input: Input, dt: number): void {
  s.events = [];
  s.time += dt;
  s.hours = (s.hours + (24 * dt) / DAY_SECONDS) % 24;
  const inp: Input = s.player.hp <= 0 ? { ...NO_INPUT, yaw: input.yaw, pitch: input.pitch } : input;
  for (const e of stepPlayer(s.player, inp, dt, WORLD_ENV)) {
    if (e === "jump" || e === "land" || e === "dash") s.events.push({ type: e });
  }

  const p = s.player.pos;
  const wl = waterLevel(p.x, p.z);
  const wet = wl !== null && wl > p.y + 0.15;
  if (wet && !s.wet) s.events.push({ type: "splash" });
  s.wet = wet;

  let at: PlaceId | null = null;
  for (const pl of PLACES) {
    if (pl.discover <= 0) continue;
    if (Math.hypot(p.x - pl.x, p.z - pl.z) < pl.discover) {
      at = pl.id;
      break;
    }
  }
  if (at && at !== s.at) {
    if (!s.discovered.includes(at)) {
      s.discovered.push(at);
      s.events.push({ type: "discover", place: at });
    } else s.events.push({ type: "enter", place: at });
  }
  s.at = at;
}
