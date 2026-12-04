import { z } from "zod";
import { DAY_SECONDS } from "./daylight";
import { createDragon } from "./dragon";
import { createGame, isPerfect, step as stepDuel, type GameEvent, type State as Duel } from "./game";
import { createPlayer, NO_INPUT, stepPlayer, type Env, type Input, type Player } from "./player";
import {
  createCombat,
  spawn,
  spawnWorld,
  stepCombat,
  WORLD_ARENA,
  type Actor,
  type ActorKind,
  type Arena,
  type Combat,
  type CombatEvent,
} from "./rpg/actors";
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
  type ItemId,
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
import { finds, type Find } from "./world/finds";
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
  | { type: "found"; find: Find }
  | { type: "toast"; text: string };

/** O que a tecla de interagir faria agora. */
export type Prompt =
  | { kind: "npc"; label: string; npc: NpcDef }
  | { kind: "door" | "exit" | "altar" | "sack" | "brazier" | "rune"; label: string }
  | { kind: "chest"; label: string; id: number }
  | { kind: "find"; label: string; find: Find };

/** Quem caiu: volta (lobo e bandido de estrada) dias depois, longe dos olhos do besteiro. */
export type Fallen = { origin: number; kind: ActorKind; x: number; z: number; t: number };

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
  /** Dragões da linhagem já abatidos. */
  dragons: number;
  talk: Talk | null;
  prompt: Prompt | null;
  /** Vantagens oferecidas enquanto há nível por gastar (ids de `upgrades.ts`). */
  perkOffers: string[];
  discovered: PlaceId[];
  /** Lugar em que o besteiro está agora (dentro do raio de descoberta), se algum. */
  at: PlaceId | null;
  opened: number[]; // baús da cripta já abertos
  found: number[]; // achados já revirados
  /** Virotes cravados em cada bicho vivo (voltam no saque). */
  stuck: Record<number, number>;
  /** Ator → índice de nascença (quem renasce guarda o de quem substitui; -1 não renasce). */
  origin: Record<number, number>;
  fallen: Fallen[];
  /** O ouro que ficou onde o besteiro caiu. */
  sack: { x: number; z: number; gold: number } | null;
  dead: boolean;
  wet: boolean;
  rng: number;
  events: WorldEvent[];
};

/** Fundura máxima da água nos pés: daí pra baixo, boia. */
export const SWIM_DEPTH = 1.15;

