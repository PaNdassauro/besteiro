/**
 * Combate do mundo aberto (e da cripta): inimigos com IA, a besta do besteiro fora da arena,
 * virotes e flechas. Puro: sem DOM, sem three. O integrador chama `stepCombat` uma vez por
 * passo fixo (dt = 1/120), depois de `stepPlayer`.
 */
import { wrapAngle, yawTo } from "../hud";
import { bodyCenter, eyePos, lookDir, type Input, type Player } from "../player";
import { T } from "../tuning";
import type { Stats } from "../upgrades";
import { add, clamp, lerp, rand, scale, segSphere, v3, type V3 } from "../vec";
import { groundAt, slopeField, waterLevel } from "../world/field";
import { HALF, place } from "../world/layout";
import { world } from "../world/world";

export type Zone = "mundo" | "cripta";
export type ActorKind = "lobo" | "bandido" | "arqueiro" | "chefe" | "morto" | "guardiao";
export type ActorState = "idle" | "wander" | "chase" | "windup" | "strike" | "recover" | "aim" | "dead";
/** O tipo do golpe em preparo ou em curso: o golpe comum, o bote (investida curta) e o esmagão do guardião. */
export type Blow = "golpe" | "bote" | "esmagao";

export type Actor = {
  id: number;
  kind: ActorKind;
  zone: Zone;
  pos: V3; // pés
  yaw: number; // mesma convenção do besteiro (0 olha pra -z)
  hp: number;
  maxHp: number;
  state: ActorState;
  t: number; // tempo no estado atual
  home: { x: number; z: number }; // onde mora; desiste da caça longe daqui
  alerted: boolean;
  struck: boolean; // o golpe atual já acertou
  // só pro desenho:
  stride: number; // metros andados (fase do passo)
  speed: number; // velocidade horizontal agora
  attack: number; // 0 parado … 1 na hora do golpe (sobe no preparo, cai na recuperação)
  hurtT: number; // > 0 logo depois de apanhar
  deadT: number; // segundos desde a morte (0 em vida)
  seed: number;
  /** Golpes já dados: a cada terceiro, o guardião esmaga o chão. */
  swings?: number;
  /** Desistiu da caça: invulnerável e se curando até chegar em casa (o desenho pode mostrar pálido). */
  returning: boolean;
  /** Tipo do golpe enquanto `state` é windup ou strike (null fora disso): o desenho lê pra mostrar o aviso. */
  blow: Blow | null;
  /** Raio (m) da área do golpe em preparo: SLAM_R no esmagão, 0 nos outros. */
  blowR: number;
  /** O golpe em curso é um bote (investida). */
  lunge: boolean;
  /** Segundos até o bandido ou o chefe poder dar outro bote. */
  lungeCd: number;
};

export type ActorDef = {
  name: string;
  hp: number;
  speed: number;
  damage: number;
  reach: number; // melee: alcance do golpe; arqueiro: alcance máximo do tiro
  radius: number;
  height: number;
  sight: number;
  /** Experiência do abate (a única fonte: `story.ts` lê daqui). */
  xp: number;
  windup: number; // preparo do golpe (mira, no arqueiro)
  recover: number;
  ranged: boolean;
};

export const ACTOR: Record<ActorKind, ActorDef> = {
  lobo: { name: "Lobo", hp: 30, speed: 8.5, damage: 9, reach: 2.6, radius: 0.45, height: 0.9, sight: 30, xp: 12, windup: 0.35, recover: 0.8, ranged: false },
  bandido: { name: "Bandido", hp: 60, speed: 5, damage: 14, reach: 1.9, radius: 0.5, height: 1.8, sight: 30, xp: 20, windup: 0.55, recover: 1.0, ranged: false },
  arqueiro: { name: "Arqueiro", hp: 45, speed: 4.8, damage: 11, reach: 26, radius: 0.5, height: 1.8, sight: 45, xp: 22, windup: 1.1, recover: 1.2, ranged: true },
  chefe: { name: "Chefe dos bandidos", hp: 220, speed: 4.6, damage: 24, reach: 2.6, radius: 0.7, height: 2.0, sight: 35, xp: 80, windup: 0.8, recover: 1.3, ranged: false },
  morto: { name: "Morto", hp: 110, speed: 3.2, damage: 18, reach: 2.0, radius: 0.5, height: 1.8, sight: 22, xp: 28, windup: 0.9, recover: 1.2, ranged: false },
  guardiao: { name: "Guardião de Ossofundo", hp: 420, speed: 3.6, damage: 30, reach: 3.2, radius: 1.0, height: 3.0, sight: 40, xp: 120, windup: 1.0, recover: 1.5, ranged: false },
};

/**
 * O lobo é desenhado maior do que o corpo da regra e cresce com a distância: a 20 m um lobo de 0,9 m tem 2 × 3
 * células e se lê como moita. De perto, ×`near`; de `to` metros em diante, ×`far`. A caixa de acerto do virote
 * acompanha o desenho só até `WOLF_HIT_MAX` (`hitBox`): de longe o desenho é maior que o que se acerta, pra o lobo não
 * cair de graça antes do contato. Colisão de corpo, alcance do bote e IA seguem o corpo da regra.
 */
export const WOLF_DRAW = { near: 1.3, far: 2, from: 6, to: 24 } as const;
export function wolfDrawScale(dist: number): number {
  const t = Math.min(1, Math.max(0, (dist - WOLF_DRAW.from) / (WOLF_DRAW.to - WOLF_DRAW.from)));
  return WOLF_DRAW.near + (WOLF_DRAW.far - WOLF_DRAW.near) * t * t * (3 - 2 * t);
}

/**
 * Caixa de acerto do lobo: uma CÁPSULA horizontal do ombro à anca (na direção do yaw), escalada por `wolfDrawScale`. A ×1
 * o corpo desenhado tem ~2,2 m do focinho à ponta da cauda: a cápsula (raio 0,6, eixo a 0,55 m do centro pra cada lado, a
 * 0,62 m do chão) cobre de ponta a ponta e não tem cintura (três esferas deixavam um vão na beira de cima e de baixo entre elas).
 */
export const WOLF_BODY = { span: 0.55, y: 0.62, r: 0.6 } as const;
/** Escala máxima da caixa de acerto do lobo (o desenho passa disso a longe: ×2 a 24 m, mas a esfera para em ×1,4). */
export const WOLF_HIT_MAX = 1.2;
/** Escala da caixa de acerto do lobo a `dist` m do besteiro: a do desenho, até `WOLF_HIT_MAX`. */
export const wolfHitScale = (dist: number): number => Math.min(WOLF_HIT_MAX, wolfDrawScale(dist));

