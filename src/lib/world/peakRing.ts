/**
 * A borda do cume: um círculo de menires em volta da arena do dragão, pra que quem luta (de dentro) e quem chega (de
 * fora) leia onde acaba o chão da luta em 1 bit. O raio é o da regra (`T.arenaR`, a que `ARENA_ENV.clampXZ` impõe ao
 * besteiro) mais uma folga: as pedras ficam LOGO FORA dele, então no duelo nada prende nem atrapalha a esquiva, e fora
 * do duelo elas colidem como pedra (`world.ts` registra `ringShapes`). Os vãos são largos de propósito (o vão é só
 * marcação: a regra já segura o jogador no raio), mas nenhum passa de `RING_MAX_GAP`: do lado da chegada, onde a trilha
 * corta a encosta e uma pedra alta não para em pé, o marco é BAIXO (`low`: pedra rasa, que ainda sobe a `LOW_CREST` acima do chão do cume pra se ver de dentro da arena). O dragão NÃO atravessa as
 * pedras: o rasante segue além do jogador, e ao chegar numa pedra alta desvia dela em planta, sem subir (`ringBlocks` e
 * `pushOutOfRing` em `dragon.ts`, entrada máxima `T.ringInside`). O portal (duas pernas e um lintel) NÃO fica no anel: a trilha do pico (`peakTrail`) sobe em
 * espiral e chega tangente, e um portal no anel se veria de lado (dois pilares sobrepostos, sem vão). Também não fica
 * junto do fim da trilha: ali o ombro do cume e o anel de pilares do sítio (`sites.ts`, 14 a 39 m do centro) enchem o
 * fundo de tinta e o vão virava boca de caverna. Ele atravessa a própria trilha `PORTAL_BACK` m antes do fim, num trecho
 * em que quem sobe (de 20 a 44 m antes dele) o vê contra o CÉU: o vão é papel. O rumo da trilha ali é a normal do vão e as
 * pernas ficam uma de cada lado, então quem sobe o vê de frente. A entrada do anel (`RING_ENTRANCE`) fica em `portalAngle`,
 * onde a trilha acaba. Puro: só relevo e dados, nada de three; a malha mora em `render/world/peakRing.ts`.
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
/** Pedras ao todo: 14 marcos do anel (altos ou baixos) e 2 pernas do portal. */
export const RING_STONES = 16;
export const RING_LOOSE = RING_STONES - 2;
/** Meia distância (m) entre as duas pernas do portal, centro a centro: com pernas de `PORTAL_W` dá um vão de 6,2 m entre as faces. */
export const PORTAL_HALF = 4.4;
/** Quantos metros de trilha (ao longo da polilinha) antes do fim fica o centro do portal. */
export const PORTAL_BACK = 100;
/**
 * TETO (m, acima do chão do cume) que o topo do portal pode ter. Vem de quando o rasante do dragão subia por cima das pedras;
 * hoje ele desvia em planta (`ringBlocks` em `dragon.ts`) e o portal fica ABAIXO do chão do cume (a trilha sobe), a 100 m de
 * trilha da arena, então o topo dele cai bem longe desse teto. O teste daqui segue travando o teto: um portal que subisse
 * acima do chão do cume entraria no caminho do rasante.
 */
export const PORTAL_H = 8;
export const LINTEL_H = 1.8;
/** Altura (m) das pernas do portal acima do chão MAIS ALTO sob elas, e a espessura do lintel que assenta em cima. */
export const PORTAL_LEG_H = 13;
export const PORTAL_LINTEL_H = 2.4;
/** Altura (m, acima do chão do cume) das soltas altas (mín e máx). */
export const STONE_H: readonly [number, number] = [5, 7];
/** Tamanho da planta: largura (tangente) e profundidade (raio) das soltas altas; as pernas do portal têm `PORTAL_W` × `PORTAL_D`. */
export const STONE_W: readonly [number, number] = [2, 2.6];
export const STONE_D: readonly [number, number] = [1.4, 1.8];
export const PORTAL_W = 2.6;
export const PORTAL_D = 2.2;
/**
 * O marco baixo: pedra rasa de ao menos `LOW_H` m acima do PRÓPRIO chão, larga e funda, sem inclinar. Onde a encosta cai fundo
 * (até 4,5 m abaixo do cume) isso deixava o topo abaixo do chão do cume e o marco sumia de quem está dentro da arena (de dentro, os
 * marcos a 70° e 96° não se viam e o vão visível era de 79°): por isso o topo também sobe a `LOW_CREST` m acima do chão do CUME.
 */
