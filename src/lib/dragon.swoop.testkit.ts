import { createDragon, spineRadius, swoopTellSeconds, type DragonMode } from "./dragon";
import { createGame, step } from "./game";
import { NO_INPUT } from "./player";
import { T } from "./tuning";
import { v3 } from "./vec";
import { peakRing } from "./world/peakRing";

/** Instrumentos dos testes do rasante junto do anel de menires (`dragon.ring.test.ts`, `dragon.rim.test.ts`). */
export const DT = 1 / 120;

/** Se um ponto (coordenadas do duelo, y acima do chão do cume) está dentro da pedra ou do lintel. */
export function insideStone(x: number, y: number, z: number): string | null {
  const ring = peakRing();
  const wx = x + ring.cx;
  const wz = z + ring.cz;
  const local = (cx: number, cz: number, yaw: number): { lx: number; lz: number } => {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const dx = wx - cx;
    const dz = wz - cz;
    return { lx: dx * c - dz * s, lz: dx * s + dz * c };
  };
  for (const [i, st] of ring.stones.entries()) {
    const { lx, lz } = local(st.x, st.z, st.yaw);
    if (Math.abs(lx) <= st.w / 2 && Math.abs(lz) <= st.d / 2 && y < st.h) return `pedra ${i} (topo ${st.h.toFixed(1)} m)`;
  }
  const li = ring.lintel;
  const { lx, lz } = local(li.x, li.z, li.yaw);
  const base = li.y - ring.floor;
  if (Math.abs(lx) <= li.len / 2 && Math.abs(lz) <= li.d / 2 && y >= base && y < base + li.thick) return "lintel";
  return null;
}

/** Abaixo deste raio do centro (m) nenhuma pedra do anel está ao alcance de uma esfera do corpo (as pedras ficam a ~35 m, a esfera tem até 1,5 m). */
const INSIDE_FROM_R = 30;

/**
 * Quanto (m, em planta) a ESFERA de raio `radius` centrada em (x, y, z) (coordenadas do duelo) entra na CAIXA da pedra mais fundo: o raio menos
 * a distância do centro à caixa, 0 se a esfera não a toca (ou passa por cima do topo). É a medida do crítico (rodada 16, Dário): o teste de
 * `insideStone` só olha o centro da vértebra, e o corpo do dragão tem até 1,5 m de raio. O portal fica fora (as pernas dele não barram o rasante).
 */
export function sphereInsideStone(x: number, y: number, z: number, radius: number): number {
  if (Math.hypot(x, z) < INSIDE_FROM_R) return 0;
  const ring = peakRing();
  const wx = x + ring.cx;
  const wz = z + ring.cz;
  let worst = 0;
  for (const st of ring.stones) {
    if (st.portal || y - radius > st.h) continue;
    const c = Math.cos(st.yaw);
    const s = Math.sin(st.yaw);
    const dx = wx - st.x;
    const dz = wz - st.z;
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    const d = Math.hypot(Math.max(0, Math.abs(lx) - st.w / 2), Math.max(0, Math.abs(lz) - st.d / 2));
    worst = Math.max(worst, radius - d);
  }
  return worst;
}

/** O jogador corre de lado (`side`) e esquiva `dashAfter` s depois do fim do aviso (null = não esquiva). */
export type Move = { side: -1 | 0 | 1; dashAfter: number | null };

/** Os sete jeitos de mover que os testes do rasante usam: parado, correndo de lado e esquivando em instantes diferentes. */
export const MOVES: readonly Move[] = [
  { side: 0, dashAfter: null },
  { side: 1, dashAfter: null },
  { side: -1, dashAfter: null },
  { side: 1, dashAfter: 0.15 },
  { side: -1, dashAfter: 0.3 },
  { side: 1, dashAfter: 0.55 },
  { side: 0, dashAfter: 0.05 },
];

export type Pass = {
  /** o golpe do rasante (só ele conta: o que vem depois é outro ataque) */
  hit: { t: number; dmg: number } | null;
  /** o primeiro ponto da espinha que entrou numa pedra, descrito */
  clash: string | null;
  /** o quanto a esfera de uma vértebra entrou na caixa de uma pedra, no pior quadro e na pior vértebra (`sphereInsideStone`, com `spineRadius`) */
  maxInside: number;
  /** o ponto mais longe do centro que a espinha alcançou */
  peakR: number;
  /** a maior subida de uma vértebra num quadro (m), contando só as que estão a menos de `RISE_RADIUS` do centro */
  maxRise: number;
  /** o raio mais longe do centro que o jogador chegou durante o rasante */
  playerR: number;
  /** o maior deslocamento de uma vértebra num quadro do rasante, em planta e em altura (m, valor absoluto): a corrida da cabeça é `T.swoopSpeed` × `DT` = 0,3 m */
  maxPlan: number;
  maxLift: number;
  /** o rasante acabou (virou `recover`) a mais de `FAR_FROM_ANCHOR` m da âncora, em planta: parou de cara numa pedra ou estourou o tempo */
  endedFar: boolean;
};