/**
 * A cápsula de acerto de um lobo (eixo do ombro `a` à anca `b`) com os pés em `feet`, olhando pra `yaw`, a `dist` m do besteiro.
 * As PONTAS seguem o desenho (`wolfDrawScale`: quem mira o meio da cabeça ou da anca que vê acerta); só o RAIO para em
 * `WOLF_HIT_MAX` (de longe o desenho engorda mais que o que se acerta).
 */
export function wolfCapsule(feet: V3, yaw: number, dist: number): { a: V3; b: V3; r: number } {
  const k = wolfDrawScale(dist);
  const r = WOLF_BODY.r * wolfHitScale(dist);
  const fx = -Math.sin(yaw) * WOLF_BODY.span * k;
  const fz = -Math.cos(yaw) * WOLF_BODY.span * k;
  const y = feet.y + WOLF_BODY.y * k;
  return { a: v3(feet.x + fx, y, feet.z + fz), b: v3(feet.x - fx, y, feet.z - fz), r };
}

/** Altura e raio de acerto do virote contra um bicho a `dist` m do besteiro (o lobo: só o alcance do teste; o corpo é `wolfCapsule`). */
export function hitBox(kind: ActorKind, dist: number): { height: number; radius: number } {
  const def = ACTOR[kind];
  const k = kind === "lobo" ? wolfHitScale(dist) : 1;
  return { height: def.height * k, radius: def.radius * k };
}

/**
 * Altura (acima dos pés) a partir da qual o virote é crítico: os 22% de cima do corpo. A do lobo é a dos 22% de cima
 * da caixa de acerto (as esferas), não a do desenho nem a da regra: com a altura da regra (0,9 m) a
 * linha do crítico ficava ABAIXO do centro da esfera e quem mira no meio do lobo desenhado acertava crítico 3 vezes em 4.
 */
export function critHeight(kind: ActorKind, dist: number): number {
  if (kind === "lobo") return (WOLF_BODY.y * wolfDrawScale(dist) + WOLF_BODY.r * wolfHitScale(dist)) * CRIT_FRAC;
  return ACTOR[kind].height * CRIT_FRAC;
}

/** Os virotes do besteiro. */
export type Shot = { pos: V3; vel: V3; ttl: number; stuck: boolean; dmg: number; focus: boolean; /** lasca do leque: não volta pra aljava */ splinter?: boolean };
/** As flechas dos inimigos. */
export type Arrow = { pos: V3; vel: V3; ttl: number; dmg: number };
export type Combat = {
  actors: Actor[];
  shots: Shot[];
  arrows: Arrow[];
  bow: { loaded: boolean; reloadT: number; kick: number };
  rng: number;
  nextId: number;
  /** Zona do último passo: ao trocar, virotes e flechas no ar somem. */
  zone?: Zone;
  /** O gatilho estava apertado no passo anterior (um "sem virote" por aperto). */
  trigger?: boolean;
};

/** Como a zona atual se apresenta ao combate (o integrador passa o mundo ou a cripta). */
export type Arena = {
  ground(x: number, z: number): number;
  blocked(x: number, z: number, r: number): boolean;
  resolve(pos: { x: number; z: number }, r: number): void;
};

export type CombatEvent =
  | { type: "shot"; focus: boolean; /** com mira: o virote sai exato */ aimed: boolean }
  | { type: "reloaded" }
  | { type: "noAmmo" }
  | { type: "hit"; pos: V3; dmg: number; crit: boolean; kind: ActorKind; id: number; /** o virote fica no corpo e volta no saque (lasca não) */ back: boolean }
  | { type: "kill"; kind: ActorKind; pos: V3; id: number }
  | { type: "alert"; kind: ActorKind }
  /** Uma matilha passou a caçar o besteiro a mais de `HOWL_MIN_DIST` m: o uivo, uma vez por caça, de onde o lobo estava. */
  | { type: "howl"; pos: V3 }
  /** A caça começou de PERTO (até `HOWL_MIN_DIST` m): um rosnado, uma vez por caça, de onde o lobo estava. */
  | { type: "growl"; pos: V3 }
  | { type: "windup"; kind: ActorKind; blow: Blow; /** raio da área (esmagão) ou 0 */ r: number; /** duração do preparo, em s */ dur: number }
  | { type: "swing"; kind: ActorKind; blow: Blow; r: number }
  | { type: "arrow" }
  | { type: "boltPickup"; n: number };

export type CombatCtx = {
  player: Player;
  input: Input;
  stats: Stats;
  zone: Zone;
  arena: Arena;
  ammo: number; // virotes na aljava
  boltBonus: number; // dano fixo somado a cada virote
  /** Fere o besteiro (o integrador aplica esquiva / iframes). Devolve se acertou. */
  hurt(dmg: number): boolean;
  dt: number;
};

/** O mundo aberto como o combate o enxerga (relevo e colisão de Brumafria). */
export const WORLD_ARENA: Arena = {
  ground: groundAt,
  blocked: (x, z, r) => world().colliders.blocked(x, z, r),
  resolve: (pos, r) => {
    world().colliders.resolve(pos, r);
  },
};

