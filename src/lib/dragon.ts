import { hurtPlayer, type State } from "./game";
import { bodyCenter } from "./player";
import { T } from "./tuning";
import { peakRing } from "./world/peakRing";
import { add, dist, len, lerp, norm, rand, scale, sub, v3, type V3 } from "./vec";

/**
 * O dragão é uma corrente: a cabeça (spine[0]) persegue um alvo e cada vértebra
 * segue a anterior a uma distância fixa — o corpo desenha o caminho que a cabeça fez.
 */
export const SPINE_N = 18;
export const SPACING = 1.5;

export type DragonMode =
  | "circle" // voa em volta da arena
  | "breathTell" // paira, abre a boca
  | "breath" // jorra bolas de fogo
  | "swoopTell" // empina e ruge
  | "swoop" // rasante em linha reta
  | "slamDive" // (enfurecido) mergulha pro chão
  | "slamLanded" // pousado: onda de choque, cabeça exposta
  | "recover" // volta pra órbita
  | "dead";

type Attack = "breath" | "swoop" | "slam";

/** Espécie da linhagem: o jeito de lutar muda, não só a vida (os botões vêm de `tuning.ts` e deste arquivo). */
export type SpeciesId = "rubro" | "cinzento" | "negro";
export type Species = {
  id: SpeciesId;
  name: string;
  /** Multiplica o ritmo do sopro (bolas de fogo por segundo). */
  fireRate: number;
  /** Peso do rasante na hora de escolher o ataque (1 = igual aos outros). */
  swoopWeight: number;
  /** Multiplica o aviso do rasante (menor = avisa menos). */
  tellMult: number;
};

export const SPECIES: readonly Species[] = [
  { id: "rubro", name: "Dragão Rubro", fireRate: 1, swoopWeight: 1, tellMult: 1 },
  { id: "cinzento", name: "Dragão Cinzento", fireRate: 1.15, swoopWeight: 1, tellMult: 1 }, // sopro mais rápido
  { id: "negro", name: "Dragão Negro", fireRate: 1, swoopWeight: 2, tellMult: 0.9 }, // investe mais, avisa menos
];

/** O Rubro é o primeiro; dali em diante a linhagem alterna Cinzento e Negro. */
export function speciesOf(level: number): Species {
  return level <= 1 ? SPECIES[0] : SPECIES[1 + ((level - 2) % 2)];
}

export type Dragon = {
  level: number; // rodada: 1 é o primeiro dragão
  species: Species;
  hp: number;
  maxHp: number;
  enraged: boolean;
  mode: DragonMode;
  t: number; // tempo no modo atual
  modeDur: number;
  spine: V3[];
  vel: V3; // da cabeça
  face: V3; // pra onde a cabeça olha
  anchor: V3; // alvo travado do ataque atual
  hold: number; // espera sorteada (s) depois da pose de aviso, até a segunda deixa (`snap`); 0 fora do sopro e do rasante
  flight: number; // duração estimada do rasante em curso (s)
  dive: number; // inclinação da descida do rasante (m de altura por m de avanço)
  overshoot: number; // quanto o rasante segue além do jogador, em planta (m)
  orbit: number;
  orbitDir: number;
  lastAttack: Attack | null;
  fireCd: number;
  struck: boolean; // o ataque de contato atual já acertou
  waved: boolean; // a segunda onda do pouso já saiu
  mouth: number; // 0 fechada … 1 aberta
  flash: number; // pisca ao levar dano
};

/** Raio de colisão (e de desenho) da vértebra i. 0 é a cabeça. */
export function spineRadius(i: number): number {
  if (i === 0) return 1.5;
  const u = i / (SPINE_N - 1);
  return u < 0.3 ? 0.95 + (1.5 - 0.95) * (u / 0.3) : 1.5 + (0.25 - 1.5) * ((u - 0.3) / 0.7);
}

/** Quanto mais forte bate o dragão desta rodada. */
export function damageMult(d: Dragon): number {
  return 1 + T.roundDamage * (d.level - 1);
}

/** O maior dano de um golpe só desta rodada (rasante, onda ou bola de fogo), antes de Manopla e couraça. */
export function strongestBlow(d: Dragon): number {
  return Math.round(Math.max(T.swoopDamage, T.waveDamage, T.fireDamage) * damageMult(d));
}

