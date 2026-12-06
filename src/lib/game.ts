import { createDragon, damageMult, spineRadius, stepDragon, type Dragon } from "./dragon";
import { bodyCenter, createPlayer, eyePos, lookDir, stepPlayer, NO_INPUT, type Input, type Player } from "./player";
import { T } from "./tuning";
import { baseStats, fanFactor, offerUpgrades, upgradeById, type Stats } from "./upgrades";
import { add, dist, lerp, scale, segSphere, type V3 } from "./vec";

export type Status = "playing" | "won" | "lost";

export type Crossbow = {
  loaded: boolean;
  reloadT: number; // tempo restante da recarga
  kick: number; // 1 no disparo, decai — só pro coice visual
};

export type Bolt = { pos: V3; vel: V3; ttl: number; stuck: boolean; dmg: number; focus: boolean };
export type Fireball = { pos: V3; vel: V3; ttl: number };
export type Shockwave = { x: number; z: number; r: number };
/** Chão em chamas: fica onde uma bola de fogo caiu. */
export type Burn = { x: number; z: number; r: number; ttl: number };

export type GameEvent =
  | {
      type:
        | "reloaded"
        | "dash"
        | "jump"
        | "land"
        | "drink"
        | "healed"
        | "perfect"
        | "roar"
        | "snap" // a segunda deixa: o dragão solta o sopro ou o rasante depois de segurar a pose
        | "enrage"
        | "fire"
        | "won"
        | "lost"
        | "round";
    }
  | { type: "shot"; focus: boolean }
  | { type: "hit"; pos: V3; dmg: number; crit: boolean }
  | { type: "hurt"; dmg: number }
  | { type: "slam"; pos: V3 };

export type State = {
  time: number;
  status: Status;
  rng: number;
  round: number; // 1 = primeiro dragão
  /** Multiplica a vida de todo dragão desta partida (1 no mundo; a arena usa `T.arenaHpScale`). */
  hpScale: number;
  stats: Stats;
  /** Melhorias oferecidas depois de uma vitória (ids). */
  offers: string[];
  player: Player;
  bow: Crossbow;
  dragon: Dragon;
  bolts: Bolt[];
  fireballs: Fireball[];
  waves: Shockwave[];
  burns: Burn[];
  /** Eventos do último passo (limpos a cada `step`). */
  events: GameEvent[];
  /** Fração do dano que o besteiro leva (só o mundo aberto muda, com a Manopla do Guardião; ausente = 1). */
  dmgTaken?: number;
};

export function createGame(seed = 1, hpScale = 1): State {
  const stats = baseStats();
  return {
    time: 0,
    status: "playing",
    rng: seed,
    round: 1,
    hpScale,
    stats,
    offers: [],
    player: createPlayer(stats),
    bow: { loaded: true, reloadT: 0, kick: 0 },
    dragon: createDragon(1, hpScale),
    bolts: [],
    fireballs: [],
    waves: [],
    burns: [],
    events: [],
  };
}

/** A esquiva só é perfeita se o golpe cai no comecinho dela; o resto da janela só não fere. */
export const PERFECT_WINDOW = 0.12;
export const isPerfect = (p: Player): boolean => p.dodging > T.dashIframes - PERFECT_WINDOW;

/**
 * Dano no besteiro. Devolve se acertou.
 * Um golpe que cai na janela da esquiva é uma esquiva perfeita: não fere, dá foco
 * (o próximo virote sai mais forte) e arma a besta na hora.
 */
export function hurtPlayer(s: State, dmg: number): boolean {
  const p = s.player;
  if (s.status !== "playing") return false;
  if (p.dodging > 0) {
    if (!p.perfected && isPerfect(p)) {
      p.perfected = true;
      p.focus = T.focusTime;
      s.bow.loaded = true;
      s.bow.reloadT = 0;
      s.events.push({ type: "perfect" });
    }
    return false;
  }
  if (p.iframes > 0) return false;
  if (s.dmgTaken !== undefined && s.dmgTaken !== 1) dmg = Math.max(1, Math.round(dmg * s.dmgTaken));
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
      [s.offers, s.rng] = offerUpgrades(s.rng);
      s.events.push({ type: "won" });
    }
  } else if (!d.enraged && d.hp <= d.maxHp / 2) {
    d.enraged = true;
    s.events.push({ type: "enrage" });
  }
}