// --- números ---------------------------------------------------------------------------------
const ACTIVE_R = 110; // só pensa quem está até aqui do besteiro
const LEASH = 70; // longe assim de casa, desiste da caça
const RETURN_OK = 60; // voltando pra casa, só repara no besteiro abaixo disso (evita pisca-pisca)
const WANDER_R = 12; // além disso do lar, o passeio vira volta pra casa
const PACK_R = 18; // alerta que se espalha pelo bando
/** A matilha de lobos (mesmo lar) acorda junta a até esta distância (m): um virote que acerta ou passa a menos de `WOLF_NEAR_MISS` alerta todos. */
export const WOLF_PACK_R = 40;
export const WOLF_NEAR_MISS = 3;
/** O uivo só sai se a matilha começa a caçar de mais longe que isto (m): de perto o lobo já está em cima, e uivar seria enfeite. */
export const HOWL_MIN_DIST = 18;
/** O lobo alertado a mais disto do besteiro (m) corre reto no bote: só espreita de viés de perto. */
export const WOLF_RUSH_FAR = 20;
const CORPSE_T = 40;
const HURT_T = 0.25;
const CONE = (50 * Math.PI) / 180; // meio ângulo de um cone de 100°
const ARROW_SPEED = 38;
const ARROW_G = 9;
const ARROW_TTL = 4;
const PICKUP_R = 1.2;
const CRIT_FRAC = 0.78; // os 22% de cima do corpo
/** Raio do esmagão do guardião (m). */
export const SLAM_R = 5;
/** Preparo do esmagão: mais longo que o do golpe comum, pra dar tempo de sair do raio. */
export const SLAM_WINDUP = 1.6;
/** Erro angular máximo (rad, por eixo) do tiro sem mira; com mira o virote sai exato. */
export const HIP_SPREAD = 0.035;
/** Quem desiste da caça se cura nesta fração da vida por segundo, voltando pra casa. */
const RETURN_HEAL = 0.125;
const HOME_R = 3; // "em casa": a esta distância do lar acaba a invulnerabilidade
const RETURN_MAX_T = 45; // passou disso preso no caminho, a invulnerabilidade acaba
/** A flecha do arqueiro adianta esta fração do movimento do alvo. */
const ARROW_LEAD = 0.5;
/** O bote de bandido e chefe: alcance extra além do golpe, distância andada, preparo, duração, descanso extra e espera. */
const BOTE: Partial<Record<ActorKind, { range: number; dist: number; windup: number; t: number; recover: number; cooldown: number }>> = {
  bandido: { range: 3.5, dist: 5, windup: 0.5, t: 0.28, recover: 0.4, cooldown: 4 },
  chefe: { range: 4, dist: 5.5, windup: 0.6, t: 0.3, recover: 0.4, cooldown: 4.5 },
};
/** O lobo que espreita anda a este ângulo da linha até o besteiro (0,4 rad ≈ 23°: mais que isso o besteiro em fuga nunca é alcançado; o resto do viés é do desenho), fechando nos últimos metros. */
export const FLANK_ANGLE = 0.4;
/** Giro extra do corpo que o desenho acrescenta ao viés do rumo (rad): o rumo real só pode desviar um pouco, senão o lobo nunca alcança quem foge. */
export const FLANK_BODY = 0.45;
const FLANK_RAMP = 2; // metros, além do alcance do bote, em que o ângulo vai de 0 ao máximo
const FLANK_CLOSE = 1.2; // metros além do alcance do golpe em que a espiral já fechou (vai reto pro bote)
/** Quanto ao lado o lobo espreita, de -1 a 1 (o sinal é o lado da espiral, fixo por lobo): 0 junto do bote, cheio a partir de `FLANK_RAMP` além. */
export function flankTurn(a: Actor, d: number): number {
  const k = clamp((d - (ACTOR.lobo.reach + FLANK_CLOSE)) / FLANK_RAMP, 0, 1);
  return a.seed % 2 === 0 ? k : -k;
}
const LUNGE_DIST = 3; // o bote do lobo anda ~3 m durante o golpe
const LUNGE_T = 0.3;
const STRIKE_T = 0.12;
const MAX_VERTICAL = 2.2; // golpe corpo a corpo não alcança quem está mais alto/baixo que isso

const TURN: Record<ActorKind, number> = { lobo: 10, bandido: 6, arqueiro: 6, chefe: 5, morto: 4, guardiao: 3 };

type Faction = "lobos" | "homens" | "mortos";
const FACTION: Record<ActorKind, Faction> = {
  lobo: "lobos",
  bandido: "homens",
  arqueiro: "homens",
  chefe: "homens",
  morto: "mortos",
  guardiao: "mortos",
};

function rnd(c: Combat): number {
  const [x, next] = rand(c.rng);
  c.rng = next;
  return x;
}

export function createCombat(seed: number): Combat {
  return {
    actors: [],
    shots: [],
    arrows: [],
    bow: { loaded: true, reloadT: 0, kick: 0 },
    rng: seed,
    nextId: 1,
    zone: "mundo",
    trigger: false,
  };
}

export function spawn(c: Combat, kind: ActorKind, zone: Zone, x: number, z: number, y: number): Actor {
  const def = ACTOR[kind];
  const a: Actor = {
    id: c.nextId++,
    kind,
    zone,
    pos: v3(x, y, z),
    yaw: rnd(c) * Math.PI * 2 - Math.PI,
    hp: def.hp,
    maxHp: def.hp,
    state: "idle",
    t: 0,
    home: { x, z },
    alerted: false,
    struck: false,
    stride: 0,
    speed: 0,
    attack: 0,
    hurtT: 0,
    deadT: 0,
    seed: Math.floor(rnd(c) * 1e6),
    swings: 0,
    returning: false,
    blow: null,
    blowR: 0,
    lunge: false,
    lungeCd: 0,
  };
  c.actors.push(a);
  return a;
}

// --- o mundo aberto povoado ------------------------------------------------------------------
// pontos de mata (forestAt alto), longe de estrada, água e lugares
// Cada matilha mora numa clareira de orla (mata a menos de 30 m, chão aberto em volta): no miolo da mata o lobo
// ficava atrás das árvores e só se via quando já estava em cima (`packs em clareira` no teste).
export const PACKS: readonly (readonly [number, number])[] = [
  [-146, 36],
  [126, 118],
  [-61, -140],
  [156, -245],
  [-209, 171],
  [90, 250], // a mata do norte não tem clareira por perto: esta é a matilha do miolo (tirá-la dali abre um vazio de 52 m)
  [-28, -77],
];