/** Quão mais apressado ele é entre ataques (com teto). */
export function haste(d: Dragon): number {
  return Math.min(T.maxHaste, 1 + T.roundHaste * (d.level - 1));
}

/** Quanto do aviso (a pose antes do sopro e do rasante) sobra: encurta a cada rodada, até um mínimo ainda legível. */
export function tellScale(d: Dragon): number {
  return Math.max(T.minTell, 1 - T.roundTell * (d.level - 1));
}

/** Segundos de aviso antes do sopro (a boca abre). */
export const breathTellSeconds = (d: Dragon): number => 0.9 * tellScale(d);

/** Segundos de aviso antes do rasante (empina e ruge): menor enfurecido e no Negro. */
export const swoopTellSeconds = (d: Dragon): number => (d.enraged ? 0.6 : 0.8) * d.species.tellMult * tellScale(d);

/** Espera máxima (s) depois do aviso nesta rodada: 0 no primeiro dragão (honesto com quem nunca jogou), cresce até `T.holdMax`. */
export const holdMaxFor = (level: number): number => T.holdMax * Math.min(1, Math.max(0, level - 1) / T.holdRamp);

/** O dragão está segurando a pose (o aviso já acabou, a segunda deixa ainda não veio)? O render pode ler. */
export function isHolding(d: Dragon): boolean {
  if (d.mode === "breathTell") return d.t > breathTellSeconds(d);
  if (d.mode === "swoopTell") return d.t > swoopTellSeconds(d);
  return false;
}

/** O aviso mais curto que o dragão dá agora: é com ele que o jogador conta pra esquivar. */
export const shortestTell = (d: Dragon): number => Math.min(breathTellSeconds(d), swoopTellSeconds(d));

/** Pressa do sopro (bolas de fogo por segundo): acompanha a pressa até um teto menor, pra não virar jato de fogo. */
export function fireHaste(d: Dragon): number {
  return Math.min(T.maxFireHaste, haste(d));
}

/** Raio do corpo num ponto qualquer da espinha (t em unidades de vértebra). */
export function radiusAt(t: number): number {
  const c = Math.min(SPINE_N - 1, Math.max(0, t));
  const i = Math.min(SPINE_N - 2, Math.floor(c));
  const u = c - i;
  return spineRadius(i) * (1 - u) + spineRadius(i + 1) * u;
}

/**
 * Ponto da espinha em t (unidades de vértebra), numa curva suave que passa por todas
 * as vértebras (Catmull-Rom). Fora de [0, N-1] fica na ponta.
 */
export function spineAt(spine: readonly V3[], t: number): V3 {
  const last = spine.length - 1;
  const c = Math.min(last, Math.max(0, t));
  const i = Math.min(last - 1, Math.floor(c));
  const u = c - i;
  const p0 = spine[Math.max(0, i - 1)];
  const p1 = spine[i];
  const p2 = spine[i + 1];
  const p3 = spine[Math.min(last, i + 2)];
  const f = (a: number, b: number, cc: number, d: number) =>
    0.5 * (2 * b + (cc - a) * u + (2 * a - 5 * b + 4 * cc - d) * u * u + (3 * b - a - 3 * cc + d) * u * u * u);
  return { x: f(p0.x, p1.x, p2.x, p3.x), y: f(p0.y, p1.y, p2.y, p3.y), z: f(p0.z, p1.z, p2.z, p3.z) };
}

export function createDragon(level = 1, hpScale = 1): Dragon {
  const hp = Math.round(T.dragonHp * hpScale * (1 + T.roundHp * (level - 1)));
  const spine: V3[] = [];
  for (let i = 0; i < SPINE_N; i++) spine.push(v3(T.orbitR, T.orbitH, -i * SPACING));
  return {
    level,
    species: speciesOf(level),
    hp,
    maxHp: hp,
    enraged: false,
    mode: "circle",
    t: 0,
    modeDur: 3,
    spine,
    vel: v3(0, 0, 10),
    face: v3(0, 0, 1),
    anchor: v3(),
    hold: 0,
    flight: 0,
    dive: 0,
    overshoot: 0,
    orbit: 0,
    orbitDir: 1,
    lastAttack: null,
    fireCd: 0,
    struck: false,
    waved: false,
    mouth: 0,
    flash: 0,
  };
}

