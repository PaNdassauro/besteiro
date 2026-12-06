import { z } from "zod";
import { DAY_SECONDS } from "./daylight";
import { createDragon } from "./dragon";
import { createGame, isPerfect, step as stepDuel, type GameEvent, type State as Duel } from "./game";
import { createPlayer, NO_INPUT, stepPlayer, WORLD_MOVE, type Env, type Input, type Player } from "./player";
import {
  createCombat,
  spawn,
  PACKS,
  spawnWorld,
  stepCombat,
  WORLD_ARENA,
  type Actor,
  type ActorKind,
  type Arena,
  type Combat,
  type CombatEvent,
} from "./rpg/actors";
import { scoutedPoints, type Scouted } from "./rpg/scout";
import { MARCOS_RULE, migrateMarcos, minorReward, marcoReward, squeezeHerbs, tocaOutcome } from "./rpg/minorRewards";
import { concludeChains } from "./rpg/chains";
import { findReward } from "./rpg/rewards";
import {
  addItem,
  canFightDragon,
  chooseTalk,
  createStory,
  damageTakenMult,
  dragonGold,
  duelBoltDamage,
  scalesHeld,
  scalesOwed,
  SCALE_ARMOR_TIERS,
  SCALE_DEBT_MAX,
  loadStory,
  lootFor,
  needsOre,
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
import { MINOR_LABEL, MINOR_REACH, minors, type Minor } from "./world/minor";
import { hash2 } from "./world/noise";
import { allSites, WAYMARKS } from "./world/sites";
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
  | { type: "toast"; text: string }
  /** Troféu novo (a bolsa o lista em `trophies(story)`): `n` é quantos há agora. */
  | { type: "prize"; id: "manopla" | "escama"; name: string; text: string; n: number };

/** O que a tecla de interagir faria agora. */
export type Prompt =
  | { kind: "npc"; label: string; npc: NpcDef }
  | { kind: "door" | "exit" | "altar" | "sack" | "brazier" | "rune"; label: string }
  /** `used`: este santuário já deu a água hoje (volta amanhã). */
  | { kind: "shrine"; label: string; used?: boolean }
  | { kind: "chest"; label: string; id: number }
  | { kind: "find"; label: string; find: Find }
  /** `id`: índice em `WAYMARKS` (a inscrição de um marco de beira de vale). */
  | { kind: "waymark"; label: string; id: number }
  /** `id`: o `id` de `minors()` (um achado pequeno). */
  | { kind: "minor"; label: string; id: number };

/** Quem caiu: lobo e bandido de estrada (ver `respawnsAt`) voltam dias depois, longe dos olhos do besteiro. */
export type Fallen = { origin: number; kind: ActorKind; x: number; z: number; t: number };

/** `zone`: onde o saco está: no vale ou dentro da cripta (quem morre lá o deixa onde caiu). */
export type Sack = { x: number; z: number; gold: number; zone: "mundo" | "cripta" };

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
  /** Marcos de beira de vale já lidos (índices de `WAYMARKS`). */
  marksRead: number[];
  /** Miúdos já pegos (ids de `minors()`). */
  minorsTaken: number[];
  /** Tocas de lobo acordadas e os lobos de cada uma (id do miúdo → ids dos atores). Não se salva: recarregar deixa a toca intacta. A toca só vira pega quando todos morrem. */
  awakeDens: Record<number, number[]>;
  /** Virotes cravados em cada bicho vivo (voltam no saque). */
  stuck: Record<number, number>;
  /** Ator → índice de nascença (quem renasce guarda o de quem substitui; -1 não renasce). */
  origin: Record<number, number>;
  fallen: Fallen[];
  /** O ouro que ficou onde o besteiro caiu (só o da última morte: morrer de novo perde o saco velho). */
  sack: Sack | null;
  dead: boolean;
  wet: boolean;
  rng: number;
  events: WorldEvent[];
  /** Dia do relógio (0 no começo; vira na meia-noite, esperando ou não). Só conta o calendário: não renova santuário. */
  day: number;
  /** `time` em que algum santuário deu a água (null: nunca). Um relógio só pra todos; renova depois de um dia vivido (`SHRINE_RENEW_SECONDS`). */
  shrineAt: number | null;
  /** Hora do fim do passo anterior (acha a virada do dia, mesmo quando `T` pula uma hora). Não se salva. */
  prevHours: number;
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
  move: WORLD_MOVE,
};

const CRYPT_ARENA: Arena = {
  ground: () => CRYPT_Y,
  blocked: (x, z, r) => crypt().colliders.blocked(x, z, r),
  resolve: (pos, r) => {
    crypt().colliders.resolve(pos, r);
  },
};