/** Povoa o mundo aberto (zona "mundo"). Posições sorteadas com a semente do combate. */
export function spawnWorld(c: Combat): void {
  const w = world();
  const vau = place("vau");
  const start = place("estrada");
  const ok = (x: number, z: number): boolean =>
    Math.abs(x) < HALF - 12 &&
    Math.abs(z) < HALF - 12 &&
    Math.hypot(x - vau.x, z - vau.z) >= 45 &&
    Math.hypot(x - start.x, z - start.z) >= 40 &&
    waterLevel(x, z) === null &&
    slopeField(x, z) < 1 &&
    !w.colliders.blocked(x, z, 0.6);

  /** Põe um bicho num ponto livre a rMin..rMax de (cx, cz); o raio abre se não achar lugar. */
  const put = (kind: ActorKind, cx: number, cz: number, rMin: number, rMax: number): Actor | null => {
    for (let i = 0; i < 60; i++) {
      const ang = rnd(c) * Math.PI * 2;
      const r = rMin + rnd(c) * (rMax - rMin) * (1 + i / 15);
      const x = cx + Math.cos(ang) * r;
      const z = cz + Math.sin(ang) * r;
      if (!ok(x, z)) continue;
      const a = spawn(c, kind, "mundo", x, z, groundAt(x, z));
      a.t = rnd(c) * 3; // os bichos não trocam de passo todos juntos
      return a;
    }
    return null;
  };

  // matilhas nas matas: o lar é o centro do bando, pra ficarem juntos
  for (const [cx, cz] of PACKS) {
    const n = 3 + Math.floor(rnd(c) * 2);
    for (let i = 0; i < n; i++) {
      const a = put("lobo", cx, cz, 0, 5);
      if (a) a.home = { x: cx, z: cz };
    }
  }

  // Forte Quebrado
  const f = place("forte");
  for (let i = 0; i < 5; i++) put("bandido", f.x, f.z, 8, 20);
  for (let i = 0; i < 3; i++) put("arqueiro", f.x, f.z, 10, 18);
  put("chefe", f.x, f.z - 6, 5, 9);

  // emboscada na estrada
  for (let i = 0; i < 2; i++) put("bandido", 100, -30, 0, 6);
  put("arqueiro", 100, -30, 8, 12);

  // mortos em volta do túmulo (fora do monte)
  const t = place("tumulo");
  for (let i = 0; i < 4; i++) put("morto", t.x, t.z, 15, 24);

  // dois bandidos perto da mina
  const m = place("mina");
  for (let i = 0; i < 2; i++) put("bandido", m.x, m.z + 25, 0, 5);
}

// --- geometria -------------------------------------------------------------------------------
/** O menor t entre os que tocaram (null se nenhum). */
/** Menor distância do ponto `p` ao segmento a→b. */
function segPointDist(a: V3, b: V3, p: V3): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const l2 = dx * dx + dy * dy + dz * dz;
  const u = l2 < 1e-12 ? 0 : clamp(((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / l2, 0, 1);
  return Math.hypot(a.x + dx * u - p.x, a.y + dy * u - p.y, a.z + dz * u - p.z);
}


/**
 * Primeiro t em [0,1] em que o segmento a→b toca a cápsula de eixo p→q e raio r (a distância do ponto do segmento ao eixo
 * é convexa em t: acha o mínimo por busca ternária e, se ele cabe no raio, o primeiro t por bisseção). Começar dentro é t = 0.
 */
export function segAxisCapsule(a: V3, b: V3, p: V3, q: V3, r: number): number | null {
  const gap = (t: number): number => segPointDist(p, q, lerp(a, b, t)) - r;
  if (gap(0) <= 0) return 0;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 40; i++) {
    const m1 = lo + (hi - lo) / 3;
    const m2 = hi - (hi - lo) / 3;
    if (gap(m1) < gap(m2)) hi = m2;
    else lo = m1;
  }
  const tMin = (lo + hi) / 2;
  if (gap(tMin) > 0) return null;
  let l = 0;
  let h = tMin; // gap(0) > 0 e gap(tMin) <= 0: a raiz está entre os dois
  for (let i = 0; i < 40; i++) {
    const m = (l + h) / 2;
    if (gap(m) > 0) l = m;
    else h = m;
  }
  return h;
}

/** Primeiro t em [0,1] em que o segmento a→b toca a cápsula (pés→cabeça, raio r). */
export function segCapsule(a: V3, b: V3, feet: V3, height: number, r: number): number | null {
  const ts: number[] = [];
  const caps: (number | null)[] = [
    segSphere(a, b, feet, r),
    segSphere(a, b, { x: feet.x, y: feet.y + height, z: feet.z }, r),
  ];
  for (const t of caps) if (t !== null) ts.push(t);

  // o tronco: cilindro vertical entre os pés e a cabeça
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const mx = a.x - feet.x;
  const mz = a.z - feet.z;
  const inside = (t: number): boolean => {
    const y = a.y + (b.y - a.y) * t;
    return y >= feet.y && y <= feet.y + height;
  };
  const cc = mx * mx + mz * mz - r * r;
  if (cc <= 0) {
    if (inside(0)) ts.push(0);
  } else {
    const aa = dx * dx + dz * dz;
    const bb = mx * dx + mz * dz;
    if (aa > 1e-12 && bb < 0) {
      const disc = bb * bb - aa * cc;
      if (disc >= 0) {
        const t = (-bb - Math.sqrt(disc)) / aa;
        if (t >= 0 && t <= 1 && inside(t)) ts.push(t);
      }
    }
  }
  return ts.length > 0 ? Math.min(...ts) : null;
}

const hdist = (ax: number, az: number, bx: number, bz: number): number => Math.hypot(ax - bx, az - bz);

// --- dano e alerta ---------------------------------------------------------------------------
const calm = (a: Actor): boolean => a.state === "idle" || a.state === "wander";

/** Avisa o bando (mesma facção, até PACK_R de distância): ficam alertas e partem pra caça. */
function alertMates(c: Combat, a: Actor): void {
  for (const m of c.actors) {
    if (m === a || m.zone !== a.zone || m.state === "dead" || m.returning || FACTION[m.kind] !== FACTION[a.kind]) continue;
    // a matilha (lobos do mesmo lar) acorda junta a até WOLF_PACK_R; os outros bandos, a PACK_R
    const sameDen = a.kind === "lobo" && m.home.x === a.home.x && m.home.z === a.home.z;
    if (hdist(m.pos.x, m.pos.z, a.pos.x, a.pos.z) > (sameDen ? WOLF_PACK_R : PACK_R)) continue;
    m.alerted = true;
    if (calm(m)) {
      m.state = "chase";
      m.t = 0;
    }
  }
}

/** Alguém da matilha (mesmo lar) já está caçando? Então a caça não é nova e o uivo já saiu. */
const packHunting = (c: Combat, a: Actor): boolean =>
  c.actors.some((m) => m !== a && m.kind === "lobo" && m.zone === a.zone && m.state !== "dead" && !m.returning && !calm(m) && m.home.x === a.home.x && m.home.z === a.home.z);

/**
 * A matilha começa a caçar: uma vez por caça sai um aviso, de onde o lobo estava. A mais de `HOWL_MIN_DIST` m do
 * besteiro (`from`) é o uivo; mais perto, um rosnado (o lobo que vinha por trás, a 12 m, chegava sem som nenhum).
 */