function roll(s: State): number {
  const [x, next] = rand(s.rng);
  s.rng = next;
  return x;
}

function setMode(d: Dragon, mode: DragonMode): void {
  d.mode = mode;
  d.t = 0;
  // a volta pra órbita começa do ângulo em que a cabeça está
  if (mode === "recover") d.orbit = Math.atan2(d.spine[0].z, d.spine[0].x);
}

/** Cabeça acelera rumo ao alvo, freando na chegada. */
function seek(d: Dragon, target: V3, speed: number, accel: number, dt: number): void {
  const head = d.spine[0];
  const to = sub(target, head);
  const dd = len(to);
  const desired = dd > 1e-3 ? scale(to, Math.min(speed, dd * 3) / dd) : v3();
  const dv = sub(desired, d.vel);
  const m = len(dv);
  const maxDv = accel * dt;
  d.vel = add(d.vel, m > maxDv ? scale(dv, maxDv / m) : dv);
  d.spine[0] = add(head, scale(d.vel, dt));
}

function turnFace(d: Dragon, dir: V3, rate: number, dt: number): void {
  d.face = norm(lerp(d.face, dir, 1 - Math.exp(-rate * dt)), d.face);
}

function orbitPoint(d: Dragon, time: number): V3 {
  return v3(Math.cos(d.orbit) * T.orbitR, T.orbitH + Math.sin(time * 1.3) * 2.5, Math.sin(d.orbit) * T.orbitR);
}

/** Ponto de pairar: a 20 m do jogador, do lado em que o dragão já está. */
function hoverPoint(d: Dragon, playerPos: V3): V3 {
  const head = d.spine[0];
  const away = norm(v3(head.x - playerPos.x, 0, head.z - playerPos.z), v3(1, 0, 0));
  return v3(playerPos.x + away.x * 20, 7, playerPos.z + away.z * 20);
}

function startAttack(s: State): void {
  const d = s.dragon;
  // o pouso é ataque de fúria; do terceiro dragão em diante, já vem desde o começo
  const all: Attack[] = d.enraged || d.level >= 3 ? ["breath", "swoop", "slam"] : ["breath", "swoop"];
  // o rasante pesa mais nas espécies que investem (a mesma rolagem escolhe: o sorteio do Rubro não muda)
  const weighted = all.flatMap((a) => (a === "swoop" ? Array<Attack>(d.species.swoopWeight).fill(a) : [a]));
  const options = weighted.filter((a) => a !== d.lastAttack);
  const pick = options[Math.floor(roll(s) * options.length)] ?? "breath";
  d.lastAttack = pick;
  d.struck = false;
  d.waved = false;
  // a espera depois do aviso (só sopro e rasante), da rolagem semeada do estado: sem sorteio na rodada 1 (espera 0)
  const holdMax = holdMaxFor(d.level);
  d.hold = pick !== "slam" && holdMax > 0 ? (T.holdFloor + (1 - T.holdFloor) * roll(s)) * holdMax : 0;
  if (pick === "breath") setMode(d, "breathTell");
  else if (pick === "swoop") {
    d.anchor = add(d.spine[0], v3(0, 4, 0));
    setMode(d, "swoopTell");
    s.events.push({ type: "roar" });
  } else {
    // pousa entre o centro e o jogador
    const p = s.player.pos;
    const r = Math.hypot(p.x, p.z);
    const k = r > 1e-6 ? Math.min(r * 0.5, 10) / r : 0;
    d.anchor = v3(p.x * k, 1.8, p.z * k);
    setMode(d, "slamDive");
    s.events.push({ type: "roar" });
  }
}

function spitFire(s: State): void {
  const d = s.dragon;
  const p = s.player;
  const mouth = add(d.spine[0], scale(d.face, 1.8));
  const pc = bodyCenter(p);
  const eta = dist(mouth, pc) / T.fireSpeed;
  // antecipa só parte do movimento (`T.fireLead`): quem anda de lado escapa, quem para ou vem reto apanha
  const aim = add(pc, scale(v3(p.vel.x, 0, p.vel.z), eta * T.fireLead));
  aim.x += (roll(s) - 0.5) * 1.6;
  aim.z += (roll(s) - 0.5) * 1.6;
  const dir = norm(sub(aim, mouth));
  const yaws = d.enraged ? [-0.14, 0, 0.14] : [0];
  for (const a of yaws) {
    const c = Math.cos(a);
    const sn = Math.sin(a);
    const fan = v3(dir.x * c - dir.z * sn, dir.y, dir.x * sn + dir.z * c);
    s.fireballs.push({ pos: { ...mouth }, vel: scale(fan, T.fireSpeed), ttl: T.fireTtl });
  }
  s.events.push({ type: "fire" });
}

