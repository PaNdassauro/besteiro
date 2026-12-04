import { z } from "zod";
import { DAY_SECONDS } from "./daylight";
import { createGame, step as stepDuel, type GameEvent, type State as Duel } from "./game";
import { createPlayer, NO_INPUT, stepPlayer, type Env, type Input, type Player } from "./player";
import { createCombat, spawn, spawnWorld, stepCombat, WORLD_ARENA, type Actor, type Arena, type Combat, type CombatEvent } from "./rpg/actors";
import {
  addItem,
  canFightDragon,
  chooseTalk,
  createStory,
  loadStory,
  lootFor,
  notify,
  npcs,
  saveStory,
  startTalk,
  type NpcDef,
  type Story,
  type StoryEvent,
  type Talk,
} from "./rpg/story";
import { T } from "./tuning";
import { baseStats, offerUpgrades, upgradeById, type Stats } from "./upgrades";
import { rand, v3, type V3 } from "./vec";
import { barrowDoor, crypt, CRYPT_ENV, CRYPT_Y } from "./world/crypt";
import { groundAt, waterLevel } from "./world/field";
import { HALF, PLACES, place, type PlaceId } from "./world/layout";
import { world } from "./world/world";

/** Onde o besteiro está: o vale, dentro do Túmulo de Ossofundo, ou no duelo com o dragão no cume. */
export type Zone = "mundo" | "cripta" | "duelo";

/** O que aconteceu no passo, pro som, o HUD e o desenho. */
export type WorldEvent =
  | { type: "discover" | "enter"; place: PlaceId }
  | { type: "jump" | "land" | "dash" | "splash" | "drink" | "healed" | "perfect" | "died" | "respawn" | "duelStart" | "duelEnd" }
  | { type: "zone"; zone: Zone }
  | { type: "hurt"; dmg: number }
  | { type: "story"; e: StoryEvent }
  | { type: "combat"; e: CombatEvent }
  | { type: "duel"; e: GameEvent }
  | { type: "toast"; text: string };

/** O que a tecla de interagir faria agora. */
export type Prompt =
  | { kind: "npc"; label: string; npc: NpcDef }
  | { kind: "door" | "exit" | "altar"; label: string }
  | { kind: "chest"; label: string; id: number };