function maybeHowl(c: Combat, a: Actor, ev: CombatEvent[], from: { x: number; z: number }): void {
  if (a.kind !== "lobo" || packHunting(c, a)) return;
  ev.push({ type: hdist(a.pos.x, a.pos.z, from.x, from.z) <= HOWL_MIN_DIST ? "growl" : "howl", pos: { ...a.pos } });
}

/** Reparou no besteiro (ou apanhou): caça, e avisa o bando. `from` é onde o besteiro está. */
function provoke(c: Combat, a: Actor, ev: CombatEvent[], from: { x: number; z: number }): void {
  if (a.returning) return; // voltando pra casa não repara em ninguém
  a.alerted = true;
  if (calm(a)) {
    maybeHowl(c, a, ev, from);
    a.state = "chase";
    a.t = 0;
    ev.push({ type: "alert", kind: a.kind });
  }
  alertMates(c, a);
}

function damageActor(c: Combat, a: Actor, dmg: number, ev: CombatEvent[], from: { x: number; z: number }): void {
  if (a.state === "dead" || a.returning) return;
  a.hp -= dmg;
  a.hurtT = HURT_T;
  if (a.hp <= 0) {
    a.hp = 0;
    a.state = "dead";
    a.t = 0;
    a.deadT = 0;
    a.attack = 0;
    a.speed = 0;
    ev.push({ type: "kill", kind: a.kind, pos: { ...a.pos }, id: a.id });
    if (a.kind === "lobo") {
      maybeHowl(c, a, ev, from); // o lobo que cai de uma vez também avisa a matilha (e a caça que isso começa uiva uma vez)
      alertMates(c, a);
    }
    return;
  }
  provoke(c, a, ev, from);
  // só o lobo cambaleia: o golpe no meio do preparo o desmonta
  if (a.kind === "lobo" && a.state === "windup") {
    a.state = "recover";
    a.t = ACTOR.lobo.recover * 0.5;
    a.attack = 0;
  }
}

// --- a besta ---------------------------------------------------------------------------------
type Out = { events: CombatEvent[]; ammoUsed: number; ammoBack: number };

function stepBow(c: Combat, ctx: CombatCtx, out: Out): void {
  const b = c.bow;
  const p = ctx.player;
  const pulled = ctx.input.fire && !c.trigger;
  c.trigger = ctx.input.fire;
  b.kick = Math.max(0, b.kick - ctx.dt * 6);
  if (pulled && ctx.ammo <= 0 && p.drinkT <= 0) out.events.push({ type: "noAmmo" });
  if (!b.loaded) {
    b.reloadT -= ctx.dt;
    if (b.reloadT <= 0) {
      b.loaded = true;
      b.reloadT = 0;
      out.events.push({ type: "reloaded" });
    }
    return;
  }
  if (!ctx.input.fire || p.drinkT > 0 || ctx.ammo <= 0) return;
  b.loaded = false;
  b.reloadT = ctx.stats.reload;
  b.kick = 1;
  const focus = p.focus > 0;
  p.focus = 0;
  // o leque sai de um virote só (os extras são lascas): com munição contada, não pode custar o dobro
  const n = ctx.stats.bolts;
  // sem mira o tiro sai com um erro pequeno (sorteado pela semente, um só pro disparo inteiro); com mira, exato
  const aimed = ctx.input.aim;
  const errYaw = aimed ? 0 : (rnd(c) * 2 - 1) * HIP_SPREAD;
  const errPitch = aimed ? 0 : (rnd(c) * 2 - 1) * HIP_SPREAD;
  const base = (ctx.stats.boltDamage + ctx.boltBonus) * (focus ? T.focusMult : 1);
  for (let i = 0; i < n; i++) {
    // o primeiro vai reto; os extras abrem em leque, alternando os lados
    const fan = i === 0 ? 0 : Math.ceil(i / 2) * 0.035 * (i % 2 ? 1 : -1);
    const dir = lookDir(p.yaw + fan + errYaw, p.pitch + errPitch);
    c.shots.push({
      pos: add(eyePos(p), scale(dir, 0.5)),
      vel: scale(dir, T.boltSpeed),
      ttl: T.boltTtl,
      stuck: false,
      dmg: base * (i === 0 ? 1 : 0.5),
      focus,
      splinter: i > 0,
    });
  }
  out.ammoUsed += 1;
  out.events.push({ type: "shot", focus, aimed });
}

/** Primeiro ponto do passo a→b que cai em algo sólido (a árvore e a parede, até 6 m acima do chão). */
function solidAlong(arena: Arena, a: V3, b: V3): V3 | null {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.3));
  for (let i = 1; i <= n; i++) {
    const q = lerp(a, b, i / n);
    if (q.y < arena.ground(q.x, q.z) + 6 && arena.blocked(q.x, q.z, 0.05)) return q;
  }
  return null;
}