/** Altura da linha do rasante no jogador, e quanto ela segue adiante depois dele. */
const SWOOP_Y = 1.5;
const SWOOP_OVERSHOOT = 18;

/**
 * Um obstáculo do anel de menires como o dragão o vê, em coordenadas do duelo, com o topo (m acima do chão do cume). A pedra é a CAIXA de
 * verdade (`box`: meia largura, meia profundidade e giro, o mesmo `yaw` de `RingStone`); o lintel do portal, quando baixo, é uma cápsula em
 * planta: o segmento (x1, z1)-(x2, z2) engordado de `core`. Pedra sem `box` é segmento de comprimento 0.
 */
export type RingBlock = { x1: number; z1: number; x2: number; z2: number; core: number; top: number; box?: { hw: number; hd: number; yaw: number } };

/** Abaixo disto (m acima do chão do cume) a pedra não barra o voo rasante (a cabeça passa a `SWOOP_Y`): o marco baixo da encosta. */
const BLOCK_MIN_TOP = SWOOP_Y - 0.3;
/** Base do lintel (m acima do chão do cume) a partir da qual ele passa por cima do rasante (a cabeça mais o raio do corpo). */
const LINTEL_CLEAR = SWOOP_Y + 3;

let blocksCache: readonly RingBlock[] | null = null;

/**
 * Os obstáculos do anel pro rasante: as pedras altas (e o lintel se baixo). Lê o anel de verdade (`peakRing`), então segue
 * o desenho dele; o duelo mede a partir do centro da arena.
 */
export function ringBlocks(): readonly RingBlock[] {
  if (blocksCache) return blocksCache;
  const ring = peakRing();
  const list: RingBlock[] = [];
  for (const st of ring.stones) {
    if (st.h < BLOCK_MIN_TOP) continue;
    const x = st.x - ring.cx;
    const z = st.z - ring.cz;
    list.push({ x1: x, z1: z, x2: x, z2: z, core: 0, top: st.h, box: { hw: st.w / 2, hd: st.d / 2, yaw: st.yaw } });
  }
  const li = ring.lintel;
  const base = li.y - ring.floor;
  if (base < LINTEL_CLEAR && base + li.thick > BLOCK_MIN_TOP) {
    // o x local do lintel cai em (cos yaw, -sin yaw)
    const hx = (Math.cos(li.yaw) * li.len) / 2;
    const hz = (-Math.sin(li.yaw) * li.len) / 2;
    const x = li.x - ring.cx;
    const z = li.z - ring.cz;
    list.push({ x1: x - hx, z1: z - hz, x2: x + hx, z2: z + hz, core: li.d / 2, top: base + li.thick });
  }
  blocksCache = list;
  return list;
}

/** O obstáculo visto de um ponto (x, z): o ponto mais próximo da SUPERFÍCIE dele, a distância de fora até ela (0 se o ponto está dentro) e a normal pra fora. */
type Nearest = { px: number; pz: number; d: number; nx: number; nz: number };

/** Caixa girada: aproxima o ponto da caixa em coordenadas locais; por dentro, sai pela face mais perto. */
function nearestOnBox(b: RingBlock & { box: NonNullable<RingBlock["box"]> }, x: number, z: number): Nearest {
  const { hw, hd, yaw } = b.box;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const dx = x - b.x1;
  const dz = z - b.z1;
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const qx = Math.min(hw, Math.max(-hw, lx));
  const qz = Math.min(hd, Math.max(-hd, lz));
  let nlx = lx - qx;
  let nlz = lz - qz;
  let d = Math.hypot(nlx, nlz);
  let pqx = qx;
  let pqz = qz;
  if (d < 1e-9) {
    // por dentro: sai pela face mais perto
    const outX = hw - Math.abs(lx);
    const outZ = hd - Math.abs(lz);
    if (outX < outZ) {
      pqx = Math.sign(lx || 1) * hw;
      nlx = Math.sign(lx || 1);
      nlz = 0;
    } else {
      pqz = Math.sign(lz || 1) * hd;
      nlx = 0;
      nlz = Math.sign(lz || 1);
    }
    d = 0;
  } else {
    nlx /= d;
    nlz /= d;
  }
  // do local pro duelo: o inverso da rotação acima
  return { px: b.x1 + pqx * c + pqz * s, pz: b.z1 - pqx * s + pqz * c, d, nx: nlx * c + nlz * s, nz: -nlx * s + nlz * c };
}