export const START_HOURS = 7.2;
/** Raio em volta do centro do cume: o saco de quem perde o duelo fica logo além dele. */
export const DUEL_TRIGGER = 30;
/** Distância do centro do cume em que a tecla de interagir acorda o dragão. */
export const SUMMIT_REACH = 8;
/** Dias de jogo até um lobo ou bandido de estrada voltar. */
export const RESPAWN_DAYS = 2;
const TALK_REACH = 3.2;
const RESPAWN_KINDS: readonly ActorKind[] = ["lobo", "bandido", "arqueiro"];
/** Quem nasceu a menos disso do centro de um destes lugares é guarnição: fica abatido pra sempre. */
const GARRISON: readonly PlaceId[] = ["forte", "mina", "tumulo"];
const GARRISON_R = 60;
const DEATH_TAX = 0.25;
/** Alcance (m) do santuário e da mão de quem interage com ele. */
const SHRINE_REACH = 2.8;
/** Lado (m) da grade em que a pista de um achado é arredondada no mapa ("por aqui", não o ponto exato). */
export const HINT_GRID = 40;

/**
 * Esse bicho volta depois de abatido? Só matilha de mata e bandido de estrada: lobo, bandido e
 * arqueiro cujo lar (`x`, `z`, onde nasceram) fica longe do forte, da mina e do túmulo. A guarnição
 * do forte, os bandidos da mina e os mortos do túmulo (e os da cripta, que nem entram na lista) ficam
 * limpos. A emboscada da carta nasce com origem -1 e nunca entra na lista de quem cai.
 */
export function respawnsAt(kind: ActorKind, x: number, z: number): boolean {
  if (!RESPAWN_KINDS.includes(kind)) return false;
  return GARRISON.every((id) => {
    const p = place(id);
    return Math.hypot(p.x - x, p.z - z) >= GARRISON_R;
  });
}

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
    marksRead: [],
    minorsTaken: [],
    awakeDens: {},
    stuck: {},
    origin,
    fallen: [],
    sack: null,
    dead: false,
    wet: false,
    rng: seed * 7919 + 13,
    events: [],
    day: 0,
    shrineAt: null,
    prevHours: START_HOURS,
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
  const mult = damageTakenMult(s.story); // Manopla do Guardião: −15%
  if (mult !== 1) dmg = Math.max(1, Math.round(dmg * mult));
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

/** Um ponto seco e livre perto de (x, z), no vale ou dentro da cripta. */
function freeSpot(x: number, z: number, zone: Sack["zone"] = "mundo"): { x: number; z: number } {
  const colliders = zone === "cripta" ? crypt().colliders : world().colliders;
  for (let i = 0; i < 12; i++) {
    const a = i * 2.4;
    const r = i * 1.5;
    const q = { x: x + Math.cos(a) * r, z: z + Math.sin(a) * r };
    if ((zone === "cripta" || waterLevel(q.x, q.z) === null) && !colliders.blocked(q.x, q.z, 0.6)) return q;
  }
  const pos = { x, z };
  colliders.resolve(pos, 0.6);
  return pos;
}

/** O que morrer custa e onde se acorda: o mesmo cálculo serve ao `respawn` e ao `saveGame` de quem está morto ou no duelo. */
type Death = {
  lost: number;
  sack: Sack | null;
  home: { x: number; z: number };
  atShrine: boolean;
  /** Escamas que a derrota no duelo leva (0 ou 1); `scaleDebt`: não havia escama sobrando, vira dívida. */
  scaleLost: number;
  scaleDebt: boolean;
  /** Couraça completa, perdeu no duelo: o ouro da taxa não deixa saco (não se recupera). */
  goldGone: boolean;
};

function deathOutcome(s: Overworld): Death {
  const lost = Math.floor(s.story.gold * DEATH_TAX);
  // na cripta o saco fica onde o besteiro caiu (dentro dela); no duelo, do lado de fora do cume, onde dá pra buscar sem brigar
  const c = summit();
  const inside = s.zone === "mundo" || s.zone === "cripta";
  const where = inside ? { x: s.player.pos.x, z: s.player.pos.z } : { x: c.x + DUEL_TRIGGER + 8, z: c.z };
  const sackZone: Sack["zone"] = s.zone === "cripta" ? "cripta" : "mundo";
  // o saco novo substitui o velho: quem morre de novo antes de buscá-lo perde o que ficou nele
  // sem escama a cobrar (couraça completa, ou dívida já no teto), a derrota no duelo cobra o ouro de vez (sem saco pra buscar)
  const inDuel = s.zone === "duelo";
  const armorFull = s.story.scaleArmor >= SCALE_ARMOR_TIERS;
  const debtFull = scalesOwed(s.story) >= SCALE_DEBT_MAX;
  const noScaleToCharge = armorFull || debtFull;
  const goldGone = inDuel && noScaleToCharge && lost > 0;
  const sack: Sack | null = lost > 0 && !goldGone ? { ...freeSpot(where.x, where.z, sackZone), gold: lost, zone: sackZone } : null;
  const odila = s.discovered.includes("vau") ? npcs().find((n) => n.id === "odila") : undefined;
  const base = odila ? { x: odila.x + 1.5, z: odila.z + 1.5 } : place("estrada");
  const home = freeSpot(base.x, base.z);
  // perder o duelo do dragão custa uma escama; sem escama sobrando vira dívida (até SCALE_DEBT_MAX) e a próxima camada
  // da couraça só vem depois de paga. Sem escama a cobrar (couraça completa ou dívida no teto) vale o ouro (acima).
  const scaleLost = inDuel && !noScaleToCharge ? 1 : 0;
  const scaleDebt = scaleLost > 0 && scalesHeld(s.story) === 0;
  return { lost, sack, home, atShrine: odila !== undefined, scaleLost, scaleDebt, goldGone };
}