function stepShots(c: Combat, ctx: CombatCtx, out: Out): void {
  const dt = ctx.dt;
  const feet = ctx.player.pos;
  const arena = ctx.arena;
  let back = 0;
  const keep: Shot[] = [];
  for (const s of c.shots) {
    s.ttl -= dt;
    if (s.ttl <= 0) continue;
    if (s.stuck) {
      if (Math.hypot(s.pos.x - feet.x, s.pos.y - feet.y, s.pos.z - feet.z) <= PICKUP_R) back += s.splinter ? 0 : 1;
      else keep.push(s);
      continue;
    }
    s.vel.y -= T.boltGravity * dt;
    const next = add(s.pos, scale(s.vel, dt));

    // acerta bicho? o primeiro ao longo do caminho
    let best: number | null = null;
    let target: Actor | null = null;
    for (const a of c.actors) {
      if (a.zone !== ctx.zone || a.state === "dead" || a.returning) continue; // quem volta pra casa é invulnerável: o virote passa
      const box = hitBox(a.kind, hdist(a.pos.x, a.pos.z, ctx.player.pos.x, ctx.player.pos.z));
      const reach = box.height + box.radius + 1.5 + Math.hypot(next.x - s.pos.x, next.z - s.pos.z);
      if (hdist(a.pos.x, a.pos.z, s.pos.x, s.pos.z) > reach) continue;
      const wolf = a.kind === "lobo" ? wolfCapsule(a.pos, a.yaw, hdist(a.pos.x, a.pos.z, ctx.player.pos.x, ctx.player.pos.z)) : null;
      const t = wolf ? segAxisCapsule(s.pos, next, wolf.a, wolf.b, wolf.r) : segCapsule(s.pos, next, a.pos, box.height, box.radius);
      if (t !== null && (best === null || t < best)) {
        best = t;
        target = a;
      }
      // o virote que passa perto de um lobo também acorda a matilha
      if (a.kind === "lobo" && t === null && calm(a) && segPointDist(s.pos, next, v3(a.pos.x, a.pos.y + 0.6, a.pos.z)) < WOLF_NEAR_MISS) provoke(c, a, out.events, ctx.player.pos);
    }
    if (best !== null && target) {
      const at = lerp(s.pos, next, best);
      const crit = at.y >= target.pos.y + critHeight(target.kind, hdist(target.pos.x, target.pos.z, ctx.player.pos.x, ctx.player.pos.z));
      const dmg = Math.round(s.dmg * (crit ? ctx.stats.headMult : 1));
      out.events.push({ type: "hit", pos: at, dmg, crit, kind: target.kind, id: target.id, back: !s.splinter });
      damageActor(c, target, dmg, out.events, ctx.player.pos);
      continue;
    }

    // crava no chão
    const g0 = arena.ground(s.pos.x, s.pos.z);
    const g1 = arena.ground(next.x, next.z);
    if (next.y <= g1) {
      const h0 = s.pos.y - g0;
      const h1 = next.y - g1;
      const t = h0 > 0 && h0 - h1 > 1e-9 ? clamp(h0 / (h0 - h1), 0, 1) : 1;
      const at = lerp(s.pos, next, t);
      at.y = arena.ground(at.x, at.z);
      s.pos = at;
      s.stuck = true;
      s.ttl = T.boltTtl * 4;
      keep.push(s);
      continue;
    }
    // crava na árvore ou na parede
    const wall = solidAlong(arena, s.pos, next);
    if (wall) {
      s.pos = wall;
      s.stuck = true;
      s.ttl = T.boltTtl * 4;
      keep.push(s);
      continue;
    }
    s.pos = next;
    keep.push(s);
  }
  c.shots = keep;
  if (back > 0) {
    out.ammoBack += back;
    out.events.push({ type: "boltPickup", n: back });
  }
}

// --- IA --------------------------------------------------------------------------------------
function turn(a: Actor, target: number, dt: number): void {
  const m = TURN[a.kind] * dt;
  a.yaw = wrapAngle(a.yaw + clamp(wrapAngle(target - a.yaw), -m, m));
}

/** Anda (mx, mz unitário) na velocidade `speed`; o chão e os sólidos mandam. */
function walk(a: Actor, mx: number, mz: number, speed: number, ctx: CombatCtx): void {
  const ox = a.pos.x;
  const oz = a.pos.z;
  a.pos.x += mx * speed * ctx.dt;
  a.pos.z += mz * speed * ctx.dt;
  ctx.arena.resolve(a.pos, ACTOR[a.kind].radius);
  const moved = hdist(a.pos.x, a.pos.z, ox, oz);
  a.speed = Math.min(moved / ctx.dt, speed * 1.5);
  a.stride += moved;
}

/** Desistiu da caça: volta pra casa invulnerável e se curando (ver `returnHome`). */
function giveUp(a: Actor): void {
  a.state = "wander";
  a.t = 0;
  a.alerted = false;
  a.attack = 0;
  a.returning = true;
  a.lunge = false;
}

/** O tipo do golpe que o ator dá agora: o terceiro do guardião é o esmagão; o salto do lobo e a investida são botes. */
function blowOf(a: Actor): Blow {
  if (a.kind === "guardiao" && (a.swings ?? 0) % 3 === 2) return "esmagao";
  return a.lunge || a.kind === "lobo" ? "bote" : "golpe";
}

/** Duração do preparo do golpe em curso. */
function windupOf(a: Actor): number {
  const blow = blowOf(a);
  if (blow === "esmagao") return SLAM_WINDUP;
  return (blow === "bote" ? BOTE[a.kind]?.windup : undefined) ?? ACTOR[a.kind].windup;
}

function startWindup(a: Actor, ev: CombatEvent[]): void {
  a.state = "windup";
  a.t = 0;
  a.attack = 0;
  a.struck = false;
  const blow = blowOf(a);
  a.blow = blow;
  a.blowR = blow === "esmagao" ? SLAM_R : 0;
  ev.push({ type: "windup", kind: a.kind, blow, r: a.blowR, dur: windupOf(a) });
}

/** Voltando pra casa: ninguém o fere, ele não repara em ninguém e se cura; em casa (ou preso), volta ao normal. */
function returnHome(a: Actor, v: View, ctx: CombatCtx): void {
  const dt = ctx.dt;
  a.attack = 0;
  a.hp = Math.min(a.maxHp, a.hp + a.maxHp * RETURN_HEAL * dt);
  if (v.homeD <= HOME_R || a.t > RETURN_MAX_T) {
    a.returning = false;
    a.hp = a.maxHp;
    a.state = "idle";
    a.t = 0;
    return;
  }
  a.state = "wander";
  turn(a, yawTo(a.pos.x, a.pos.z, a.home.x, a.home.z), dt);
  walk(a, -Math.sin(a.yaw), -Math.cos(a.yaw), ACTOR[a.kind].speed, ctx);
}

function looseArrow(c: Combat, a: Actor, ctx: CombatCtx, ev: CombatEvent[]): void {
  const def = ACTOR[a.kind];
  const fx = -Math.sin(a.yaw);
  const fz = -Math.cos(a.yaw);
  const muzzle = v3(a.pos.x + fx * 0.6, a.pos.y + def.height * 0.8, a.pos.z + fz * 0.6);
  const tc = bodyCenter(ctx.player);
  const pv = ctx.player.vel;
  const dy0 = tc.y - muzzle.y;
  // o ponto de mira adianta ARROW_LEAD do que o alvo andaria no tempo de voo; a queda da flecha também é
  // compensada (o tempo de voo, o ponto adiantado e a distância se acertam em poucas voltas)
  let tf = Math.max(0.5, hdist(tc.x, tc.z, muzzle.x, muzzle.z)) / ARROW_SPEED;
  let ax = tc.x;
  let az = tc.z;
  let pitch = 0;
  for (let i = 0; i < 3; i++) {
    ax = tc.x + pv.x * tf * ARROW_LEAD;
    az = tc.z + pv.z * tf * ARROW_LEAD;
    const hd = Math.max(0.5, hdist(ax, az, muzzle.x, muzzle.z));
    pitch = Math.atan2(dy0, hd);
    tf = hd / (ARROW_SPEED * Math.cos(pitch));
    pitch = Math.atan2(dy0 + 0.5 * ARROW_G * tf * tf, hd);
    tf = hd / (ARROW_SPEED * Math.cos(pitch));
  }
  // a flecha sai pra onde o arqueiro olha (a mira travou no preparo), mais o desvio do adiantamento
  const lead = wrapAngle(yawTo(muzzle.x, muzzle.z, ax, az) - yawTo(muzzle.x, muzzle.z, tc.x, tc.z));
  const yaw = a.yaw + lead + (rnd(c) - 0.5) * 0.04;
  pitch += (rnd(c) - 0.5) * 0.03;
  c.arrows.push({ pos: muzzle, vel: scale(lookDir(yaw, pitch), ARROW_SPEED), ttl: ARROW_TTL, dmg: def.damage });
  ev.push({ type: "arrow" });
}