/** Brumafria como o besteiro pisa: relevo, pontes, colisão, água e a serra como borda. */
export const WORLD_ENV: Env = {
  ground(x, z, footY) {
    let g = groundAt(x, z);
    // água funda: o besteiro boia com a cabeça de fora (o olho nunca passa pra baixo da superfície)
    const wl = waterLevel(x, z);
    if (wl !== null && wl - SWIM_DEPTH > g) g = wl - SWIM_DEPTH;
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
/** Dias de jogo até um lobo ou bandido de estrada voltar. */
export const RESPAWN_DAYS = 2;
const TALK_REACH = 3.2;
const RESPAWNS: readonly ActorKind[] = ["lobo", "bandido", "arqueiro"];
const DEATH_TAX = 0.25;

/** Centro da arena do cume, no mundo. */
export function summit(): V3 {
  const p = place("pico");
  return { x: p.x, y: groundAt(p.x, p.z), z: p.z };
}

/** Noite fechada: quando a pedra rúnica acorda. */
export const isNight = (hours: number): boolean => hours >= 20 || hours < 4.5;

export function createOverworld(seed = 1): Overworld {
  const stats = baseStats();
  const player = createPlayer(stats);
  const start = place("estrada");
  player.pos = v3(start.x, groundAt(start.x, start.z), start.z);
  const combat = createCombat(seed);
  spawnWorld(combat);
  for (const e of crypt().enemies) spawn(combat, e.kind, "cripta", e.x, e.z, CRYPT_Y);
  const origin: Record<number, number> = {};
  for (const a of combat.actors) origin[a.id] = a.id;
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
    dragons: 0,
    talk: null,
    prompt: null,
    perkOffers: [],
    discovered: [],
    at: null,
    opened: [],
    found: [],
    stuck: {},
    origin,
    fallen: [],
    sack: null,
    dead: false,
    wet: false,
    rng: seed * 7919 + 13,
    events: [],
  };
}

const pushStory = (s: Overworld, list: StoryEvent[]): void => {
  for (const e of list) s.events.push({ type: "story", e });
};

function give(s: Overworld, item: ItemId, n: number): void {
  const before = s.story.items[item];
  addItem(s.story, item, n);
  const got = s.story.items[item] - before;
  if (got !== 0) s.events.push({ type: "story", e: { type: "item", item, n: got } });
}

function giveGold(s: Overworld, n: number): void {
  if (n === 0) return;
  s.story.gold += n;
  s.events.push({ type: "story", e: { type: "gold", n } });
}

/**
 * Dano no besteiro fora da arena, com as mesmas regras do duelo: golpe no comecinho da esquiva é
 * esquiva perfeita (não fere, dá foco e arma a besta); no resto dela só não fere; depois de apanhar
 * há um instante invulnerável.
 */
export function hurtWorld(s: Overworld, dmg: number): boolean {
  const p = s.player;
  if (s.dead) return false;
  if (p.dodging > 0) {
    if (!p.perfected && isPerfect(p)) {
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

/** Um ponto seco e livre perto de (x, z). */
function freeSpot(x: number, z: number): { x: number; z: number } {
  for (let i = 0; i < 12; i++) {
    const a = i * 2.4;
    const r = i * 1.5;
    const q = { x: x + Math.cos(a) * r, z: z + Math.sin(a) * r };
    if (waterLevel(q.x, q.z) === null && !world().colliders.blocked(q.x, q.z, 0.6)) return q;
  }
  const pos = { x, z };
  world().colliders.resolve(pos, 0.6);
  return pos;
}

/**
 * Depois de morrer: acorda no santuário da vila (ou na estrada, se nunca chegou lá). Um quarto do
 * ouro fica num saco onde caiu, e quem ainda estava de pé se recupera: não dá pra vencer no cansaço.
 */
export function respawn(s: Overworld): void {
  if (!s.dead) return;
  const lost = Math.floor(s.story.gold * DEATH_TAX);
  if (lost > 0) {
    // na cripta e no duelo o saco fica do lado de fora, onde dá pra buscar sem brigar
    const door = barrowDoor();
    const c = summit();
    const where =
      s.zone === "mundo" ? { x: s.player.pos.x, z: s.player.pos.z } : s.zone === "cripta" ? door : { x: c.x + DUEL_TRIGGER + 8, z: c.z };
    const spot = freeSpot(where.x, where.z);
    s.sack = { x: spot.x, z: spot.z, gold: lost + (s.sack?.gold ?? 0) };
    s.story.gold -= lost;
  }
  const odila = s.discovered.includes("vau") ? npcs().find((n) => n.id === "odila") : undefined;
  const home = odila ? { x: odila.x + 1.5, z: odila.z + 1.5 } : place("estrada");
  const at = freeSpot(home.x, home.z);
  s.player.pos = v3(at.x, groundAt(at.x, at.z), at.z);
  s.player.vel = v3();
  s.player.hp = s.player.maxHp;
  s.player.stamina = s.player.maxStamina;
  s.player.iframes = 2;
  s.zone = "mundo";
  s.duel = null;
  s.duelOverT = -1;
  s.dead = false;
  for (const a of s.combat.actors) {
    if (a.state === "dead") continue;
    a.hp = a.maxHp;
    a.alerted = false;
    a.state = "idle";
    a.t = 0;
  }
  s.stuck = {};
  const where = odila ? "no santuário" : "na estrada";
  s.events.push({ type: "respawn" });
  s.events.push({ type: "toast", text: lost > 0 ? `você acorda ${where}. ${lost} de ouro ficaram onde você caiu.` : `você acorda ${where}.` });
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
  const near = (x: number, z: number, r: number): boolean => Math.hypot(x - p.x, z - p.z) < r;
  if (s.zone === "cripta") {
    const c = crypt();
    if (near(c.exit.x, c.exit.z, c.exit.r)) return { kind: "exit", label: "subir de volta à luz" };
    if (!s.story.flags.pedraPega && near(c.altar.x, c.altar.z, c.altar.r)) {
      return { kind: "altar", label: guardianAlive(s) ? "a Pedra de Brasa (o Guardião ainda está de pé)" : "pegar a Pedra de Brasa" };
    }
    for (const ch of c.chests) {
      if (!s.opened.includes(ch.id) && near(ch.x, ch.z, 2)) return { kind: "chest", label: "abrir o baú", id: ch.id };
    }
    return null;
  }
  if (s.sack && near(s.sack.x, s.sack.z, 2.5)) return { kind: "sack", label: `pegar o saco de ouro (${s.sack.gold})` };
  const n = nearestNpc(s);
  if (n) return { kind: "npc", label: `falar com ${n.name}`, npc: n };
  const door = barrowDoor();
  if (near(door.x, door.z, door.r)) return { kind: "door", label: "descer ao Túmulo de Ossofundo" };
  for (const f of finds()) {
    if (!s.found.includes(f.id) && near(f.loot.x, f.loot.z, 2.4)) return { kind: "find", label: `revirar: ${f.name}`, find: f };
  }
  const st = place("pedras");
  if (!s.story.flags.runa && near(st.x, st.z, 3.6)) {
    return { kind: "rune", label: isNight(s.hours) ? "tocar a pedra rúnica (ela brilha)" : "examinar a pedra rúnica" };
  }
  const c = summit();
  if (s.dragons > 0 && canFightDragon(s.story) && near(c.x, c.z, 4)) {
    return { kind: "brazier", label: "acender a cinza: chamar o próximo da linhagem" };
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

/** Sorteia o que um baú ou achado rende. */
function stash(s: Overworld, rich: number): void {
  let r: number;
  [r, s.rng] = rand(s.rng);
  giveGold(s, Math.round((12 + r * 24) * rich));
  [r, s.rng] = rand(s.rng);
  if (r < 0.4) give(s, "pocao", 1);
  else if (r < 0.8) give(s, "virote", 10);
  else give(s, "minerio", 1);
}

/**
 * A tecla de interagir. Devolve o yaw novo do besteiro quando a ação o vira (entrar na cripta),
 * pra quem lê o mouse acompanhar.
 */
export function interact(s: Overworld): number | null {
  const pr = s.prompt;
  if (!pr) return null;
  switch (pr.kind) {
    case "npc":
      // o ferreiro não deixa besteiro sem virote nem ouro sair de mãos vazias
      if (pr.npc.id === "bram" && s.story.items.virote === 0 && s.story.gold < 12) {
        give(s, "virote", 10);
        s.events.push({ type: "toast", text: "Bram: “aljava vazia não paga dívida. leva dez, me paga quando puder.”" });
      }
      s.talk = startTalk(s.story, pr.npc.id);
      return null;
    case "door": {
      const c = crypt();
      teleport(s, "cripta", c.entry.x, CRYPT_Y, c.entry.z, c.entry.yaw);
      pushStory(s, notify(s.story, { type: "enter", place: "cripta" }));
      return c.entry.yaw;
    }
    case "exit": {
      const d = barrowDoor();
      teleport(s, "mundo", d.x, groundAt(d.x, d.z), d.z, null);
      return null;
    }
    case "chest":
      s.opened.push(pr.id);
      stash(s, 1.2);
      return null;
    case "find":
      s.found.push(pr.find.id);
      stash(s, 1);
      s.events.push({ type: "found", find: pr.find });
      return null;
    case "sack":
      if (s.sack) giveGold(s, s.sack.gold);
      s.sack = null;
      return null;
    case "rune":
      if (!isNight(s.hours)) {
        s.events.push({ type: "toast", text: "a pedra não responde. os sulcos parecem esperar a noite." });
        return null;
      }
      s.story.flags.runa = true;
      s.story.pendingPerks += 1;
      s.events.push({ type: "toast", text: "os sulcos acendem e a luz sobe pelo seu braço. algo em você mudou." });
      return null;
    case "brazier":
      beginDuel(s);
      return null;
    case "altar":
      if (guardianAlive(s)) {
        s.events.push({ type: "toast", text: "a pedra queima a mão de quem não venceu o Guardião." });
        return null;
      }
      s.story.flags.pedraPega = true;
      give(s, "pedraBrasa", 1);
      pushStory(s, notify(s.story, { type: "pickup", item: "pedraBrasa", n: 1 }));
      return null;
  }
}

/** A carta de Ilse sai do lago; no caminho da torre, alguém espera. */
function ambush(s: Overworld): void {
  if (s.story.flags.emboscada) return;
  s.story.flags.emboscada = true;
  const a = place("lago");
  const b = place("torre");
  const mid = { x: a.x + (b.x - a.x) * 0.62, z: a.z + (b.z - a.z) * 0.62 };
  const kinds: ActorKind[] = ["bandido", "bandido", "arqueiro"];
  kinds.forEach((kind, i) => {
    const spot = freeSpot(mid.x + (i - 1) * 5, mid.z + (i % 2) * 6);
    const actor = spawn(s.combat, kind, "mundo", spot.x, spot.z, groundAt(spot.x, spot.z));
    s.origin[actor.id] = -1; // de emboscada: não renasce
  });
}

/** Escolhe a opção `i` da conversa aberta. */
export function chooseDialogue(s: Overworld, i: number): void {
  if (!s.talk) return;
  const r = chooseTalk(s.story, s.talk, i);
  s.talk = r.talk;
  pushStory(s, r.events);
  if (s.story.items.carta > 0) ambush(s);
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
  // no mundo aberto o frasco é a poção da bolsa: a vantagem rende duas poções na hora
  if (up.id === "flask") give(s, "pocao", 2);
  s.story.pendingPerks -= 1;
  s.perkOffers = [];
  s.events.push({ type: "toast", text: `vantagem: ${up.name.toLowerCase()}` });
  return true;
}

function beginDuel(s: Overworld): void {
  const c = summit();
  let r: number;
  [r, s.rng] = rand(s.rng);
  const d = createGame(1 + Math.floor(r * 99999));
  d.stats = { ...s.stats, boltDamage: s.stats.boltDamage + s.story.boltBonus };
  d.round = s.dragons + 1;
  d.dragon = createDragon(d.round);
  // a arena é o cume: o besteiro entra no duelo de onde está, com a vida que tem
  Object.assign(d.player, s.player, { pos: v3(s.player.pos.x - c.x, 0, s.player.pos.z - c.z), vel: v3(), dashDir: v3() });
  d.player.flasks = s.story.items.pocao;
  d.bow = { ...s.combat.bow };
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
      s.dragons += 1;
      s.story.flags.dragaoMorto = true;
      pushStory(s, notify(s.story, { type: "duelWon" }));
      giveGold(s, 120 * d.round);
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
  if (e.type === "hit") {
    if (e.back) s.stuck[e.id] = (s.stuck[e.id] ?? 0) + 1;
    return;
  }
  if (e.type !== "kill") return;
  pushStory(s, notify(s.story, { type: "kill", kind: e.kind }));
  const l = lootFor(e.kind, s.rng);
  s.rng = l.seed;
  giveGold(s, l.gold);
  for (const it of l.loot) {
    give(s, it.item, it.n);
    pushStory(s, notify(s.story, { type: "pickup", item: it.item, n: it.n }));
  }
  // os virotes que ficaram no corpo voltam pra aljava
  const back = s.stuck[e.id] ?? 0;
  delete s.stuck[e.id];
  if (back > 0) give(s, "virote", back);
  const origin = s.origin[e.id] ?? -1;
  const a = s.combat.actors.find((x) => x.id === e.id);
  if (a && origin >= 0) s.fallen.push({ origin, kind: a.kind, x: a.home.x, z: a.home.z, t: s.time });
}

/** Lobo e bandido de estrada voltam dias depois, se o besteiro não está por perto. */
function repopulate(s: Overworld): void {
  if (s.fallen.length === 0) return;
  const due = s.time - RESPAWN_DAYS * DAY_SECONDS;
  const p = s.player.pos;
  let changed = false;
  const keep: Fallen[] = [];
  for (const f of s.fallen) {
    if (f.t > due || !RESPAWNS.includes(f.kind) || Math.hypot(f.x - p.x, f.z - p.z) < 140) {
      keep.push(f);
      continue;
    }
    const a = spawn(s.combat, f.kind, "mundo", f.x, f.z, groundAt(f.x, f.z));
    s.origin[a.id] = f.origin;
    changed = true;
  }
  if (changed) s.fallen = keep;
}

/** Um passo fixo do mundo aberto. Muta `s`. */
export function stepOverworld(s: Overworld, input: Input, dt: number): void {
  s.events = [];
  s.time += dt;
  s.hours = (s.hours + (24 * dt) / DAY_SECONDS) % 24;
  // morto não se mexe; a câmera mantém o olhar
  const inp: Input = s.dead ? { ...NO_INPUT, yaw: input.yaw, pitch: input.pitch } : input;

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

  if (s.story.pendingPerks > 0 && s.perkOffers.length === 0 && !s.talk && !s.dead && !nearThreat(s)) {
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

    // no cume, com a pedra acordada, o Dragão Rubro desce (os seguintes só vêm chamados)
    const c = summit();
    if (s.dragons === 0 && canFightDragon(s.story) && !s.dead && Math.hypot(p.pos.x - c.x, p.pos.z - c.z) < DUEL_TRIGGER) beginDuel(s);
    repopulate(s);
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
  v: z.literal(2),
  story: z.string(),
  pos: z.object({ x: z.number().finite(), z: z.number().finite() }),
  yaw: z.number().finite(),
  time: z.number().min(0),
  hours: z.number().min(0).max(24),
  hp: z.number().min(1),
  dragons: z.number().int().min(0),
  discovered: z.array(z.string()),
  opened: z.array(z.number().int()),
  found: z.array(z.number().int()),
  fallen: z.array(z.object({ origin: z.number().int(), t: z.number() })),
  sack: z.object({ x: z.number().finite(), z: z.number().finite(), gold: z.number().int().min(0) }).nullable(),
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

/**
 * O que vale guardar. Dentro da cripta ou no duelo, guarda a porta: carregar nunca te solta no meio
 * da briga. Guarda também quem já caiu, pra carregar não repovoar o vale.
 */
export function saveGame(s: Overworld): string {
  const door = barrowDoor();
  const c = summit();
  const pos =
    s.zone === "mundo"
      ? { x: s.player.pos.x, z: s.player.pos.z }
      : s.zone === "cripta"
        ? { x: door.x, z: door.z }
        : { x: c.x + DUEL_TRIGGER + 8, z: c.z };
  return JSON.stringify({
    v: 2,
    story: saveStory(s.story),
    pos,
    yaw: s.player.yaw,
    time: s.time,
    hours: s.hours,
    hp: Math.max(1, s.player.hp),
    dragons: s.dragons,
    discovered: s.discovered,
    opened: s.opened,
    found: s.found,
    fallen: s.fallen.map((f) => ({ origin: f.origin, t: f.t })),
    sack: s.sack,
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
  s.time = r.data.time;
  s.hours = r.data.hours % 24;
  s.dragons = r.data.dragons;
  s.discovered = r.data.discovered.filter(isPlace);
  s.opened = r.data.opened;
  s.found = r.data.found;
  s.sack = r.data.sack;
  const p = s.player;
  const pos = { x: r.data.pos.x, z: r.data.pos.z };
  WORLD_ENV.clampXZ(pos);
  const spot = freeSpot(pos.x, pos.z);
  p.pos = v3(spot.x, groundAt(spot.x, spot.z), spot.z);
  p.yaw = r.data.yaw;
  p.maxHp = s.stats.maxHp;
  p.maxStamina = s.stats.maxStamina;
  p.hp = Math.min(p.maxHp, r.data.hp);
  p.stamina = p.maxStamina;
  p.flasks = story.items.pocao;
  // quem já caiu continua caído (até a hora de voltar)
  const gone = new Map(r.data.fallen.map((f) => [f.origin, f.t]));
  for (const a of s.combat.actors) {
    const t = gone.get(a.id);
    if (t !== undefined) s.fallen.push({ origin: a.id, kind: a.kind, x: a.home.x, z: a.home.z, t });
  }
  s.combat.actors = s.combat.actors.filter((a) => !gone.has(a.id));
  return s;
}
