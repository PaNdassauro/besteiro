/**
 * A borda do cume: um círculo de menires em volta da arena do dragão, pra que quem luta (de dentro) e quem chega (de
 * fora) leia onde acaba o chão da luta em 1 bit. O raio é o da regra (`T.arenaR`, a que `ARENA_ENV.clampXZ` impõe ao
 * besteiro) mais uma folga: as pedras ficam LOGO FORA dele, então no duelo nada prende nem atrapalha a esquiva, e fora
 * do duelo elas colidem como pedra (`world.ts` registra `ringShapes`). Os vãos são largos de propósito (o dragão voa por
 * cima, e o vão é só marcação: a regra já segura o jogador no raio). Duas pedras, na direção em que a trilha do pico
 * chega (`peakTrail`), são mais altas e levam um lintel: de fora se lê "entrada". Puro: só relevo e dados, nada de three;
 * a malha mora em `render/world/peakRing.ts`.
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
/** Altura (m, acima do chão do cume) das soltas (mín e máx) e do portal; o lintel pesa 1,1 m em cima dele. */
export const STONE_H: readonly [number, number] = [5, 7];
export const PORTAL_H = 8;
export const LINTEL_H = 1.1;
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

export type RingStone = {
  x: number;
  z: number;
  /** ângulo da pedra em torno do centro (rad, `atan2(z, x)` em planta) */
  angle: number;
  /** chão sob o centro dela */
  ground: number;
  /** giro (rad) de uma caixa do three: o x local cai na tangente do círculo */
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
  /** o rumo (rad, em planta) em que a trilha chega: o do portal */
  portalAngle: number;
  stones: RingStone[];
  /** o lintel do portal: centro (x, z), comprimento ao longo da tangente, profundidade, altura da base e espessura */
  lintel: { x: number; z: number; yaw: number; len: number; d: number; y: number; thick: number };
};

const slopeAt = (x: number, z: number): number => Math.hypot(groundAt(x + 1.5, z) - groundAt(x - 1.5, z), groundAt(x, z + 1.5) - groundAt(x, z - 1.5)) / 3;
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

  const make = (i: number, angle0: number, portal: boolean, nudge: boolean): RingStone => {
    const k = (n: number): number => hash2(i, n, 4411);
    const w = portal ? PORTAL_W : lerp(STONE_W, k(1));
    const d = portal ? PORTAL_D : lerp(STONE_D, k(2));
    // a pedra solta procura, por perto (±9° e só pra fora), o chão de menor declive; o portal fica onde a trilha chega
    let best = { a: angle0, r: ringR + (portal ? 0 : 0.5 * k(3)), s: Infinity };
    const jr = portal ? 0 : 0.4 * k(3); // o raio varia um pouco de pedra a pedra
    if (nudge) {
      for (let da = -9; da <= 9; da += 1) {
        for (const dr of [0, 0.5, 1, 1.5]) {
          const a = angle0 + (da * Math.PI) / 180;
          const r = ringR + dr + jr;
          const s = slopeAt(cx + Math.cos(a) * r, cz + Math.sin(a) * r) + Math.abs(da) * 0.01 - dr * 0.002;
          if (s < best.s) best = { a, r, s };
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
      h: portal ? PORTAL_H : lerp(STONE_H, k(4)),
      lean: portal ? 0 : LEAN_MAX * (0.25 + 0.75 * k(5)),
      roll: portal ? 0 : LEAN_MAX * 0.5 * (k(6) - 0.5) * 2,
      portal,
    };
  };

  // o portal: duas pedras altas, uma de cada lado do rumo da trilha
  const half = Math.asin(PORTAL_HALF / ringR);
  stones.push(make(0, portalAngle - half, true, false), make(1, portalAngle + half, true, false));
  // as soltas: espalhadas por igual no resto do círculo, com uma sacudida semeada
  const span = Math.PI * 2 - 2 * half;
  for (let n = 0; n < RING_LOOSE; n++) {
    const base = portalAngle + half + (span * (n + 1)) / (RING_LOOSE + 1);
    stones.push(make(n + 2, base + ((hash2(n, 9, 4411) - 0.5) * 3 * Math.PI) / 180, false, true));
  }
  const [a, b] = [stones[0], stones[1]];
  const sep = Math.hypot(b.x - a.x, b.z - a.z);
  cache = {
    cx,
    cz,
    floor,
    arenaR,
    ringR,
    portalAngle,
    stones,
    lintel: { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, yaw: tangentYaw(portalAngle), len: sep + PORTAL_W + 0.8, d: PORTAL_D, y: floor + PORTAL_H, thick: LINTEL_H },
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