type View = { dx: number; dz: number; d: number; want: number; homeD: number; alive: boolean };

/** O golpe: um só teste de acerto por ataque (`struck`). */
function strikeStep(a: Actor, ctx: CombatCtx, v: View): void {
  const def = ACTOR[a.kind];
  const bote = a.lunge ? BOTE[a.kind] : undefined;
  if ((a.kind === "lobo" || bote) && v.d > 1) {
    // o bote: anda a distância dele no tempo dele, parando rente ao besteiro
    const [dist, dur] = bote ? [bote.dist, bote.t] : [LUNGE_DIST, LUNGE_T];
    const step = Math.min((dist / dur) * ctx.dt, v.d - 1);
    walk(a, -Math.sin(a.yaw), -Math.cos(a.yaw), step / ctx.dt, ctx);
  }
  if (a.struck || !v.alive) return;
  const p = ctx.player;
  let hit: boolean;
  if (blowOf(a) === "esmagao") {
    // o esmagão: tudo até SLAM_R, a não ser quem está no ar
    hit = v.d <= SLAM_R && p.grounded;
  } else {
    const inCone = v.d < 0.3 || Math.abs(wrapAngle(v.want - a.yaw)) <= CONE;
    hit = v.d <= def.reach + 0.5 && inCone && Math.abs(p.pos.y - a.pos.y) <= MAX_VERTICAL;
  }
  if (hit) {
    a.struck = true;
    ctx.hurt(def.damage);
  }
}

function think(c: Combat, a: Actor, ctx: CombatCtx, ev: CombatEvent[]): void {
  const dt = ctx.dt;
  const def = ACTOR[a.kind];
  const p = ctx.player;
  a.t += dt;
  a.hurtT = Math.max(0, a.hurtT - dt);
  a.lungeCd = Math.max(0, a.lungeCd - dt);
  a.speed = 0;
  if (a.state !== "windup" && a.state !== "strike") {
    a.blow = null;
    a.blowR = 0;
  }
  const dx = p.pos.x - a.pos.x;
  const dz = p.pos.z - a.pos.z;
  const d = Math.hypot(dx, dz);
  const v: View = {
    dx,
    dz,
    d,
    want: yawTo(a.pos.x, a.pos.z, p.pos.x, p.pos.z),
    homeD: hdist(a.pos.x, a.pos.z, a.home.x, a.home.z),
    alive: p.hp > 0,
  };

  if (a.returning) {
    returnHome(a, v, ctx);
    return;
  }

  switch (a.state) {
    case "idle":
    case "wander": {
      a.attack = 0;
      if (v.alive && v.homeD < RETURN_OK) {
        const behind = -Math.sin(a.yaw) * dx + -Math.cos(a.yaw) * dz < 0;
        const sight = def.sight * (behind ? 0.5 : 1) * (a.alerted ? 2 : 1);
        if (d < sight) {
          provoke(c, a, ev, p.pos);
          break;
        }
      }
      if (v.homeD > WANDER_R) {
        // longe de casa: volta
        a.state = "wander";
        turn(a, yawTo(a.pos.x, a.pos.z, a.home.x, a.home.z), dt);
        walk(a, -Math.sin(a.yaw), -Math.cos(a.yaw), def.speed * 0.7, ctx);
        if (a.t >= 3) a.t = 0;
      } else if (a.t >= 3) {
        // a cada 3 s: parar ou escolher outro rumo
        a.t = 0;
        if (rnd(c) < 0.45) a.state = "idle";
        else {
          a.state = "wander";
          a.yaw =
            v.homeD > 8
              ? yawTo(a.pos.x, a.pos.z, a.home.x, a.home.z) + (rnd(c) - 0.5) * 1.2
              : rnd(c) * Math.PI * 2 - Math.PI;
        }
      } else if (a.state === "wander") {
        walk(a, -Math.sin(a.yaw), -Math.cos(a.yaw), def.speed * 0.25, ctx);
      }
      break;
    }

    case "chase": {
      a.attack = 0;
      if (!v.alive || d > def.sight * 3 || v.homeD > LEASH) {
        giveUp(a);
        break;
      }
      if (a.kind !== "lobo") turn(a, v.want, dt); // o lobo vira pro rumo em que anda (de viés), ver abaixo
      const ux = dx / Math.max(d, 1e-6);
      const uz = dz / Math.max(d, 1e-6);
      if (def.ranged) {
        // arqueiro: 14–22 m de distância; recua se apertado, atira quando o alvo está à vista
        if (d < 14) {
          walk(a, -ux, -uz, def.speed * (d < 7 ? 1 : 0.6), ctx);
        } else if (d > 22) {
          walk(a, ux, uz, def.speed, ctx);
        }
        const ready = d >= 14 ? a.t > 0.3 : a.t > 1.5; // apertado: recua 1,5 s, depois atira de qualquer jeito
        if (ready && d <= def.reach && d >= 3) {
          a.state = "aim";
          a.t = 0;
          a.attack = 0;
        }
        break;
      }
      const level = Math.abs(p.pos.y - a.pos.y) <= MAX_VERTICAL;
      if (d <= def.reach && level) {
        a.lunge = false;
        startWindup(a, ev);
        break;
      }
      // o alvo logo além do golpe: em vez de só andar, bandido e chefe preparam um bote (investida curta)
      const bote = BOTE[a.kind];
      if (bote && a.lungeCd <= 0 && level && d <= def.reach + bote.range && Math.abs(wrapAngle(v.want - a.yaw)) <= CONE) {
        a.lunge = true;
        a.lungeCd = bote.cooldown;
        startWindup(a, ev);
        break;
      }
      let mx = ux;
      let mz = uz;
      if (a.kind === "lobo") {
        // espreita de viés: anda em espiral, o corpo atravessado à linha até o besteiro (de longe se vê o flanco,
        // não uma coluna de frente); a cabeça é que olha pra ele. Perto do bote a espiral fecha e ele vai reto.
        const ang = d > WOLF_RUSH_FAR ? 0 : FLANK_ANGLE * flankTurn(a, d); // de longe corre reto no bote
        const cs = Math.cos(ang);
        const sn = Math.sin(ang);
        mx = ux * cs - uz * sn;
        mz = ux * sn + uz * cs;
        turn(a, yawTo(0, 0, mx, mz), dt);
      }
      walk(a, mx, mz, def.speed, ctx);
      break;
    }

    case "windup": {
      const blow = blowOf(a);
      const wu = windupOf(a);
      a.blow = blow;
      a.blowR = blow === "esmagao" ? SLAM_R : 0;
      a.attack = clamp(a.t / wu, 0, 1);
      if (a.t < wu * 0.7) turn(a, v.want, dt); // nos últimos 30% a mira trava
      if (a.t >= wu) {
        a.state = "strike";
        a.t = 0;
        a.attack = 1;
        a.struck = false;
        ev.push({ type: "swing", kind: a.kind, blow, r: a.blowR });
        strikeStep(a, ctx, v);
      }
      break;
    }

    case "strike": {
      a.attack = 1;
      a.blow = blowOf(a);
      a.blowR = a.blow === "esmagao" ? SLAM_R : 0;
      strikeStep(a, ctx, v);
      const bote = a.lunge ? BOTE[a.kind] : undefined;
      if (a.t >= (a.kind === "lobo" ? LUNGE_T : (bote?.t ?? STRIKE_T))) {
        a.swings = (a.swings ?? 0) + 1;
        a.state = "recover";
        a.t = 0;
      }
      break;
    }

    case "aim": {
      a.attack = clamp(a.t / def.windup, 0, 1);
      if (a.t < def.windup * 0.7) turn(a, v.want, dt);
      if (a.t >= def.windup) {
        looseArrow(c, a, ctx, ev);
        a.swings = (a.swings ?? 0) + 1;
        a.state = "recover";
        a.t = 0;
      }
      break;
    }

    case "recover": {
      // depois de um bote o descanso é maior: é a hora de punir
      const rec = def.recover + (a.lunge ? (BOTE[a.kind]?.recover ?? 0) : 0);
      a.attack = clamp(1 - a.t / rec, 0, 1);
      if (a.t >= rec) {
        a.state = "chase";
        a.t = 0;
        a.attack = 0;
        a.lunge = false;
      }
      break;
    }

    case "dead":
      break;
  }
}