/**
 * Depois de morrer: acorda no santuário da vila (ou na estrada, se nunca chegou lá). Um quarto do
 * ouro fica num saco onde caiu (o de uma morte anterior, se ainda estava lá, se perde), e quem ainda
 * estava de pé se recupera: não dá pra vencer no cansaço.
 */
export function respawn(s: Overworld): void {
  if (!s.dead) return;
  const d = deathOutcome(s);
  s.story.gold -= d.lost;
  s.story.scalesLost += d.scaleLost;
  s.sack = d.sack;
  const at = d.home;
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
    a.returning = false;
    a.lunge = false;
    a.state = "idle";
    a.t = 0;
  }
  s.stuck = {};
  const where = d.atShrine ? "no santuário" : "na estrada";
  s.events.push({ type: "respawn" });
  const gold = d.lost > 0 ? (d.goldGone ? ` ${d.lost} de ouro se perderam no cume.` : ` ${d.lost} de ouro ficaram onde você caiu.`) : "";
  const scale = d.scaleLost === 0 ? "" : d.scaleDebt ? ` Você fica devendo uma escama ao cume (deve ${scalesOwed(s.story)}).` : " Uma escama de dragão se perdeu no cume.";
  s.events.push({ type: "toast", text: `você acorda ${where}.${gold}${scale}` });
}

function nearestNpc(s: Overworld): { npc: NpcDef; dist: number } | null {
  const p = s.player.pos;
  let best: { npc: NpcDef; dist: number } | null = null;
  for (const n of npcs()) {
    const d = Math.hypot(n.x - p.x, n.z - p.z);
    if (d < (best?.dist ?? TALK_REACH)) best = { npc: n, dist: d };
  }
  return best;
}

let shrineCache: { x: number; z: number }[] | null = null;

/** Os santuários do vale (vila, encruzilhada, Pedras de Pé): onde os frascos se enchem. */
export function shrines(): { x: number; z: number }[] {
  shrineCache ??= allSites()
    .filter((k) => k.kind === "shrine")
    .map((k) => ({ x: k.x, z: k.z }));
  return shrineCache;
}

/** O santuário mais perto que alcança a mão (índice em `shrines()` e distância), ou null. */
function nearestShrine(s: Overworld): { i: number; d: number } | null {
  const p = s.player.pos;
  let best: { i: number; d: number } | null = null;
  shrines().forEach((k, i) => {
    const d = Math.hypot(k.x - p.x, k.z - p.z);
    if (d < (best?.d ?? SHRINE_REACH)) best = { i, d };
  });
  return best;
}

/**
 * Um dia vivido, em segundos de jogo simulado (`Overworld.time`): é o que o santuário leva pra dar a água de novo.
 * Vale um ciclo inteiro do relógio (`DAY_SECONDS`), mas conta tempo andado, não hora do relógio: a tecla T,
 * que só gira `hours`, não adianta nada.
 */
export const SHRINE_RENEW_SECONDS = DAY_SECONDS;
/** Frascos que a água dá por visita, no máximo (a bolsa base): bolsa maior não faz o santuário dar mais. */
export const SHRINE_REFILL_MAX = 3;
/**
 * A água de Brumafria já se deu neste dia vivido? Vale pra todos os santuários juntos: eles ficam na mesma estrada, e
 * um relógio por santuário daria 3 enchimentos em 30 s. (Marca no futuro, de save estragado, não trava: conta como renovada.)
 */
export const shrineSpent = (s: Pick<Overworld, "time" | "shrineAt">): boolean =>
  s.shrineAt !== null && s.time >= s.shrineAt && s.time - s.shrineAt < SHRINE_RENEW_SECONDS;

const guardianAlive = (s: Overworld): boolean => s.combat.actors.some((a) => a.kind === "guardiao" && a.state !== "dead");

