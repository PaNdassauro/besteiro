/**
 * A borda do cume: um círculo de menires em volta da arena do dragão, pra que quem luta (de dentro) e quem chega (de
 * fora) leia onde acaba o chão da luta em 1 bit. O raio é o da regra (`T.arenaR`, a que `ARENA_ENV.clampXZ` impõe ao
 * besteiro) mais uma folga: as pedras ficam LOGO FORA dele, então no duelo nada prende nem atrapalha a esquiva, e fora
 * do duelo elas colidem como pedra (`world.ts` registra `ringShapes`). Os vãos são largos de propósito (o vão é só
 * marcação: a regra já segura o jogador no raio). O dragão NÃO atravessa as pedras: o rasante segue além do jogador, então
 * ao passar do raio da arena ele sobe acima do topo (`ringClearance` em `dragon.ts`, `T.ringClearY`). O portal (duas
 * pedras mais altas e um lintel) NÃO fica no anel: a trilha do pico (`peakTrail`) sobe em espiral e chega tangente, e um
 * portal no anel se veria de lado (dois pilares sobrepostos, sem vão). Ele atravessa a própria trilha, `PORTAL_BACK` m
 * antes do fim: o rumo da trilha ali é a normal do vão e as pedras ficam uma de cada lado (quase em linha radial), então
 * quem sobe o vê de frente. O anel tem 12 soltas espalhadas pelo círculo todo, com UM vão de entrada (igual aos outros)
 * em `portalAngle`, onde a trilha acaba. Puro: só relevo e dados, nada de three; a malha mora em `render/world/peakRing.ts`.
 *
 * A régua do filtro (a `d` metros uma coluna de tela vale ~0,016·d m e uma linha ~0,032·d m): do centro à borda (36 m) uma
 * coluna é 0,58 m e uma linha 1,15 m, então uma pedra de 2 m de largura e 5 m de altura tem 3,5 colunas por 4,3 linhas.
 */
import { T } from "../tuning";
import { groundAt } from "./field";
import { type Box } from "./collide";
import { peakTrail, place } from "./layout";
import { hash2 } from "./noise";

/** Folga (m) entre o raio da regra e a face de dentro de uma pedra: o corpo do besteiro mais a esquiva não encostam nela. */
export const RING_GAP = 0.6;
/** Pedras ao todo: 12 soltas e 2 do portal. */
export const RING_STONES = 14;
export const RING_LOOSE = RING_STONES - 2;
/** Meia distância (m) entre as duas pedras do portal, centro a centro: dá um vão de ~4,6 m entre as faces. */
export const PORTAL_HALF = 3.5;
/** Quantos metros de trilha (ao longo da polilinha) antes do fim fica o centro do portal. */
export const PORTAL_BACK = 2;
/** Folga mínima (m, borda a borda) entre uma solta e uma pedra do portal. */
export const PORTAL_CLEAR = 3;
/** Altura (m, acima do chão do cume) das soltas (mín e máx) e do portal; o lintel pesa LINTEL_H em cima dele. */
export const STONE_H: readonly [number, number] = [5, 7];
export const PORTAL_H = 8;
export const LINTEL_H = 1.8; // a 44 m uma linha de célula tem ~1,4 m: com 1,1 m a verga sumia entre os dois pilares
/** Tamanho da planta: largura (tangente) e profundidade (raio) das soltas; o portal é um pouco maior. */
export const STONE_W: readonly [number, number] = [2, 2.6];
export const STONE_D: readonly [number, number] = [1.4, 1.8];
export const PORTAL_W = 2.4;
export const PORTAL_D = 1.8;
/** Inclinação máxima (rad) pra fora e de lado das soltas (~6°); o portal fica reto. */
export const LEAN_MAX = 0.1;
/**
 * Declive máximo (tangente) do chão onde uma pedra pisa. A rampa da trilha corta a encosta num trecho do círculo (uns
 * 85° a 110° em planta), onde nenhum chão a 35 m do centro passa de ~1,2; as soltas procuram o chão mais manso por perto
 * (±9°) e as demais ficam em ~0,25. A pedra é enterrada até o pé mais baixo, então um declive de 1,3 (52°) não a deixa no ar.
 */