/** A que distância (m, em planta) da âncora um rasante que acabou conta como "acabou longe do alvo". */
export const FAR_FROM_ANCHOR = 3;

/** Até que distância do centro (m) a subida de uma vértebra conta pro limite de 1 m por quadro. */
export const RISE_RADIUS = 40;

/** Um rasante com o jogador em (px, pz): devolve o golpe, a maior subida por quadro e se algum ponto da espinha entrou numa pedra. */
export function swoopAt(level: number, seed: number, px: number, pz: number, move: Move = { side: 0, dashAfter: null }): Pass {
  const s = createGame(seed);
  s.dragon = createDragon(level);
  s.player.hp = Infinity;
  s.player.pos.x = px;
  s.player.pos.z = pz;
  const head = s.dragon.spine[0];
  s.dragon.mode = "swoopTell";
  s.dragon.t = 0;
  s.dragon.anchor = v3(head.x, head.y + 4, head.z);
  const out: Pass = { hit: null, clash: null, maxInside: 0, peakR: 0, maxRise: 0, playerR: 0, maxPlan: 0, maxLift: 0, endedFar: false };
  const tell = swoopTellSeconds(s.dragon);
  const total = tell + 6;
  let left = false;
  let prev = s.dragon.spine.map((v) => ({ x: v.x, y: v.y, z: v.z }));
  for (let t = 0; t < total; t += DT) {
    const wasSwoop = (s.dragon.mode as DragonMode) === "swoop";
    const dash = move.dashAfter !== null && t >= tell + move.dashAfter && t < tell + move.dashAfter + DT;
    step(s, { ...NO_INPUT, yaw: Math.atan2(-px, -pz), moveX: move.side, dash }, DT);
    const hurt = s.events.find((e) => e.type === "hurt");
    // só o golpe do rasante conta pro dano (o que vem depois já é outro ataque, de outro estado)
    if (wasSwoop && hurt && !out.hit && hurt.type === "hurt") out.hit = { t, dmg: hurt.dmg };
    s.events.length = 0;
    if (wasSwoop) out.playerR = Math.max(out.playerR, Math.hypot(s.player.pos.x, s.player.pos.z));
    for (const [i, v] of s.dragon.spine.entries()) {
      const r = Math.hypot(v.x, v.z);
      out.peakR = Math.max(out.peakR, r);
      if (r < RISE_RADIUS) out.maxRise = Math.max(out.maxRise, v.y - prev[i].y);
      if (wasSwoop) {
        out.maxPlan = Math.max(out.maxPlan, Math.hypot(v.x - prev[i].x, v.z - prev[i].z));
        out.maxLift = Math.max(out.maxLift, Math.abs(v.y - prev[i].y));
      }
      out.maxInside = Math.max(out.maxInside, sphereInsideStone(v.x, v.y, v.z, spineRadius(i)));
      const c = insideStone(v.x, v.y, v.z);
      if (c && !out.clash) out.clash = `${c} em (${v.x.toFixed(1)}, ${v.y.toFixed(1)}, ${v.z.toFixed(1)}) t=${t.toFixed(2)}`;
    }
    prev = s.dragon.spine.map((v) => ({ x: v.x, y: v.y, z: v.z }));
    if (wasSwoop && (s.dragon.mode as DragonMode) === "recover" && s.dragon.t < DT) {
      const h = s.dragon.spine[0];
      if (Math.hypot(s.dragon.anchor.x - h.x, s.dragon.anchor.z - h.z) > FAR_FROM_ANCHOR) out.endedFar = true;
    }
    if ((s.dragon.mode as DragonMode) !== "swoop" && (s.dragon.mode as DragonMode) !== "swoopTell") left = true;
    if (left && t > tell + 4) break;
  }
  return out;
}

/** Roda `fn` com o dragão SEM desviar das pedras (`T.ringInside` infinito): o rasante de antes do anel, a régua do que se perde. */
export function withoutRing<R>(fn: () => R): R {
  const saved = T.ringInside;
  Object.assign(T, { ringInside: Infinity });
  try {
    return fn();
  } finally {
    Object.assign(T, { ringInside: saved });
  }
}