/** Raio (m) em volta de um marco de beira de vale em que se lê a inscrição (a peça barra o centro). */
const WAYMARK_REACH = 3;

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
    if (s.sack?.zone === "cripta" && near(s.sack.x, s.sack.z, 2.5)) return { kind: "sack", label: `pegar o saco de ouro (${s.sack.gold})` };
    for (const ch of c.chests) {
      if (!s.opened.includes(ch.id) && near(ch.x, ch.z, 2)) return { kind: "chest", label: "abrir o baú", id: ch.id };
    }
    return null;
  }
  if (s.sack?.zone === "mundo" && near(s.sack.x, s.sack.z, 2.5)) return { kind: "sack", label: `pegar o saco de ouro (${s.sack.gold})` };
  // com os frascos pela metade, o santuário vale um prompt; perto de um NPC, quem estiver mais perto leva a tecla
  const n = nearestNpc(s);
  const sh = s.story.items.pocao < s.story.maxFlasks ? nearestShrine(s) : null;
  if (sh !== null && (!n || sh.d < n.dist)) {
    if (shrineSpent(s)) return { kind: "shrine", label: "a água de Brumafria já se deu: volte depois de um dia de estrada", used: true };
    return { kind: "shrine", label: `beber da água do santuário: encher os frascos, até ${SHRINE_REFILL_MAX} (${s.story.items.pocao}/${s.story.maxFlasks})`, used: false };
  }
  if (n) return { kind: "npc", label: `falar com ${n.npc.name}`, npc: n.npc };
  const door = barrowDoor();
  if (near(door.x, door.z, door.r)) return { kind: "door", label: "descer ao Túmulo de Ossofundo" };
  for (const f of finds()) {
    if (!s.found.includes(f.id) && near(f.loot.x, f.loot.z, 2.4)) return { kind: "find", label: `revirar: ${f.name}`, find: f };
  }
  for (const [i, m] of WAYMARKS.entries()) {
    if (!s.marksRead.includes(i) && near(m.x, m.z, WAYMARK_REACH)) return { kind: "waymark", label: "ler a inscrição do marco", id: i };
  }
  for (const m of minors()) {
    if (!s.minorsTaken.includes(m.id) && s.awakeDens[m.id] === undefined && near(m.x, m.z, MINOR_REACH)) return { kind: "minor", label: MINOR_LABEL[m.kind], id: m.id };
  }
  const st = place("pedras");
  if (!s.story.flags.runa && near(st.x, st.z, 3.6)) {
    return { kind: "rune", label: isNight(s.hours) ? "tocar a pedra rúnica (ela brilha)" : "examinar a pedra rúnica" };
  }
  // com a pedra acordada, o cume chama o dragão pela tecla: o primeiro é o Rubro, os outros são da linhagem
  const c = summit();
  if (canFightDragon(s.story) && near(c.x, c.z, SUMMIT_REACH)) {
    return { kind: "brazier", label: s.dragons === 0 ? "acordar o Dragão Rubro" : "acender a cinza: chamar o próximo da linhagem" };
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

/** Sair da cripta cura de vez quem ficou lá dentro (o Guardião também): não dá pra vencer no cansaço entrando e saindo. */
function healCrypt(s: Overworld): void {
  for (const a of s.combat.actors) {
    if (a.zone !== "cripta" || a.state === "dead") continue;
    a.hp = a.maxHp;
    a.alerted = false;
    a.returning = false;
    a.lunge = false;
    a.state = "idle";
    a.t = 0;
    a.attack = 0;
    a.pos = { x: a.home.x, y: a.pos.y, z: a.home.z };
  }
}

/** Ouro de um baú, de achado ou de cripta: 6 a 18 moedas (`r` é o sorteio em [0, 1)). */
export const chestGold = (r: number): number => Math.round(6 + r * 12);

/** Virotes de um baú (só sai se a aljava comporta tudo). */
export const CHEST_BOLTS = 10;

/**
 * O baú da cripta: ouro, mais um item sorteado ENTRE OS QUE CABEM (poção se a bolsa tem lugar, dez
 * virotes se a aljava comporta, minério enquanto Bram ainda quer). Se nada cabe, é mais ouro.
 */
function stash(s: Overworld): void {
  let r: number;
  [r, s.rng] = rand(s.rng);
  giveGold(s, chestGold(r));
  const story = s.story;
  const options: { w: number; item: ItemId; n: number }[] = [];
  if (story.items.pocao < story.maxFlasks) options.push({ w: 0.4, item: "pocao", n: 1 });
  if (story.maxBolts - story.items.virote >= CHEST_BOLTS) options.push({ w: 0.4, item: "virote", n: CHEST_BOLTS });
  if (needsOre(story)) options.push({ w: 0.2, item: "minerio", n: 1 });
  [r, s.rng] = rand(s.rng);
  if (options.length === 0) {
    giveGold(s, chestGold(r));
    return;
  }
  let pick = r * options.reduce((sum, o) => sum + o.w, 0);
  const chosen = options.find((o) => (pick -= o.w) < 0) ?? options[options.length - 1];
  give(s, chosen.item, chosen.n);
}

/** O achado: o ouro do baú (menor que o da cripta) e o prêmio do tipo de achado. */
export function rewardFind(s: Overworld, find: Find): void {
  let r: number;
  [r, s.rng] = rand(s.rng);
  giveGold(s, chestGold(r));
  pushStory(s, findReward(s.story, s.stats, find, s.found));
  pushStory(s, concludeChains(s.story, s.found, s.minorsTaken, find.id));
  // o fôlego atual sobe junto com o máximo (senão a barra abre incompleta até regenerar)
  const gain = s.stats.maxStamina - s.player.maxStamina;
  s.player.maxStamina = s.stats.maxStamina;
  if (gain > 0) s.player.stamina = Math.min(s.player.maxStamina, s.player.stamina + gain);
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
      healCrypt(s);
      return null;
    }
    case "chest":
      s.opened.push(pr.id);
      stash(s);
      return null;
    case "find":
      s.found.push(pr.find.id);
      rewardFind(s, pr.find);
      s.events.push({ type: "found", find: pr.find });
      return null;
    case "waymark":
      if (!s.marksRead.includes(pr.id)) {
        s.marksRead.push(pr.id);
        pushStory(s, marcoReward(s.story, s.stats, pr.id, s.marksRead, WAYMARKS.length));
      }
      return null;
    case "minor": {
      const m = minors()[pr.id];
      if (m && !s.minorsTaken.includes(m.id)) {
        // a toca de lobo só vira pega quando os lobos que ela acordou morrem (ver `settleMinors`)
        if (!(m.kind === "toca" && tocaOutcome(m) === "lobos")) s.minorsTaken.push(m.id);
        const r = minorReward(s.story, m, minors(), { found: s.found, marksRead: s.marksRead, minorsTaken: s.minorsTaken, hp: s.player.hp, maxHp: s.player.maxHp, discovered: s.discovered });
        pushStory(s, r.events);
        if (r.effect?.type === "heal") s.player.hp = Math.min(s.player.maxHp, s.player.hp + r.effect.hp);
        else if (r.effect?.type === "wolves") s.awakeDens[m.id] = wakeWolves(s, m, r.effect.n);
        else if (r.effect?.type === "stamina") s.player.stamina = s.player.maxStamina;
      }
      return null;
    }
    case "shrine": {
      // os santuários enchem os frascos uma vez por dia vivido, todos juntos: poção volta a custar ouro
      const near = nearestShrine(s);
      if (near && shrineSpent(s)) {
        s.events.push({ type: "toast", text: "a água de Brumafria já se deu. Volte depois de um dia de estrada." });
        return null;
      }
      // a água dá no máximo SHRINE_REFILL_MAX frascos por visita, qualquer que seja a bolsa (o frasco extra e o +1 dos
      // marcos aumentam o que se carrega, não o que o santuário dá): senão a poção deixa de custar ouro
      const missing = Math.min(s.story.maxFlasks - s.story.items.pocao, SHRINE_REFILL_MAX);
      if (missing > 0) give(s, "pocao", missing);
      if (near) s.shrineAt = s.time;
      s.events.push({ type: "toast", text: `a água do santuário é fria e amarga. Os frascos se enchem (até ${SHRINE_REFILL_MAX}). A água de Brumafria só volta depois de um dia de estrada.` });
      return null;
    }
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

/** Quem espera na tocaia: tipo e ponto (o terceiro do trio é o arqueiro). */
export type Ambusher = { kind: "bandido" | "arqueiro"; x: number; z: number };

/** Põe um bandido de emboscada no mundo: origem -1 (não renasce, e `saveGame` o guarda à parte). */
function spawnAmbusher(s: Overworld, a: Ambusher): void {
  const actor = spawn(s.combat, a.kind, "mundo", a.x, a.z, groundAt(a.x, a.z));
  s.origin[actor.id] = -1;
}

/** A toca era de lobo: `n` lobos acordam em volta dela, já de olho no besteiro (não renascem e não entram no save). Devolve os ids. */
function wakeWolves(s: Overworld, m: Minor, n: number): number[] {
  const ids: number[] = [];
  for (let k = 0; k < n; k++) {
    const a = hash2(m.id, k, 61) * 2 * Math.PI;
    const spot = freeSpot(m.x + Math.cos(a) * 4, m.z + Math.sin(a) * 4);
    const wolf = spawn(s.combat, "lobo", "mundo", spot.x, spot.z, groundAt(spot.x, spot.z));
    wolf.alerted = true;
    s.origin[wolf.id] = -1;
    ids.push(wolf.id);
  }
  return ids;
}

/** Toca de lobo cujos lobos todos morreram vira pega; ervas guardadas viram frasco assim que a bolsa tem lugar. */
function settleMinors(s: Overworld): void {
  for (const [key, ids] of Object.entries(s.awakeDens)) {
    const id = Number(key);
    if (ids.some((a) => s.combat.actors.some((x) => x.id === a && x.state !== "dead"))) continue;
    delete s.awakeDens[id];
    if (!s.minorsTaken.includes(id)) s.minorsTaken.push(id);
    s.events.push({ type: "toast", text: "os lobos da toca não vão mais incomodar ninguém." });
  }
  pushStory(s, squeezeHerbs(s.story));
  // o último elo (ou o achado final) pode ser o que faltava: a cadeia fecha em qualquer ordem
  pushStory(s, concludeChains(s.story, s.found, s.minorsTaken));
}

/** Quem da emboscada ainda está de pé. */
function ambushers(s: Overworld): Ambusher[] {
  return s.combat.actors.flatMap((a): Ambusher[] =>
    s.origin[a.id] === -1 && a.zone === "mundo" && a.state !== "dead" && (a.kind === "bandido" || a.kind === "arqueiro")
      ? [{ kind: a.kind, x: a.home.x, z: a.home.z }]
      : [],
  );
}

/**
 * A carta de Ilse sai do lago; no caminho da torre, alguém espera: dois bandidos e um arqueiro.
 * Se Hakon avisou antes (flag `hakonAvisou`), um dos bandidos saiu pra ver a fumaça e sobram dois.
 */
function ambush(s: Overworld): void {
  if (s.story.flags.emboscada) return;
  s.story.flags.emboscada = true;
  const a = place("lago");
  const b = place("torre");
  const mid = { x: a.x + (b.x - a.x) * 0.62, z: a.z + (b.z - a.z) * 0.62 };
  const plan: { kind: Ambusher["kind"]; slot: number }[] = [
    { kind: "bandido", slot: 0 },
    ...(s.story.flags.hakonAvisou ? [] : [{ kind: "bandido" as const, slot: 1 }]),
    { kind: "arqueiro", slot: 2 },
  ];
  for (const { kind, slot } of plan) {
    const spot = freeSpot(mid.x + (slot - 1) * 5, mid.z + (slot % 2) * 6);
    spawnAmbusher(s, { kind, x: spot.x, z: spot.z });
  }
}

/** Escolhe a opção `i` da conversa aberta. */
export function chooseDialogue(s: Overworld, i: number): void {
  if (!s.talk) return;
  const r = chooseTalk(s.story, s.talk, i, { found: s.found });
  s.talk = r.talk;
  pushStory(s, r.events);
  if (s.story.items.carta > 0) ambush(s);
}

/**
 * A vida depois de escolher uma vantagem: a regra de cura do nível. Subir de nível NÃO cura tudo (isso era uma
 * cura grátis a cada nível, que sozinha pagava ~5 poções por partida): só cura o que a vantagem soma de vida
 * máxima (o "couro reforçado" cura os 30 que acrescenta; as outras não curam nada).
 */
export function perkHealed(hp: number, maxHp: number, maxHpGain: number): number {
  return Math.min(maxHp, hp + Math.max(0, maxHpGain));
}

/** Gasta um nível numa das vantagens oferecidas. */
export function choosePerk(s: Overworld, i: number): boolean {
  const up = upgradeById(s.perkOffers[i] ?? "");
  if (!up || s.story.pendingPerks <= 0) return false;
  const hpBefore = s.player.maxHp;
  up.apply(s.stats);
  const p = s.player;
  p.maxHp = s.stats.maxHp;
  p.stamina = Math.min(s.stats.maxStamina, p.stamina + Math.max(0, s.stats.maxStamina - p.maxStamina));
  p.maxStamina = s.stats.maxStamina;
  p.hp = perkHealed(p.hp, p.maxHp, p.maxHp - hpBefore);
  // no mundo aberto o frasco é a poção da bolsa: a vantagem sobe o teto da bolsa de vez (e o frasco novo já vem cheio)
  s.story.maxFlasks = s.stats.maxFlasks;
  if (up.id === "flask") give(s, "pocao", 1);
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
  d.stats = { ...s.stats, boltDamage: duelBoltDamage(s.stats.boltDamage, s.story.boltBonus, s.story.flags.pedraAcordada === true) };
  d.round = s.dragons + 1;
  d.dmgTaken = damageTakenMult(s.story);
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
      pushStory(s, notify(s.story, { type: "duelWon", round: s.dragons })); // dragons já subiu: é a rodada do abatido
      giveGold(s, dragonGold(s.dragons)); // só o primeiro paga ouro; a linhagem não vira fazenda: o que fica é a escama e o XP
      s.story.scales += 1;
      s.events.push({
        type: "prize",
        id: "escama",
        name: "Escama de dragão",
        text: `o dragão deixa uma escama. Você guarda ${scalesHeld(s.story)}.`,
        n: scalesHeld(s.story),
      });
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
  if (e.kind === "guardiao" && !s.story.flags.manopla) {
    // o prêmio do Guardião: permanente, não rende em baú nem em achado
    s.story.flags.manopla = true;
    s.events.push({
      type: "prize",
      id: "manopla",
      name: "Manopla do Guardião",
      text: "a Manopla do Guardião é sua: você apanha 15% menos, pra sempre.",
      n: 1,
    });
  }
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

/** Lobo e bandido de estrada (`respawnsAt`) voltam dias depois, se o besteiro não está por perto. */
function repopulate(s: Overworld): void {
  if (s.fallen.length === 0) return;
  const due = s.time - RESPAWN_DAYS * DAY_SECONDS;
  const p = s.player.pos;
  let changed = false;
  const keep: Fallen[] = [];
  for (const f of s.fallen) {
    if (f.t > due || !respawnsAt(f.kind, f.x, f.z) || Math.hypot(f.x - p.x, f.z - p.z) < 140) {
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
  if (s.hours < s.prevHours - 12) s.day += 1; // passou da meia-noite (esperar uma hora também conta)
  s.prevHours = s.hours;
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
  for (const e of stepPlayer(p, inp, dt, env, !s.combat.bow.loaded)) s.events.push({ type: e });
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
  settleMinors(s);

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

    repopulate(s);
  }
  s.prompt = findPrompt(s);
}

/**
 * Os `?` do mapa: achados de que o besteiro ouviu falar e ainda não revirou, com a posição
 * arredondada pra uma grade de `HINT_GRID` m (centro da célula): "por aqui", nunca o ponto exato.
 */
export function hintedFinds(s: Pick<Overworld, "story" | "found">): { id: number; x: number; z: number }[] {
  const snap = (v: number): number => (Math.floor(v / HINT_GRID) + 0.5) * HINT_GRID;
  return finds()
    .filter((f) => s.story.heardHints.includes(f.id) && !s.found.includes(f.id))
    .map((f) => ({ id: f.id, x: snap(f.x), z: snap(f.z) }));
}

/** Miúdos (elos de uma cadeia) de que um bilhete falou e que ainda não foram pegos, aproximados pra grade de `HINT_GRID`. */
export function hintedMinors(s: Pick<Overworld, "story" | "minorsTaken">): { id: number; x: number; z: number }[] {
  const snap = (v: number): number => (Math.floor(v / HINT_GRID) + 0.5) * HINT_GRID;
  return minors().flatMap((m) => (s.story.heardMinors.includes(m.id) && !s.minorsTaken.includes(m.id) ? [{ id: m.id, x: snap(m.x), z: snap(m.z) }] : []));
}

/** Marcos de beira de vale de que um bilhete falou e que ainda não foram lidos, também aproximados pra grade de `HINT_GRID`. */
export function hintedMarks(s: Pick<Overworld, "story" | "marksRead">): { id: number; x: number; z: number }[] {
  const snap = (v: number): number => (Math.floor(v / HINT_GRID) + 0.5) * HINT_GRID;
  return WAYMARKS.flatMap((m, id) => (s.story.heardMarks.includes(id) && !s.marksRead.includes(id) ? [{ id, x: snap(m.x), z: snap(m.z) }] : []));
}

/** Os pontos que marcas de batedor revelaram e ainda não foram descobertos, achados nem lidos (o mapa e a bússola desenham um `?` em cada). */
export const scoutedNow = (s: Pick<Overworld, "story" | "discovered" | "found" | "marksRead">): Scouted[] =>
  scoutedPoints(s.story, { discovered: s.discovered, found: s.found, marksRead: s.marksRead });

/**
 * Os perigos que o laço marcou e que ainda existem: a matilha com algum lobo de pé (os da mata moram no centro dela, o
 * `home`; os que voltam depois de alguns dias a fazem voltar ao mapa) e a toca de lobo ainda não esvaziada. Matilha toda
 * caída e toca esvaziada saem do mapa: `%` é aviso de perigo, e onde não há mais perigo ele mentiria.
 */
export function dangersNow(s: Pick<Overworld, "story" | "combat" | "minorsTaken" | "awakeDens">): { x: number; z: number }[] {
  const wolfAlive = (id: number): boolean => s.combat.actors.some((a) => a.id === id && a.state !== "dead");
  const tocas = minors().filter((m) => m.kind === "toca" && tocaOutcome(m) === "lobos");
  return s.story.dangers.filter((d) => {
    if (PACKS.some(([x, z]) => x === d.x && z === d.z)) {
      return s.combat.actors.some((a) => a.kind === "lobo" && a.zone === "mundo" && a.state !== "dead" && a.home.x === d.x && a.home.z === d.z);
    }
    const toca = tocas.find((m) => m.x === d.x && m.z === d.z);
    if (!toca) return true; // um ponto que não conhecemos: deixa como está
    if (s.minorsTaken.includes(toca.id)) return false;
    const awake = s.awakeDens[toca.id];
    return awake === undefined || awake.some(wolfAlive);
  });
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
  // versão da regra do frasco dos marcos (`MARCOS_RULE`); save de antes dela não tem o campo e vale 0 (`migrateMarcos`)
  marcos: z.number().int().min(0).default(0),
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
  // campos novos: marcos de beira de vale lidos e miúdos pegos
  marksRead: z.array(z.number().int().min(0)).default([]),
  minorsTaken: z.array(z.number().int().min(0)).default([]),
  fallen: z.array(z.object({ origin: z.number().int(), t: z.number() })),
  sack: z
    .object({
      x: z.number().finite(),
      z: z.number().finite(),
      gold: z.number().int().min(0),
      // campo novo: o saco de antes ficava sempre no vale
      zone: z.enum(["mundo", "cripta"]).default("mundo"),
    })
    .nullable(),
  // campos novos: dia de jogo e quando cada santuário deu a água pela última vez
  day: z.number().int().min(0).default(0),
  // `shrineDay` (dia do relógio) de saves antigos é ignorado: todos os santuários nascem prontos
  // um número (relógio único); save antigo trazia um por santuário (registro), de que se usa o mais recente
  shrineAt: z.union([z.number().finite().min(0), z.record(z.string(), z.number().finite().min(0))]).nullable().default(null),
  // campo novo (saves antigos não têm): quem da emboscada ainda está de pé
  ambush: z.array(z.object({ kind: z.enum(["bandido", "arqueiro"]), x: z.number().finite(), z: z.number().finite() })).default([]),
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
 * da briga. Guarda também quem já caiu, pra carregar não repovoar o vale, e quem da emboscada
 * ainda está de pé, pra carregar não desarmar a tocaia.
 *
 * Salvar não escapa da morte: quem está morto (tela de morte) ou no meio de um duelo ainda não
 * vencido é salvo como quem perdeu: ouro com a taxa da morte, saco onde cairia, acordando no
 * santuário com a vida cheia. Recarregar dá exatamente o que `respawn` daria, nem mais nem menos.
 */
export function saveGame(s: Overworld): string {
  const door = barrowDoor();
  const c = summit();
  const lost = s.dead || (s.zone === "duelo" && s.duelOverT < 0);
  const d = lost ? deathOutcome(s) : null;
  const pos = d
    ? d.home
    : s.zone === "mundo"
      ? { x: s.player.pos.x, z: s.player.pos.z }
      : s.zone === "cripta"
        ? { x: door.x, z: door.z }
        : { x: c.x + DUEL_TRIGGER + 8, z: c.z };
  const story = d ? { ...s.story, gold: s.story.gold - d.lost, scalesLost: s.story.scalesLost + d.scaleLost } : s.story;
  return JSON.stringify({
    v: 2,
    marcos: MARCOS_RULE,
    story: saveStory(story),
    pos,
    yaw: s.player.yaw,
    time: s.time,
    hours: s.hours,
    hp: d ? s.player.maxHp : Math.max(1, s.player.hp),
    dragons: s.dragons,
    discovered: s.discovered,
    opened: s.opened,
    found: s.found,
    marksRead: s.marksRead,
    minorsTaken: s.minorsTaken,
    fallen: s.fallen.map((f) => ({ origin: f.origin, t: f.t })),
    sack: d ? d.sack : s.sack,
    day: s.day,
    shrineAt: s.shrineAt,
    ambush: ambushers(s),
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
  // a bolsa de poções acompanha os frascos das vantagens (save de antes da bolsa não a guardava)
  story.maxFlasks = Math.max(story.maxFlasks, s.stats.maxFlasks);
  s.time = r.data.time;
  s.hours = r.data.hours % 24;
  s.dragons = r.data.dragons;
  s.discovered = r.data.discovered.filter(isPlace);
  s.opened = r.data.opened;
  s.found = r.data.found;
  s.marksRead = r.data.marksRead;
  pushStory(s, migrateMarcos(story, s.stats, s.marksRead, r.data.marcos)); // o frasco dos marcos de um save sem versão, uma vez
  s.minorsTaken = r.data.minorsTaken;
  s.sack = r.data.sack;
  s.day = r.data.day;
  const at = r.data.shrineAt;
  s.shrineAt = typeof at === "object" && at !== null ? (Object.values(at).length > 0 ? Math.max(...Object.values(at)) : null) : at;
  s.prevHours = s.hours;
  // save de antes das escamas: cada dragão abatido já deixou a sua
  story.scales = Math.max(story.scales, s.dragons);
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
  // a tocaia da carta: quem ainda estava de pé volta pro mesmo lugar
  for (const a of r.data.ambush) spawnAmbusher(s, a);
  return s;
}