export const LOW_H = 1.1;
/** Altura mínima (m acima do chão do cume) do topo de um marco baixo: ao nível dos olhos de quem está na arena, pra ele se ver contra o céu. */
export const LOW_CREST = 2;
export const LOW_W: readonly [number, number] = [1.8, 2.4];
export const LOW_D: readonly [number, number] = [1.3, 1.7];
/** Inclinação máxima (rad) pra fora e de lado das soltas (~6°); o portal e os marcos baixos ficam retos. */
export const LEAN_MAX = 0.1;
/**
 * Declive máximo (tangente) do chão onde uma pedra pisa. A rampa da trilha corta a encosta num trecho do círculo (uns
 * 85° a 110° em planta), onde nenhum chão a 35 m do centro passa de ~1,4; os marcos altos procuram o chão mais manso por
 * perto (±`RING_NUDGE`) e, se ele passa de `RING_TALL_SLOPE`, o marco vira BAIXO. A pedra é enterrada até o pé mais baixo.
 */
export const RING_MAX_SLOPE = 1.5;
/** Declive (tangente) acima do qual o marco do anel é baixo, não uma pedra alta. */
export const RING_TALL_SLOPE = 0.9;
/** Meia abertura (rad, 19°) da entrada: o vão do anel onde a trilha acaba, de uma pedra alta de cada lado. */
export const RING_ENTRANCE = (19 * Math.PI) / 180;
/** Maior vão angular (rad, 40°) entre dois marcos vizinhos do anel (centro a centro, visto do centro da arena). */
export const RING_MAX_GAP = (40 * Math.PI) / 180;
/** Quanto (graus) um marco do anel pode sair da marca regular à procura de chão manso: com 24,8° de passo, o vão máximo fica em ~35°. */
const RING_NUDGE = 5;
/** O anel de pilares e braziers do sítio do pico (`sites.ts`): raio, quantos pilares (braziers nos pares) e o raio dos braziers. */
export const CUME_PILLARS = { r: 39, n: 14, brazierR: 35, half: Math.SQRT2 * 1.5 } as const;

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
  /** altura do topo acima do chão do CUME (negativa se a pedra fica abaixo dele: o portal e os marcos da encosta) */
  h: number;
  /** o topo, em y de mundo (= chão do cume + h), e a altura dele acima do chão sob o centro (o que se vê da pedra) */
  top: number;
  rise: number;
  /** inclinação pra fora (rad) e de lado (rad) */
  lean: number;
  roll: number;
  portal: boolean;
  /** marco baixo (`LOW_H`): pedra rasa onde o chão é íngreme demais pra uma alta */
  low: boolean;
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
  /** o lintel do portal: centro (x, z), comprimento ao longo do vão, profundidade, altura da base (y de mundo) e espessura */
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
  const ringR = arenaR + RING_GAP + STONE_D[1] / 2;
  const stones: RingStone[] = [];

  // o portal: duas pernas sobre a trilha, uma de cada lado, o vão perpendicular ao rumo de quem sobe. O topo é o do chão
  // mais alto sob elas mais a altura da perna: as duas pernas e o lintel ficam num nível só, mesmo com a trilha em rampa
  const portal = trailBack(PORTAL_BACK);
  const nx = -Math.sin(portal.dir);
  const nz = Math.cos(portal.dir);
  const beta = Math.atan2(nz, nx);
  const legGround = (side: 1 | -1): number => groundAt(portal.x + nx * PORTAL_HALF * side, portal.z + nz * PORTAL_HALF * side);
  const portalTop = Math.max(legGround(-1), legGround(1)) + PORTAL_LEG_H;
  const portalStone = (side: 1 | -1): RingStone => {
    const x = portal.x + nx * PORTAL_HALF * side;
    const z = portal.z + nz * PORTAL_HALF * side;
    const ground = groundAt(x, z);
    // o x local da caixa cai em (cos yaw, -sin yaw): pra ele cair em n = (cos beta, sin beta), yaw = -beta
    return { x, z, angle: Math.atan2(z - cz, x - cx), ground, yaw: -beta, w: PORTAL_W, d: PORTAL_D, h: portalTop - floor, top: portalTop, rise: portalTop - ground, lean: 0, roll: 0, portal: true, low: false };
  };
  const pair = [portalStone(-1), portalStone(1)];

  // o anel de pilares e braziers do sítio (`sites.ts`): um marco não pisa neles (distância entre centros acima das meias diagonais)
  const obstacles: { x: number; z: number; r: number }[] = [];
  for (let i = 0; i < CUME_PILLARS.n; i++) {
    const th = (i / CUME_PILLARS.n) * Math.PI * 2;
    obstacles.push({ x: cx + Math.cos(th) * CUME_PILLARS.r, z: cz + Math.sin(th) * CUME_PILLARS.r, r: CUME_PILLARS.half });
    if (i % 2 === 0) obstacles.push({ x: cx + Math.cos(th) * CUME_PILLARS.brazierR, z: cz + Math.sin(th) * CUME_PILLARS.brazierR, r: 0.6 });
  }
  const clearOfSite = (x: number, z: number, half: number): boolean => obstacles.every((o) => Math.hypot(x - o.x, z - o.z) >= o.r + half + 0.8);

  /** Um marco do anel perto da marca `angle0`: procura (±RING_NUDGE°, só pra fora) o chão de menor declive que não pisa em pilar nem brazier. */
  const make = (i: number, angle0: number, nudge: boolean): RingStone => {
    const k = (n: number): number => hash2(i, n, 4411);
    const jr = 0.4 * k(3); // o raio varia um pouco de pedra a pedra
    const w0 = lerp(STONE_W, k(1));
    const d0 = lerp(STONE_D, k(2));
    const half0 = Math.hypot(w0, d0) / 2;
    let best = { a: angle0, r: ringR + jr, s: Infinity };
    for (let da = nudge ? -RING_NUDGE : 0; da <= (nudge ? RING_NUDGE : 0); da += 1) {
      for (const dr of [0, 0.5, 1, 1.5]) {
        const a = angle0 + (da * Math.PI) / 180;
        const r = ringR + dr + jr;
        const x = cx + Math.cos(a) * r;
        const z = cz + Math.sin(a) * r;
        if (!clearOfSite(x, z, half0)) continue;
        const s = slopeAt(x, z) + Math.abs(da) * 0.01 - dr * 0.002;
        if (s < best.s) best = { a, r, s };
      }
    }
    const x = cx + Math.cos(best.a) * best.r;
    const z = cz + Math.sin(best.a) * best.r;
    const ground = groundAt(x, z);
    const low = best.s > RING_TALL_SLOPE;
    const w = low ? lerp(LOW_W, k(1)) : w0;
    const d = low ? lerp(LOW_D, k(2)) : d0;
    const rise = low ? Math.max(LOW_H, floor + LOW_CREST - ground) : lerp(STONE_H, k(4)) + floor - ground; // a alta sobe ao nível do cume; a baixa, ao menos até LOW_CREST acima dele
    const top = ground + rise;
    return {
      x,
      z,
      angle: best.a,
      ground,
      yaw: tangentYaw(best.a),
      w,
      d,
      h: top - floor,
      top,
      rise,
      lean: low ? 0 : LEAN_MAX * (0.25 + 0.75 * k(5)),
      roll: low ? 0 : LEAN_MAX * 0.5 * (k(6) - 0.5) * 2,
      portal: false,
      low,
    };
  };

  stones.push(...pair);
  // os marcos do anel: das duas pedras que ladeiam a entrada (sem busca: marcam a boca) dando a volta por igual
  const arc = Math.PI * 2 - 2 * RING_ENTRANCE;
  for (let n = 0; n < RING_LOOSE; n++) {
    const end = n === 0 || n === RING_LOOSE - 1;
    // (a sacudida semeada não vale nas duas pontas)
    const jitter = end ? 0 : ((hash2(n, 9, 4411) - 0.5) * 3 * Math.PI) / 180;
    const base = portalAngle + RING_ENTRANCE + (arc * n) / (RING_LOOSE - 1) + jitter;
    stones.push(make(n + 2, base, !end));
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
    lintel: { x: portal.x, z: portal.z, yaw: -beta, len: sep + PORTAL_W + 1.2, d: PORTAL_D + 0.2, y: portalTop, thick: PORTAL_LINTEL_H },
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