export const RING_MAX_SLOPE = 1.3;
/** Declive (tangente) que conta como chão manso: a busca da solta só alarga (de ±9° a ±14°) se o melhor achado passa disso. */
const RING_FLAT_SLOPE = 0.3;
/** Distância angular mínima (rad, ~17°) entre duas soltas na busca de chão manso: mantém o céu entre elas acima de 8 m. */
const RING_MIN_SPACING = (17 * Math.PI) / 180;
/**
 * A boca do anel (rad, em torno do centro): do lado de quem chega (ângulo menor que `portalAngle`, a trilha sobe em
 * espiral no sentido do ângulo crescente) não há solta nos últimos `before` rad, e depois do fim da trilha só a
 * partir de `after`. Com as soltas espalhadas por igual, duas caíam a 4 m da trilha logo antes do portal e o tapavam
 * de quem subia (medido em print a 30 e a 44 m). `before` cobre também o trecho íngreme do círculo que a rampa da
 * trilha corta (com 0,95 a pedra da ponta pisava num declive de 1,304, acima do `RING_MAX_SLOPE`).
 */
export const RING_MOUTH = { before: 1.37, after: 0.3 } as const;

export type RingStone = {
  x: number;
  z: number;
  /** ângulo da pedra em torno do centro (rad, `atan2(z - cz, x - cx)` em planta) */
  angle: number;
  /** chão sob o centro dela */
  ground: number;
  /** giro (rad) de uma caixa do three: o x local cai na tangente do círculo (nas do portal, ao longo do vão) */
  yaw: number;
  /** largura (tangente) e profundidade (raio) */
  w: number;
  d: number;
  /** altura do topo acima do chão do CUME (não do pé dela: a encosta cai um pouco do lado de fora) */
  h: number;
  /** inclinação pra fora (rad) e de lado (rad) */
  lean: number;
  roll: number;
  portal: boolean;
};

export type PeakRing = {
  cx: number;
  cz: number;
  /** chão do cume, no centro */
  floor: number;
  /** o raio da regra da arena e o raio (do centro) em que as pedras ficam, no mínimo */
  arenaR: number;
  ringR: number;
  /** o rumo (rad, em planta, visto do centro) do fim da trilha: é onde fica o vão de entrada do anel */
  portalAngle: number;
  /** o portal: centro P na trilha e o rumo (rad) da trilha ali, de quem sobe (a normal do vão) */
  portal: { x: number; z: number; dir: number };
  stones: RingStone[];
  /** o lintel do portal: centro (x, z), comprimento ao longo do vão, profundidade, altura da base e espessura */
  lintel: { x: number; z: number; yaw: number; len: number; d: number; y: number; thick: number };
};

const slopeAt = (x: number, z: number): number => Math.hypot(groundAt(x + 1.5, z) - groundAt(x - 1.5, z), groundAt(x, z + 1.5) - groundAt(x, z - 1.5)) / 3;
/** Ponto da polilinha a `back` m (de trilha) antes do fim e o rumo (rad) do trecho em que cai. */
function trailBack(back: number): { x: number; z: number; dir: number } {
  const t = peakTrail();
  let left = back;
  for (let i = t.length - 1; i > 0; i--) {
    const a = t[i - 1];
    const b = t[i];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len >= left) {
      const f = left / len;
      return { x: b.x + (a.x - b.x) * f, z: b.z + (a.z - b.z) * f, dir: Math.atan2(b.z - a.z, b.x - a.x) };
    }
    left -= len;
  }
  throw new Error("trilha do pico mais curta que PORTAL_BACK");
}
const lerp = (a: readonly [number, number], t: number): number => a[0] + (a[1] - a[0]) * t;
/** Giro do three que põe o x local na tangente de um ângulo `a` (e o z local apontando pro centro). */
const tangentYaw = (a: number): number => -a - Math.PI / 2;

let cache: PeakRing | null = null;