/** Afasta os que se sobrepõem (o empurrão é repartido). */
function separate(act: readonly Actor[], ctx: CombatCtx): void {
  for (let i = 0; i < act.length; i++) {
    const a = act[i];
    const ra = ACTOR[a.kind].radius;
    for (let j = i + 1; j < act.length; j++) {
      const b = act[j];
      const min = (ra + ACTOR[b.kind].radius) * 0.9;
      const dx = b.pos.x - a.pos.x;
      const dz = b.pos.z - a.pos.z;
      if (Math.abs(dx) >= min || Math.abs(dz) >= min) continue;
      const d = Math.hypot(dx, dz);
      if (d >= min) continue;
      const nx = d > 1e-4 ? dx / d : Math.cos(i * 2.4);
      const nz = d > 1e-4 ? dz / d : Math.sin(i * 2.4);
      const push = (min - d) / 2;
      a.pos.x -= nx * push;
      a.pos.z -= nz * push;
      b.pos.x += nx * push;
      b.pos.z += nz * push;
      ctx.arena.resolve(a.pos, ra);
      ctx.arena.resolve(b.pos, ACTOR[b.kind].radius);
    }
  }
}

function stepActors(c: Combat, ctx: CombatCtx, ev: CombatEvent[]): void {
  const act: Actor[] = [];
  const p = ctx.player.pos;
  for (const a of c.actors) {
    if (a.state === "dead") {
      a.deadT += ctx.dt; // o corpo conta o tempo onde estiver
      continue;
    }
    if (a.zone !== ctx.zone || hdist(a.pos.x, a.pos.z, p.x, p.z) > ACTIVE_R) continue;
    act.push(a);
    think(c, a, ctx, ev);
  }
  separate(act, ctx);
  for (const a of act) a.pos.y = ctx.arena.ground(a.pos.x, a.pos.z);
  for (let i = c.actors.length - 1; i >= 0; i--) {
    if (c.actors[i].state === "dead" && c.actors[i].deadT > CORPSE_T) c.actors.splice(i, 1);
  }
}

// --- flechas ---------------------------------------------------------------------------------
function stepArrows(c: Combat, ctx: CombatCtx): void {
  const dt = ctx.dt;
  const pc = bodyCenter(ctx.player);
  const alive = ctx.player.hp > 0;
  const keep: Arrow[] = [];
  for (const ar of c.arrows) {
    ar.ttl -= dt;
    if (ar.ttl <= 0) continue;
    ar.vel.y -= ARROW_G * dt;
    const next = add(ar.pos, scale(ar.vel, dt));
    if (alive && segSphere(ar.pos, next, pc, T.bodyR) !== null) {
      ctx.hurt(ar.dmg);
      continue;
    }
    if (next.y <= ctx.arena.ground(next.x, next.z)) continue;
    if (solidAlong(ctx.arena, ar.pos, next)) continue;
    ar.pos = next;
    keep.push(ar);
  }
  c.arrows = keep;
}

/** Um passo fixo. Muta `c` (e o `focus` do besteiro, como a arena faz). */
export function stepCombat(c: Combat, ctx: CombatCtx): Out {
  const out: Out = { events: [], ammoUsed: 0, ammoBack: 0 };
  if (c.zone !== ctx.zone) {
    c.zone = ctx.zone;
    c.shots = [];
    c.arrows = [];
  }
  stepBow(c, ctx, out);
  stepShots(c, ctx, out);
  stepActors(c, ctx, out.events);
  stepArrows(c, ctx);
  return out;
}