/** Superfície do obstáculo mais perto de (x, z): a da caixa, ou a da cápsula do lintel (o segmento engordado de `core`). */
function nearestOnBlock(b: RingBlock, x: number, z: number): Nearest {
  if (b.box) return nearestOnBox({ ...b, box: b.box }, x, z);
  const sx = b.x2 - b.x1;
  const sz = b.z2 - b.z1;
  const l2 = sx * sx + sz * sz;
  const u = l2 < 1e-9 ? 0 : Math.min(1, Math.max(0, ((x - b.x1) * sx + (z - b.z1) * sz) / l2));
  const cx = b.x1 + sx * u;
  const cz = b.z1 + sz * u;
  const raw = Math.hypot(x - cx, z - cz);
  // sobre o segmento a normal é indefinida: empurra pra longe do centro da arena
  const rr = Math.max(1e-6, Math.hypot(x, z));
  const nx = raw > 1e-6 ? (x - cx) / raw : x / rr;
  const nz = raw > 1e-6 ? (z - cz) / raw : z / rr;
  return { px: cx + nx * b.core, pz: cz + nz * b.core, d: Math.max(0, raw - b.core), nx, nz };
}

/**
 * O desvio do dragão das pedras vale? `T.ringInside` infinito o desliga (o rasante de antes do anel, a régua dos testes). Ele é a
 * profundidade (m) com que a ESFERA de uma vértebra pode entrar na caixa da pedra, medida em planta.
 */
const ringAvoids = (): boolean => Number.isFinite(T.ringInside);

/** Margem numérica (m) pra esfera ficar de fato a `T.ringInside` ou menos dentro da pedra, e não 0,5 + um erro de conta. */
const RING_EPS = 1e-3;

/** Folga mínima (m) do centro da vértebra de raio `radius` até a superfície da pedra: a esfera entra no máximo `T.ringInside`. */
export const ringReach = (radius: number): number => Math.max(0, radius - T.ringInside) + RING_EPS;

/**
 * Empurra o ponto `p` (a cabeça ou uma vértebra de raio `radius`) pra fora da caixa de cada pedra do anel, em planta, até a ESFERA do corpo
 * entrar nela no máximo `T.ringInside` (`ringReach`). Só vale abaixo do topo da pedra (mais o raio do corpo): acima, passa por cima.
 * Devolve a normal da última pedra que empurrou (ou null), pra quem for tirar da velocidade o que ia pra dentro.
 */
function pushOutOfRing(p: V3, radius: number): { x: number; z: number } | null {
  let pushed: { x: number; z: number } | null = null;
  const reach = ringReach(radius);
  for (const b of ringBlocks()) {
    if (p.y - radius > b.top) continue;
    const n = nearestOnBlock(b, p.x, p.z);
    if (n.d >= reach) continue;
    p.x = n.px + n.nx * reach;
    p.z = n.pz + n.nz * reach;
    pushed = { x: n.nx, z: n.nz };
  }
  return pushed;
}

/**
 * A cabeça não entra em pedra: sai empurrada e DESLIZA rente a ela, na tangente e sem perder a velocidade (tirar só o que ia pra
 * dentro a deixava parada de cara numa pedra, e o rasante virava `recover` ali). O lado da volta é o que a velocidade já levava;
 * de frente (sem lado), o da âncora; sem nenhum dos dois, o mesmo lado sempre (fixo, sem sorteio). O corpo vai atrás por
 * `followNearRing`. NADA disso sobe: a subida em corrente (cada vértebra com o seu piso a 12 m) estalava (uma vértebra saltava
 * até 6 m num quadro) e tirava golpes de quem fica colado na borda. Devolve se segurou a cabeça.
 */
