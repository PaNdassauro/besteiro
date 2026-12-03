import { createDragon, spineRadius, stepDragon, type Dragon } from "./dragon";
import { bodyCenter, createPlayer, eyePos, lookDir, stepPlayer, NO_INPUT, type Input, type Player } from "./player";
import { T } from "./tuning";
import { add, dist, lerp, scale, segSphere, type V3 } from "./vec";

export type Status = "playing" | "won" | "lost";

export type Crossbow = {
  loaded: boolean;
  reloadT: number; // tempo restante da recarga
  kick: number; // 1 no disparo, decai — só pro coice visual
};

export type Bolt = { pos: V3; vel: V3; ttl: number; stuck: boolean };
export type Fireball = { pos: V3; vel: V3; ttl: number };
export type Shockwave = { x: number; z: number; r: number };

export type GameEvent =
  | { type: "shot" | "reloaded" | "dash" | "jump" | "roar" | "enrage" | "fire" | "won" | "lost" }
  | { type: "hit"; pos: V3; dmg: number; crit: boolean }
  | { type: "hurt"; dmg: number }
  | { type: "slam"; pos: V3 };

export type State = {
  time: number;
  status: Status;
  rng: number;
  player: Player;
  bow: Crossbow;
  dragon: Dragon;
  bolts: Bolt[];
  fireballs: Fireball[];
  waves: Shockwave[];
  /** Eventos do último passo (limpos a cada `step`). */
  events: GameEvent[];
};

export function createGame(seed = 1): State {
  return {
    time: 0,
    status: "playing",
    rng: seed,
    player: createPlayer(),
    bow: { loaded: true, reloadT: 0, kick: 0 },
    dragon: createDragon(),
    bolts: [],
    fireballs: [],
    waves: [],
    events: [],
  };
}

/** Dano no besteiro; respeita invulnerabilidade. Devolve se acertou. */
export function hurtPlayer(s: State, dmg: number): boolean {
  const p = s.player;
  if (s.status !== "playing" || p.iframes > 0) return false;
  p.hp = Math.max(0, p.hp - dmg);
  p.hurtT = 0.4;
  p.iframes = T.hurtIframes;
  s.events.push({ type: "hurt", dmg });
  if (p.hp <= 0) {
    s.status = "lost";
    s.events.push({ type: "lost" });
  }
  return true;
}

export function hurtDragon(s: State, dmg: number): void {
  const d = s.dragon;
  if (d.mode === "dead") return;
  d.hp = Math.max(0, d.hp - dmg);
  d.flash = 0.12;
  if (d.hp <= 0) {
    d.mode = "dead";
    d.t = 0;
    if (s.status === "playing") {
      s.status = "won";
      s.events.push({ type: "won" });
    }
  } else if (!d.enraged && d.hp <= d.maxHp / 2) {
    d.enraged = true;
    s.events.push({ type: "enrage" });
  }
}

function stepBow(s: State, input: Input, dt: number): void {
  const b = s.bow;
  b.kick = Math.max(0, b.kick - dt * 6);
  if (!b.loaded) {
    b.reloadT -= dt;
    if (b.reloadT <= 0) {
      b.loaded = true;
      b.reloadT = 0;
      s.events.push({ type: "reloaded" });
    }
    return;
  }
  if (!input.fire) return;
  b.loaded = false;
  b.reloadT = T.reload;
  b.kick = 1;
  const dir = lookDir(s.player.yaw, s.player.pitch);
  s.bolts.push({
    pos: add(eyePos(s.player), scale(dir, 0.5)),
    vel: scale(dir, T.boltSpeed),
    ttl: T.boltTtl,
    stuck: false,
  });
  s.events.push({ type: "shot" });
}

function stepBolts(s: State, dt: number): void {
  const d = s.dragon;
  for (const b of s.bolts) {
    b.ttl -= dt;
    if (b.stuck) continue;
    b.vel.y -= T.boltGravity * dt;
    const next = add(b.pos, scale(b.vel, dt));

    if (d.mode !== "dead") {
      let best: number | null = null;
      let bestI = -1;
      for (let i = 0; i < d.spine.length; i++) {
        const t = segSphere(b.pos, next, d.spine[i], spineRadius(i));
        if (t !== null && (best === null || t < best)) {
          best = t;
          bestI = i;
        }
      }
      if (best !== null) {
        const crit = bestI === 0;
        const dmg = T.boltDamage * (crit ? T.headMult : 1);
        s.events.push({ type: "hit", pos: lerp(b.pos, next, best), dmg, crit });
        hurtDragon(s, dmg);
        b.ttl = 0;
        continue;
      }
    }

    if (next.y <= 0) {
      // crava no chão
      const t = b.pos.y / (b.pos.y - next.y);
      b.pos = lerp(b.pos, next, t);
      b.pos.y = 0;
      b.stuck = true;
      b.ttl = T.boltTtl;
      continue;
    }
    b.pos = next;
  }
  s.bolts = s.bolts.filter((b) => b.ttl > 0);
}

function stepFire(s: State, dt: number): void {
  const pc = bodyCenter(s.player);
  for (const f of s.fireballs) {
    f.ttl -= dt;
    f.pos = add(f.pos, scale(f.vel, dt));
    if (f.pos.y < 0.2) f.ttl = 0;
    else if (dist(f.pos, pc) < T.fireR + T.bodyR) {
      hurtPlayer(s, T.fireDamage);
      f.ttl = 0;
    }
  }
  s.fireballs = s.fireballs.filter((f) => f.ttl > 0);
}

function stepWaves(s: State, dt: number): void {
  const p = s.player;
  for (const w of s.waves) {
    const prev = w.r;
    w.r += T.waveSpeed * dt;
    const pd = Math.hypot(p.pos.x - w.x, p.pos.z - w.z);
    if (prev < pd && pd <= w.r && p.pos.y < T.waveHeight) hurtPlayer(s, T.waveDamage);
  }
  s.waves = s.waves.filter((w) => w.r < T.waveMaxR);
}

/** Um passo fixo da simulação. Muta `s`. */
export function step(s: State, input: Input, dt: number): void {
  s.events = [];
  s.time += dt;
  // morto não se mexe; a câmera mantém o olhar
  const inp: Input = s.status === "lost" ? { ...NO_INPUT, yaw: input.yaw, pitch: input.pitch } : input;

  for (const e of stepPlayer(s.player, inp, dt)) s.events.push({ type: e });
  stepBow(s, inp, dt);
  stepDragon(s, dt);
  stepBolts(s, dt);
  stepFire(s, dt);
  stepWaves(s, dt);
}