/**
 * Depois de vencer: aplica a melhoria `index` das oferecidas e começa a próxima rodada,
 * contra um dragão mais forte, com vida e frascos cheios.
 */
export function chooseUpgrade(s: State, index: number): boolean {
  const upgrade = s.status === "won" ? upgradeById(s.offers[index] ?? "") : undefined;
  if (!upgrade) return false;
  upgrade.apply(s.stats);
  const p = s.player;
  p.maxHp = s.stats.maxHp;
  p.maxStamina = s.stats.maxStamina;
  p.hp = p.maxHp;
  p.stamina = p.maxStamina;
  p.flasks = s.stats.maxFlasks;
  p.drinkT = 0;
  p.focus = 0;
  s.round += 1;
  s.dragon = createDragon(s.round, s.hpScale);
  s.bow = { loaded: true, reloadT: 0, kick: 0 };
  s.bolts = [];
  s.fireballs = [];
  s.waves = [];
  s.burns = [];
  s.offers = [];
  s.status = "playing";
  s.events.push({ type: "round" });
  return true;
}

function stepBow(s: State, input: Input, dt: number): void {
  const b = s.bow;
  const p = s.player;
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
  if (!input.fire || p.drinkT > 0) return;
  b.loaded = false;
  b.reloadT = s.stats.reload;
  b.kick = 1;
  const focus = p.focus > 0;
  p.focus = 0;
  for (let i = 0; i < s.stats.bolts; i++) {
    // o primeiro vai reto; os extras abrem em leque, alternando os lados
    const fan = i === 0 ? 0 : Math.ceil(i / 2) * 0.035 * (i % 2 ? 1 : -1);
    const dir = lookDir(p.yaw + fan, p.pitch);
    s.bolts.push({
      pos: add(eyePos(p), scale(dir, 0.5)),
      vel: scale(dir, T.boltSpeed),
      ttl: T.boltTtl,
      stuck: false,
      dmg: s.stats.boltDamage * fanFactor(i) * (focus ? T.focusMult : 1),
      focus,
    });
  }
  s.events.push({ type: "shot", focus });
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
        const dmg = Math.round(b.dmg * (crit ? s.stats.headMult : 1));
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
  const mult = damageMult(s.dragon);
  for (const f of s.fireballs) {
    f.ttl -= dt;
    f.pos = add(f.pos, scale(f.vel, dt));
    if (f.pos.y < 0.2) {
      f.ttl = 0;
      if (Math.hypot(f.pos.x, f.pos.z) < T.arenaR + 4) {
        s.burns.push({ x: f.pos.x, z: f.pos.z, r: T.burnR, ttl: T.burnTtl });
        if (s.burns.length > T.maxBurns) s.burns.shift();
      }
    } else if (dist(f.pos, pc) < T.fireR + T.bodyR) {
      // DECISÃO (rodada 12): a esquiva (`dodging`) ainda anula a bola (`hurtPlayer` devolve cedo), mas o fogo deixou de exigir
      // esquiva: quem anda de lado escapa (`T.fireLead`); quem fica parado ou vem reto apanha. Não é enfeite: sem andar, dói.
      hurtPlayer(s, Math.round(T.fireDamage * mult));
      f.ttl = 0;
    }
  }
  s.fireballs = s.fireballs.filter((f) => f.ttl > 0);

  const p = s.player;
  for (const b of s.burns) {
    b.ttl -= dt;
    if (p.pos.y < T.burnHeight && Math.hypot(p.pos.x - b.x, p.pos.z - b.z) < b.r) {
      hurtPlayer(s, Math.round(T.burnDamage * mult));
    }
  }
  s.burns = s.burns.filter((b) => b.ttl > 0);
}

function stepWaves(s: State, dt: number): void {
  const p = s.player;
  for (const w of s.waves) {
    const prev = w.r;
    w.r += T.waveSpeed * dt;
    const pd = Math.hypot(p.pos.x - w.x, p.pos.z - w.z);
    if (prev < pd && pd <= w.r && p.pos.y < T.waveHeight) {
      hurtPlayer(s, Math.round(T.waveDamage * damageMult(s.dragon)));
    }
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