function holdHead(d: Dragon): boolean {
  const away = pushOutOfRing(d.spine[0], spineRadius(0));
  if (!away) return false;
  const into = d.vel.x * away.x + d.vel.z * away.z;
  if (into < 0) {
    const tx = -away.z;
    const tz = away.x;
    const head = d.spine[0];
    const along = d.vel.x * tx + d.vel.z * tz;
    const toAnchor = (d.anchor.x - head.x) * tx + (d.anchor.z - head.z) * tz;
    const side = Math.abs(along) > 1e-3 ? Math.sign(along) : Math.abs(toAnchor) > 1e-3 ? Math.sign(toAnchor) : 1;
    const speed = Math.hypot(d.vel.x, d.vel.z);
    d.vel = v3(tx * side * speed, d.vel.y, tz * side * speed);
  }
  return true;
}

/** O rasante é encerrado depois de `SWOOP_MIN_TIME` s ou do voo estimado mais `SWOOP_SPARE` s (o que for mais): a volta por uma pedra gasta uns décimos, e o corte fixo de 2,5 s a pegava a 6 m da âncora. */
export const SWOOP_MIN_TIME = 2.5;
export const SWOOP_SPARE = 1;
const swoopTimeout = (d: Dragon): number => Math.max(SWOOP_MIN_TIME, d.flight + SWOOP_SPARE);

/** Velocidade máxima (m/s) de uma vértebra do corpo perto de uma pedra: 0,5 m por quadro a 120 Hz, acima dos 0,3 m da cabeça no rasante. */
export const RING_BODY_SPEED = 60;
/** Distância (m) além da folga da pedra em que o corpo já anda com o limite de `RING_BODY_SPEED`. */
const RING_NEAR = 3;

/** O ponto (com o raio do corpo `radius`) está perto de uma pedra que o barra: dentro da folga mais `RING_NEAR`, e abaixo do topo dela. */
function nearRing(p: V3, radius: number): boolean {
  for (const b of ringBlocks()) {
    if (p.y - radius > b.top) continue;
    if (nearestOnBlock(b, p.x, p.z).d < ringReach(radius) + RING_NEAR) return true;
  }
  return false;
}

/**
 * A vértebra vai pra `want` (o ponto da corrente), mas perto de uma pedra anda no máximo `RING_BODY_SPEED` por segundo: sem isso o
 * corpo atravessado pela pedra era empurrado pro lado mais perto, e a vértebra que passava da linha do centro saltava até 2,3 m
 * pro outro lado num quadro. Limitada, ela contorna a pedra rente à borda (o empurrão por quadro é só o que ela entrou) e alcança
 * o ponto da corrente quando a pedra deixa. Longe das pedras o corpo segue a corrente sem limite.
 */
function followNearRing(from: V3, want: V3, radius: number, dt: number): V3 {
  const max = RING_BODY_SPEED * dt;
  const move = sub(want, from);
  const m = len(move);
  if (m <= max || !(nearRing(from, radius) || nearRing(want, radius))) return want;
  return add(from, scale(move, max / m));
}

/** Nos primeiros 40% do voo o rasante ainda corrige a mira; depois a linha está travada. */
export const SWOOP_TRACK_FRAC = 0.4;
/** Giro máximo da mira (rad/s): acompanha quem corre de lado, mas não quem esquiva (o dash desloca ~4 m de uma vez). */
export const SWOOP_TURN = 0.8;

/** Tempo até o rasante chegar a `d` metros: arranca (90 m/s²) e depois cruza a swoopSpeed. */
const swoopEta = (d: number): number => 0.4 + Math.max(0, d - 10) / T.swoopSpeed;

/** Gira o rumo do rasante (no plano) em direção ao jogador, com giro limitado. */
function trackSwoop(d: Dragon, p: State["player"], dt: number): void {
  const head = d.spine[0];
  const reach = Math.hypot(d.anchor.x - head.x, d.anchor.z - head.z);
  const cur = Math.atan2(d.anchor.z - head.z, d.anchor.x - head.x);
  const lead = swoopEta(Math.hypot(p.pos.x - head.x, p.pos.z - head.z));
  const want = Math.atan2(p.pos.z + p.vel.z * lead - head.z, p.pos.x + p.vel.x * lead - head.x);
  let diff = want - cur;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;
  const turn = Math.max(-SWOOP_TURN * dt, Math.min(SWOOP_TURN * dt, diff));
  d.anchor = v3(head.x + Math.cos(cur + turn) * reach, d.anchor.y, head.z + Math.sin(cur + turn) * reach);
}