export type Overworld = {
  time: number; // segundos de jogo desde o começo
  hours: number; // hora do dia, 0..24
  zone: Zone;
  player: Player;
  stats: Stats;
  story: Story;
  combat: Combat;
  duel: Duel | null;
  /** Há quanto tempo o duelo acabou (o dragão caindo), ou -1. */
  duelOverT: number;
  talk: Talk | null;
  prompt: Prompt | null;
  /** Vantagens oferecidas enquanto há nível por gastar (ids de `upgrades.ts`). */
  perkOffers: string[];
  discovered: PlaceId[];
  /** Lugar em que o besteiro está agora (dentro do raio de descoberta), se algum. */
  at: PlaceId | null;
  opened: number[]; // baús da cripta já abertos
  dead: boolean;
  wet: boolean;
  rng: number;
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

const CRYPT_ARENA: Arena = {
  ground: () => CRYPT_Y,
  blocked: (x, z, r) => crypt().colliders.blocked(x, z, r),
  resolve: (pos, r) => {
    crypt().colliders.resolve(pos, r);
  },
};

export const START_HOURS = 7.2;
/** Raio em volta do centro do cume em que o dragão desce. */
export const DUEL_TRIGGER = 30;
const TALK_REACH = 3.2;

/** Centro da arena do cume, no mundo. */
export function summit(): V3 {
  const p = place("pico");
  return { x: p.x, y: groundAt(p.x, p.z), z: p.z };
}

export function createOverworld(seed = 1): Overworld {
  const stats = baseStats();
  const player = createPlayer(stats);
  const start = place("estrada");
  player.pos = v3(start.x, groundAt(start.x, start.z), start.z);
  const combat = createCombat(seed);
  spawnWorld(combat);
  for (const e of crypt().enemies) spawn(combat, e.kind, "cripta", e.x, e.z, CRYPT_Y);
  const story = createStory();
  player.flasks = story.items.pocao;
  return {
    time: 0,
    hours: START_HOURS,
    zone: "mundo",
    player,
    stats,
    story,
    combat,
    duel: null,
    duelOverT: -1,
    talk: null,
    prompt: null,
    perkOffers: [],
    discovered: [],
    at: null,
    opened: [],
    dead: false,
    wet: false,
    rng: seed * 7919 + 13,
    events: [],
  };
}

const pushStory = (s: Overworld, list: StoryEvent[]): void => {
  for (const e of list) s.events.push({ type: "story", e });
};

/**
 * Dano no besteiro fora da arena, com as mesmas regras do duelo: golpe na janela da esquiva é
 * esquiva perfeita (não fere, dá foco e arma a besta); depois de apanhar há um instante invulnerável.
 */
export function hurtWorld(s: Overworld, dmg: number): boolean {
  const p = s.player;
  if (s.dead) return false;
  if (p.dodging > 0) {
    if (!p.perfected) {
      p.perfected = true;
      p.focus = T.focusTime;
      s.combat.bow.loaded = true;
      s.combat.bow.reloadT = 0;
      s.events.push({ type: "perfect" });
    }
    return false;
  }
  if (p.iframes > 0) return false;
  p.hp = Math.max(0, p.hp - dmg);
  p.hurtT = 0.4;
  p.iframes = T.hurtIframes;
  s.events.push({ type: "hurt", dmg });
  if (p.hp <= 0) die(s);
  return true;
}

function die(s: Overworld): void {
  if (s.dead) return;
  s.dead = true;
  s.talk = null;
  s.events.push({ type: "died" });
}

/** Depois de morrer: acorda no santuário da vila (ou na estrada, se nunca chegou lá), inteiro e mais pobre. */
export function respawn(s: Overworld): void {
  if (!s.dead) return;
  const home = s.discovered.includes("vau") ? npcs().find((n) => n.id === "odila") : undefined;
  const at = home ? { x: home.x + 1.5, z: home.z + 1.5 } : place("estrada");
  const pos = { x: at.x, z: at.z };
  world().colliders.resolve(pos, 0.6);
  s.player.pos = v3(pos.x, groundAt(pos.x, pos.z), pos.z);
  s.player.vel = v3();
  s.player.hp = s.player.maxHp;
  s.player.stamina = s.player.maxStamina;
  s.player.iframes = 2;
  s.zone = "mundo";
  s.duel = null;
  s.duelOverT = -1;
  s.dead = false;
  const lost = Math.floor(s.story.gold * 0.2);
  s.story.gold -= lost;
  // quem estava no encalço volta pra casa
  for (const a of s.combat.actors) if (a.state !== "dead") a.alerted = false;
  s.events.push({ type: "respawn" });
  if (lost > 0) s.events.push({ type: "toast", text: `você acorda no santuário. ${lost} de ouro ficaram pelo caminho.` });
}

function nearestNpc(s: Overworld): NpcDef | null {
  const p = s.player.pos;
  let best: NpcDef | null = null;
  let bd = TALK_REACH;
  for (const n of npcs()) {
    const d = Math.hypot(n.x - p.x, n.z - p.z);
    if (d < bd) {
      bd = d;
      best = n;
    }
  }
  return best;
}

const guardianAlive = (s: Overworld): boolean => s.combat.actors.some((a) => a.kind === "guardiao" && a.state !== "dead");

function findPrompt(s: Overworld): Prompt | null {
  if (s.dead || s.talk || s.zone === "duelo") return null;
  const p = s.player.pos;
  if (s.zone === "mundo") {
    const n = nearestNpc(s);
    if (n) return { kind: "npc", label: `falar com ${n.name}`, npc: n };
    const door = barrowDoor();
    if (Math.hypot(door.x - p.x, door.z - p.z) < door.r) return { kind: "door", label: "descer ao Túmulo de Ossofundo" };
    return null;
  }
  const c = crypt();
  if (Math.hypot(c.exit.x - p.x, c.exit.z - p.z) < c.exit.r) return { kind: "exit", label: "subir de volta à luz" };
  if (!s.story.flags.pedraPega && Math.hypot(c.altar.x - p.x, c.altar.z - p.z) < c.altar.r) {
    return { kind: "altar", label: guardianAlive(s) ? "o Guardião ainda está de pé" : "pegar a Pedra de Brasa" };
  }
  for (const ch of c.chests) {
    if (!s.opened.includes(ch.id) && Math.hypot(ch.x - p.x, ch.z - p.z) < 2) return { kind: "chest", label: "abrir o baú", id: ch.id };
  }
  return null;
}

function teleport(s: Overworld, zone: Zone, x: number, y: number, z: number, yaw: number | null): void {
  s.zone = zone;
  s.player.pos = v3(x, y, z);
  s.player.vel = v3();
  if (yaw !== null) s.player.yaw = yaw;
  s.events.push({ type: "zone", zone });
}

/**
 * A tecla de interagir. Devolve o yaw novo do besteiro quando a ação o vira (entrar e sair da
 * cripta), pra quem lê o mouse acompanhar.
 */
export function interact(s: Overworld): number | null {
  const pr = s.prompt;
  if (!pr) return null;
  if (pr.kind === "npc") {
    s.talk = startTalk(s.story, pr.npc.id);
    return null;
  }
  if (pr.kind === "door") {
    const c = crypt();
    teleport(s, "cripta", c.entry.x, CRYPT_Y, c.entry.z, c.entry.yaw);
    pushStory(s, notify(s.story, { type: "enter", place: "cripta" }));
    return c.entry.yaw;
  }
  if (pr.kind === "exit") {
    const d = barrowDoor();
    teleport(s, "mundo", d.x, groundAt(d.x, d.z), d.z, null);
    return null;
  }
  if (pr.kind === "chest") {
    s.opened.push(pr.id);
    let r: number;
    [r, s.rng] = rand(s.rng);
    const gold = 14 + Math.floor(r * 26);
    s.story.gold += gold;
    s.events.push({ type: "story", e: { type: "gold", n: gold } });
    [r, s.rng] = rand(s.rng);
    const item = r < 0.4 ? "pocao" : r < 0.75 ? "virote" : "minerio";
    const n = item === "virote" ? 12 : 1;
    addItem(s.story, item, n);
    s.events.push({ type: "story", e: { type: "item", item, n } });
    return null;
  }
  // altar
  if (guardianAlive(s)) {
    s.events.push({ type: "toast", text: "a pedra queima a mão de quem não venceu o Guardião." });
    return null;
  }
  s.story.flags.pedraPega = true;
  addItem(s.story, "pedraBrasa", 1);
  s.events.push({ type: "story", e: { type: "item", item: "pedraBrasa", n: 1 } });
  pushStory(s, notify(s.story, { type: "pickup", item: "pedraBrasa", n: 1 }));
  return null;
}

/** Escolhe a opção `i` da conversa aberta. */
export function chooseDialogue(s: Overworld, i: number): void {
  if (!s.talk) return;
  const r = chooseTalk(s.story, s.talk, i);
  s.talk = r.talk;
  pushStory(s, r.events);
}

/** Gasta um nível numa das vantagens oferecidas. */
export function choosePerk(s: Overworld, i: number): boolean {
  const up = upgradeById(s.perkOffers[i] ?? "");
  if (!up || s.story.pendingPerks <= 0) return false;
  up.apply(s.stats);
  const p = s.player;
  p.maxHp = s.stats.maxHp;
  p.maxStamina = s.stats.maxStamina;
  p.hp = p.maxHp;
  // no mundo aberto o frasco é a poção da bolsa: a vantagem rende uma poção na hora
  if (up.id === "flask") addItem(s.story, "pocao", 1);
  s.story.pendingPerks -= 1;
  s.perkOffers = [];
  s.events.push({ type: "toast", text: `vantagem: ${up.name.toLowerCase()}` });
  return true;
}

function beginDuel(s: Overworld): void {
  const c = summit();
  const round = 1 + (s.story.flags.dragaoMorto ? 1 : 0) + (s.story.flags.dragao2Morto ? 1 : 0);
  let r: number;
  [r, s.rng] = rand(s.rng);
  const d = createGame(1 + Math.floor(r * 99999));
  d.stats = { ...s.stats, boltDamage: s.stats.boltDamage + s.story.boltBonus };
  // a arena é o cume: o besteiro entra no duelo de onde está, com a vida que tem
  Object.assign(d.player, s.player, { pos: v3(s.player.pos.x - c.x, 0, s.player.pos.z - c.z), vel: v3(), dashDir: v3() });
  d.player.flasks = s.story.items.pocao;
  d.bow = { ...s.combat.bow };
  d.round = round;
  s.duel = d;
  s.duelOverT = -1;
  s.zone = "duelo";
  s.events.push({ type: "duelStart" });
}

function stepDuelZone(s: Overworld, input: Input, dt: number): void {
  const d = s.duel;
  if (!d) return;
  const c = summit();
  stepDuel(d, input, dt);
  for (const e of d.events) s.events.push({ type: "duel", e });
  const pos = { x: d.player.pos.x + c.x, y: d.player.pos.y + c.y, z: d.player.pos.z + c.z };
  Object.assign(s.player, d.player, { pos });
  s.story.items.pocao = d.player.flasks;
  if (d.status === "lost") {
    die(s);
    return;
  }
  if (d.status === "won") {
    if (s.duelOverT < 0) {
      s.duelOverT = 0;
      const first = !s.story.flags.dragaoMorto;
      s.story.flags[first ? "dragaoMorto" : "dragao2Morto"] = true;
      if (first) pushStory(s, notify(s.story, { type: "duelWon" }));
    }
    s.duelOverT += dt;
    // o dragão cai; depois de uns segundos o cume volta a ser só cume
    if (s.duelOverT > 6) {
      s.combat.bow = { ...d.bow };
      s.duel = null;
      s.duelOverT = -1;
      s.zone = "mundo";
      s.events.push({ type: "duelEnd" });
    }
  }
}

function onCombat(s: Overworld, e: CombatEvent): void {
  s.events.push({ type: "combat", e });
  if (e.type !== "kill") return;
  pushStory(s, notify(s.story, { type: "kill", kind: e.kind }));
  const l = lootFor(e.kind, s.rng);
  s.rng = l.seed;
  if (l.gold > 0) {
    s.story.gold += l.gold;
    s.events.push({ type: "story", e: { type: "gold", n: l.gold } });
  }
  for (const it of l.loot) {
    addItem(s.story, it.item, it.n);
    s.events.push({ type: "story", e: { type: "item", item: it.item, n: it.n } });
    pushStory(s, notify(s.story, { type: "pickup", item: it.item, n: it.n }));
  }
}

/** Um passo fixo do mundo aberto. Muta `s`. */
export function stepOverworld(s: Overworld, input: Input, dt: number): void {
  s.events = [];
  s.time += dt;
  s.hours = (s.hours + (24 * dt) / DAY_SECONDS) % 24;
  const frozen = s.dead || s.talk !== null || s.perkOffers.length > 0;
  const inp: Input = frozen ? { ...NO_INPUT, yaw: input.yaw, pitch: input.pitch } : input;

  if (s.zone === "duelo") {
    stepDuelZone(s, inp, dt);
    s.prompt = null;
    return;
  }

  const p = s.player;
  const env = s.zone === "cripta" ? CRYPT_ENV : WORLD_ENV;
  p.flasks = s.story.items.pocao;
  for (const e of stepPlayer(p, inp, dt, env)) s.events.push({ type: e });
  s.story.items.pocao = p.flasks;

  const res = stepCombat(s.combat, {
    player: p,
    input: inp,
    stats: s.stats,
    zone: s.zone,
    arena: s.zone === "cripta" ? CRYPT_ARENA : WORLD_ARENA,
    ammo: s.story.items.virote,
    boltBonus: s.story.boltBonus,
    hurt: (dmg) => hurtWorld(s, dmg),
    dt,
  });
  if (res.ammoUsed) addItem(s.story, "virote", -res.ammoUsed);
  if (res.ammoBack) addItem(s.story, "virote", res.ammoBack);
  for (const e of res.events) onCombat(s, e);

  if (s.story.pendingPerks > 0 && s.perkOffers.length === 0 && !s.talk && !nearThreat(s)) {
    [s.perkOffers, s.rng] = offerUpgrades(s.rng);
  }

  if (s.zone === "mundo") {
    const wl = waterLevel(p.pos.x, p.pos.z);
    const wet = wl !== null && wl > p.pos.y + 0.15;
    if (wet && !s.wet) s.events.push({ type: "splash" });
    s.wet = wet;

    let at: PlaceId | null = null;
    for (const pl of PLACES) {
      if (pl.discover > 0 && Math.hypot(p.pos.x - pl.x, p.pos.z - pl.z) < pl.discover) {
        at = pl.id;
        break;
      }
    }
    if (at && at !== s.at) {
      if (!s.discovered.includes(at)) {
        s.discovered.push(at);
        s.events.push({ type: "discover", place: at });
      } else s.events.push({ type: "enter", place: at });
      pushStory(s, notify(s.story, { type: "enter", place: at }));
    }
    s.at = at;

    // no cume, com a pedra acordada, o dragão desce
    const c = summit();
    const ready = canFightDragon(s.story) && !s.story.flags.dragaoMorto;
    if (ready && !s.dead && Math.hypot(p.pos.x - c.x, p.pos.z - c.z) < DUEL_TRIGGER) beginDuel(s);
  }
  s.prompt = findPrompt(s);
}

/** Tem inimigo acordado por perto? (a escolha de vantagem espera a briga acabar) */
export function nearThreat(s: Overworld): boolean {
  const p = s.player.pos;
  return s.combat.actors.some(
    (a: Actor) => a.zone === s.zone && a.state !== "dead" && a.alerted && Math.hypot(a.pos.x - p.x, a.pos.z - p.z) < 40,
  );
}

// ---- salvar e carregar ---------------------------------------------------------

const SaveSchema = z.object({
  v: z.literal(1),
  story: z.string(),
  pos: z.object({ x: z.number().finite(), z: z.number().finite() }),
  yaw: z.number().finite(),
  hours: z.number().min(0).max(24),
  hp: z.number().min(1),
  discovered: z.array(z.string()),
  opened: z.array(z.number().int()),
  stats: z.object({
    boltDamage: z.number().positive(),
    reload: z.number().positive(),
    headMult: z.number().positive(),
    bolts: z.number().int().positive(),
    maxHp: z.number().positive(),
    maxStamina: z.number().positive(),
    maxFlasks: z.number().int().min(0),
  }),
});

/** O que vale guardar. Dentro da cripta ou no duelo, guarda a porta: carregar nunca te solta no meio da briga. */
export function saveGame(s: Overworld): string {
  const door = barrowDoor();
  const c = summit();
  const pos =
    s.zone === "mundo"
      ? { x: s.player.pos.x, z: s.player.pos.z }
      : s.zone === "cripta"
        ? { x: door.x, z: door.z }
        : { x: c.x + DUEL_TRIGGER + 12, z: c.z + 4 };
  return JSON.stringify({
    v: 1,
    story: saveStory(s.story),
    pos,
    yaw: s.player.yaw,
    hours: s.hours,
    hp: Math.max(1, s.player.hp),
    discovered: s.discovered,
    opened: s.opened,
    stats: s.stats,
  });
}

const isPlace = (id: string): id is PlaceId => PLACES.some((p) => p.id === id);

/** Monta um mundo a partir de um save. null se o texto não é um save válido. */
export function loadGame(json: string): Overworld | null {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  const r = SaveSchema.safeParse(raw);
  if (!r.success) return null;
  const story = loadStory(r.data.story);
  if (!story) return null;
  const s = createOverworld();
  s.story = story;
  s.stats = r.data.stats;
  s.hours = r.data.hours % 24;
  s.discovered = r.data.discovered.filter(isPlace);
  s.opened = r.data.opened;
  const p = s.player;
  const pos = { x: r.data.pos.x, z: r.data.pos.z };
  WORLD_ENV.clampXZ(pos);
  world().colliders.resolve(pos, 0.6);
  p.pos = v3(pos.x, groundAt(pos.x, pos.z), pos.z);
  p.yaw = r.data.yaw;
  p.maxHp = s.stats.maxHp;
  p.maxStamina = s.stats.maxStamina;
  p.hp = Math.min(p.maxHp, r.data.hp);
  p.stamina = p.maxStamina;
  p.flasks = story.items.pocao;
  // quem já caiu continua caído: o chefe e o guardião não voltam
  s.combat.actors = s.combat.actors.filter(
    (a) => !(a.kind === "guardiao" && story.flags.pedraPega) && !(a.kind === "chefe" && story.items.selo + (story.quests.selo.done ? 1 : 0) > 0),
  );
  return s;
}