/** O círculo de pedras do cume, sempre o mesmo: calculado uma vez do relevo e da trilha. */
export function peakRing(): PeakRing {
  if (cache) return cache;
  const p = place("pico");
  const cx = p.x;
  const cz = p.z;
  const floor = groundAt(cx, cz);
  const end = peakTrail().at(-1);
  if (!end) throw new Error("trilha do pico vazia");
  const portalAngle = Math.atan2(end.z - cz, end.x - cx);
  const arenaR = T.arenaR;
  // o centro de uma pedra fica a meia profundidade da face de dentro, que fica a RING_GAP do raio da regra
  const ringR = arenaR + RING_GAP + PORTAL_D / 2;
  const stones: RingStone[] = [];

  // o portal: duas pedras altas sobre a trilha, uma de cada lado, o vão perpendicular ao rumo de quem sobe
  const portal = trailBack(PORTAL_BACK);
  const nx = -Math.sin(portal.dir);
  const nz = Math.cos(portal.dir);
  const beta = Math.atan2(nz, nx);
  const portalStone = (side: 1 | -1): RingStone => {
    const x = portal.x + nx * PORTAL_HALF * side;
    const z = portal.z + nz * PORTAL_HALF * side;
    // o x local da caixa cai em (cos yaw, -sin yaw): pra ele cair em n = (cos beta, sin beta), yaw = -beta
    return { x, z, angle: Math.atan2(z - cz, x - cx), ground: groundAt(x, z), yaw: -beta, w: PORTAL_W, d: PORTAL_D, h: PORTAL_H, lean: 0, roll: 0, portal: true };
  };
  const pair = [portalStone(-1), portalStone(1)];
  /** A solta cabe sem encostar no portal (borda a borda, pela distância entre centros menos as meias diagonais)? */
  const clearOfPortal = (s: RingStone): boolean =>
    pair.every((p) => Math.hypot(s.x - p.x, s.z - p.z) - Math.hypot(s.w, s.d) / 2 - Math.hypot(p.w, p.d) / 2 >= PORTAL_CLEAR);

  const make = (i: number, angle0: number, nudge: boolean, placed: readonly RingStone[]): RingStone => {
    const k = (n: number): number => hash2(i, n, 4411);
    const w = lerp(STONE_W, k(1));
    const d = lerp(STONE_D, k(2));
    // a pedra solta procura, por perto (±9° e só pra fora), o chão de menor declive; se ainda é íngreme, alarga a busca pra ±14°
    let best = { a: angle0, r: ringR + 0.5 * k(3), s: Infinity };
    const jr = 0.4 * k(3); // o raio varia um pouco de pedra a pedra
    if (nudge) {
      for (const reach of [9, 14]) {
        if (best.s <= RING_FLAT_SLOPE) break;
        for (let da = -reach; da <= reach; da += 1) {
          for (const dr of [0, 0.5, 1, 1.5]) {
            const a = angle0 + (da * Math.PI) / 180;
            const off = Math.atan2(Math.sin(a - portalAngle), Math.cos(a - portalAngle));
            if (off > -RING_MOUTH.before && off < RING_MOUTH.after) continue; // a busca de chão não entra na boca
            if (placed.some((o) => Math.abs(Math.atan2(Math.sin(a - o.angle), Math.cos(a - o.angle))) < RING_MIN_SPACING)) continue; // não encosta nas vizinhas já postas
            const r = ringR + dr + jr;
            const s = slopeAt(cx + Math.cos(a) * r, cz + Math.sin(a) * r) + Math.abs(da) * 0.01 - dr * 0.002;
            if (s < best.s) best = { a, r, s };
          }
        }
      }
    }
    const x = cx + Math.cos(best.a) * best.r;
    const z = cz + Math.sin(best.a) * best.r;
    return {
      x,
      z,
      angle: best.a,
      ground: groundAt(x, z),
      yaw: tangentYaw(best.a),
      w,
      d,
      h: lerp(STONE_H, k(4)),
      lean: LEAN_MAX * (0.25 + 0.75 * k(5)),
      roll: LEAN_MAX * 0.5 * (k(6) - 0.5) * 2,
      portal: false,
    };
  };

  stones.push(...pair);
  // as soltas: espalhadas por igual no resto do círculo, de uma ponta à outra da boca (ver RING_MOUTH)
  const arc = Math.PI * 2 - RING_MOUTH.after - RING_MOUTH.before;
  for (let n = 0; n < RING_LOOSE; n++) {
    // (a sacudida semeada não vale nas duas pontas: elas marcam a boca)
    const jitter = n === 0 || n === RING_LOOSE - 1 ? 0 : ((hash2(n, 9, 4411) - 0.5) * 3 * Math.PI) / 180;
    const base = portalAngle + RING_MOUTH.after + (arc * n) / (RING_LOOSE - 1) + jitter;
    const placed = stones.filter((q) => !q.portal);
    let st = make(n + 2, base, true, placed);
    if (!clearOfPortal(st)) st = make(n + 2, base, false, placed); // perto do portal fica na marca, sem procurar chão
    stones.push(st);
  }
  const sep = Math.hypot(pair[1].x - pair[0].x, pair[1].z - pair[0].z);
  cache = {
    cx,
    cz,
    floor,
    arenaR,
    ringR,
    portalAngle,
    portal,
    stones,
    lintel: { x: portal.x, z: portal.z, yaw: -beta, len: sep + PORTAL_W + 0.8, d: PORTAL_D, y: floor + PORTAL_H, thick: LINTEL_H },
  };
  return cache;
}

/** A colisão das pedras: uma caixa por pedra (o lintel é alto demais pra encostar em alguém). */
export function ringShapes(): Box[] {
  return peakRing().stones.map((s) => ({ kind: "box", x: s.x, z: s.z, hw: s.w / 2, hd: s.d / 2, rot: s.yaw }));
}

/** Distância (m) do ponto ao centro do cume, em planta. */
export function peakDistance(x: number, z: number): number {
  const r = peakRing();
  return Math.hypot(x - r.cx, z - r.cz);
}