/**
 * Velocidade máxima (m/s) da descida da cabeça no rasante, em altura: 0,4 m por quadro a 120 Hz. Sem ela, um rasante lançado de
 * cima do jogador (a reta da descida é quase vertical) baixava a cabeça 9,7 m num quadro e as vértebras de trás saltavam até 2,3 m
 * de lado. Com ela a cabeça ainda desce depressa (mais que a corrida de 36 m/s) e o corpo vem atrás sem estalar.
 */
export const SWOOP_DROP_SPEED = 48;

/** A altura da cabeça segue a reta da descida: à altura do jogador quando passa por ele, rasante depois; a descida é limitada por `SWOOP_DROP_SPEED`. */
function glideSwoop(d: Dragon, dt: number): number {
  const head = d.spine[0];
  const ahead = Math.hypot(d.anchor.x - head.x, d.anchor.z - head.z) - SWOOP_OVERSHOOT;
  const line = SWOOP_Y + d.dive * Math.max(0, ahead);
  const maxDy = SWOOP_DROP_SPEED * dt;
  const y = Math.min(head.y + maxDy, Math.max(head.y - maxDy, line));
  const vy = (y - head.y) / dt;
  head.y = y;
  return vy;
}

/** Encostou no jogador durante um ataque de contato? Um acerto por ataque. */
function contact(s: State): void {
  const d = s.dragon;
  if (d.struck) return;
  const pc = bodyCenter(s.player);
  for (let i = 0; i < 12; i++) {
    if (dist(d.spine[i], pc) < spineRadius(i) + T.bodyR) {
      d.struck = hurtPlayer(s, Math.round(T.swoopDamage * damageMult(d)));
      return;
    }
  }
}

export function stepDragon(s: State, dt: number): void {
  const d = s.dragon;
  const p = s.player;
  d.t += dt;
  d.flash = Math.max(0, d.flash - dt);
  const toPlayer = norm(sub(bodyCenter(p), d.spine[0]), d.face);
  let mouthGoal = 0;

  switch (d.mode) {
    case "circle": {
      d.orbit += d.orbitDir * (d.enraged ? 0.75 : 0.6) * dt;
      seek(d, orbitPoint(d, s.time), d.enraged ? 20 : 16, 30, dt);
      turnFace(d, norm(d.vel, d.face), 6, dt);
      if (d.t > d.modeDur) startAttack(s);
      break;
    }
    case "breathTell": {
      seek(d, hoverPoint(d, p.pos), 12, 25, dt);
      turnFace(d, toPlayer, 8, dt);
      mouthGoal = 1;
      if (d.t > breathTellSeconds(d) + d.hold) {
        d.fireCd = 0;
        s.events.push({ type: "snap" });
        setMode(d, "breath");
      }
      break;
    }
    case "breath": {
      seek(d, hoverPoint(d, p.pos), 12, 25, dt);
      turnFace(d, toPlayer, 8, dt);
      mouthGoal = 1;
      d.fireCd -= dt;
      while (d.fireCd <= 0) {
        spitFire(s);
        d.fireCd += (d.enraged ? 0.22 : 0.13) / (fireHaste(d) * d.species.fireRate);
      }
      if (d.t > 2.2) setMode(d, "recover");
      break;
    }
    case "swoopTell": {
      seek(d, d.anchor, 6, 20, dt);
      turnFace(d, toPlayer, 8, dt);
      mouthGoal = 0.6;
      if (d.t > swoopTellSeconds(d) + d.hold) {
        s.events.push({ type: "snap" });
        // trava a linha do rasante, antecipando um pouco o jogador
        const lead = swoopEta(Math.hypot(p.pos.x - d.spine[0].x, p.pos.z - d.spine[0].z));
        const aim = v3(p.pos.x + p.vel.x * lead, 1.5, p.pos.z + p.vel.z * lead);
        const dir = norm(sub(aim, d.spine[0]));
        d.anchor = v3(aim.x + dir.x * SWOOP_OVERSHOOT, SWOOP_Y, aim.z + dir.z * SWOOP_OVERSHOOT);
        d.overshoot = Math.hypot(dir.x, dir.z) * SWOOP_OVERSHOOT;
        d.flight = dist(d.spine[0], d.anchor) / T.swoopSpeed;
        // desce em reta: chega à altura do jogador quando passa por ele (e não 18 m depois, lá em cima)
        d.dive = Math.max(0, (d.spine[0].y - SWOOP_Y) / Math.max(1, Math.hypot(aim.x - d.spine[0].x, aim.z - d.spine[0].z)));
        setMode(d, "swoop");
      }
      break;
    }
    case "swoop": {
      if (d.t < d.flight * SWOOP_TRACK_FRAC) trackSwoop(d, p, dt);
      // a corrida é no plano; a altura vem da reta da descida (glideSwoop)
      seek(d, v3(d.anchor.x, d.spine[0].y, d.anchor.z), T.swoopSpeed, 90, dt);
      const vy = glideSwoop(d, dt);
      turnFace(d, norm(v3(d.vel.x, vy, d.vel.z), d.face), 10, dt);
      mouthGoal = 0.4;
      contact(s);
      if (dist(d.spine[0], d.anchor) < 3 || d.t > swoopTimeout(d)) setMode(d, "recover");
      break;
    }
    case "slamDive": {
      seek(d, d.anchor, 28, 60, dt);
      turnFace(d, norm(d.vel, d.face), 10, dt);
      contact(s);
      if (dist(d.spine[0], d.anchor) < 1.5 || d.t > 2.5) {
        s.waves.push({ x: d.anchor.x, z: d.anchor.z, r: 0 });
        s.events.push({ type: "slam", pos: { ...d.anchor } });
        setMode(d, "slamLanded");
      }
      break;
    }
    case "slamLanded": {
      seek(d, d.anchor, 6, 30, dt);
      turnFace(d, toPlayer, 4, dt);
      mouthGoal = 0.3;
      if (!d.waved && d.t > 1.5) {
        d.waved = true;
        s.waves.push({ x: d.anchor.x, z: d.anchor.z, r: 0 });
        s.events.push({ type: "slam", pos: { ...d.anchor } });
      }
      if (d.t > 3.4) setMode(d, "recover");
      break;
    }
    case "recover": {
      d.orbit += d.orbitDir * 0.3 * dt;
      seek(d, orbitPoint(d, s.time), 16, 30, dt);
      turnFace(d, norm(d.vel, d.face), 6, dt);
      if (d.t > 1.2) {
        d.modeDur = (d.enraged ? 1.6 + roll(s) * 1.2 : 2.5 + roll(s) * 2) / haste(d);
        if (roll(s) < 0.3) d.orbitDir = -d.orbitDir;
        setMode(d, "circle");
      }
      break;
    }
    case "dead": {
      d.vel = v3(d.vel.x * (1 - 2 * dt), d.vel.y - T.gravity * dt, d.vel.z * (1 - 2 * dt));
      d.spine[0] = add(d.spine[0], scale(d.vel, dt));
      break;
    }
  }

  d.mouth += (mouthGoal - d.mouth) * (1 - Math.exp(-10 * dt));
  // a cabeça desvia das pedras do anel; o rasante de frente pra uma pedra termina ali (e volta pra órbita)
  if (ringAvoids() && d.mode !== "dead" && holdHead(d) && d.mode === "swoop" && Math.hypot(d.vel.x, d.vel.z) < 0.5 * T.swoopSpeed) setMode(d, "recover");

  // corrente: cada vértebra a SPACING da anterior, nenhuma atravessa o chão
  for (let i = 0; i < SPINE_N; i++) {
    if (i > 0) {
      const dir = norm(sub(d.spine[i], d.spine[i - 1]), v3(0, 0, -1));
      const want = add(d.spine[i - 1], scale(dir, SPACING));
      d.spine[i] = ringAvoids() ? followNearRing(d.spine[i], want, spineRadius(i), dt) : want;
    }
    if (i > 0 && ringAvoids()) pushOutOfRing(d.spine[i], spineRadius(i));
    const floor = spineRadius(i) * 0.8;
    if (d.spine[i].y < floor) {
      d.spine[i].y = floor;
      if (i === 0 && d.vel.y < 0) d.vel.y = 0;
    }
  }
}
