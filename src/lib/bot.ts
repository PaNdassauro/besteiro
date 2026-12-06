import type { State } from "./game";
import { bodyCenter, eyePos, type Input } from "./player";
import { T } from "./tuning";
import { add, dist, rand, scale, sub } from "./vec";

/**
 * Um besteiro automático: mira com antecipação, anda de lado, esquiva, pula, sai do
 * fogo e bebe o frasco na hora calma. Serve de prova de que a luta é vencível (teste)
 * e de modo demonstração (`?demo`).
 */
export function botInput(s: State): Input {
  const d = s.dragon;
  const p = s.player;
  const eye = eyePos(p);

  // mira no pescoço, onde o corpo vai estar quando o virote chegar
  const target = d.spine[2];
  const eta = dist(eye, target) / T.boltSpeed;
  const lead = add(target, scale(d.vel, eta));
  lead.y += 0.5 * T.boltGravity * eta * eta;
  const to = sub(lead, eye);
  const yaw = Math.atan2(-to.x, -to.z);
  const pitch = Math.atan2(to.y, Math.hypot(to.x, to.z));

  // troca o lado do passo a cada 1,5 s; perto da borda, volta pro centro
  const side = Math.floor(s.time / 1.5) % 2 === 0 ? 1 : -1;
  const nearEdge = Math.hypot(p.pos.x, p.pos.z) > T.arenaR * 0.7;

  const pc = bodyCenter(p);
  const fireClose = s.fireballs.some((f) => dist(f.pos, pc) < 5);
  const swoopClose = (d.mode === "swoop" || d.mode === "slamDive") && dist(d.spine[0], pc) < 16;
  const waveClose = s.waves.some((w) => {
    const gap = Math.hypot(p.pos.x - w.x, p.pos.z - w.z) - w.r;
    return gap > 0 && gap < 3.5;
  });
  // pisando (ou quase) em fogo: pula por cima e segue andando
  const onFire = s.burns.some((b) => Math.hypot(p.pos.x - b.x, p.pos.z - b.z) < b.r + 1.2);
  const calm = d.mode === "circle" || d.mode === "recover";

  return {
    moveX: side,
    moveZ: nearEdge ? centerwardZ(s, yaw) : 0,
    jump: waveClose || onFire,
    dash: fireClose || swoopClose,
    heal: calm && p.hp < p.maxHp * 0.5,
    fire: d.mode !== "dead",
    aim: false,
    yaw,
    pitch,
  };
}

/** Componente frente/trás que aponta pro centro da arena, dado o olhar. */
function centerwardZ(s: State, yaw: number): number {
  const p = s.player.pos;
  const forwardDotCenter = -Math.sin(yaw) * -p.x + -Math.cos(yaw) * -p.z;
  return forwardDotCenter >= 0 ? 1 : -1;
}

/**
 * Habilidade de um bot: o perfeito é o teto de um jogador; o mediano erra como gente.
 *  - `reaction`: atraso (s) entre o perigo aparecer e o bot esquivar ou pular;
 *  - `dodgeMiss`: chance de ignorar de vez uma esquiva (a cada vez que o perigo começa);
 *  - `aimError`: erro de mira (rad, sorteado em cada fatia de 0,4 s), pra cada lado.
 */
export type BotSkill = { reaction: number; dodgeMiss: number; aimError: number };

export const PERFECT_BOT: BotSkill = { reaction: 0, dodgeMiss: 0, aimError: 0 };
/** O jogador mediano: reage em 0,25 s, erra 1 esquiva em 5 e mira com ~3° de erro (a 20 m, ~1 m de desvio). */
export const MEDIAN_BOT: BotSkill = { reaction: 0.25, dodgeMiss: 0.2, aimError: 0.05 };

/** Quanto dura a esquiva ignorada (s): depois disso o bot tenta de novo se o perigo continua. */
const MISS_WINDOW = 0.5;
const AIM_SLICE = 0.4;

/** Um bot com defeito: mesma decisão do perfeito, mas atrasada, às vezes sem esquiva e com a mira trêmula. Sorteio por semente. */
export function makeBot(skill: BotSkill, seed: number): (s: State) => Input {
  if (skill.reaction === 0 && skill.dodgeMiss === 0 && skill.aimError === 0) return botInput;
  let rng = seed * 2654435761 + 97;
  const roll = (): number => {
    const [v, next] = rand(rng);
    rng = next;
    return v;
  };
  const history: { t: number; dash: boolean; jump: boolean }[] = [];
  let prevDash = false;
  let ignoreUntil = -1;
  let slice = -1;
  let noiseYaw = 0;
  let noisePitch = 0;
  return (s) => {
    const perfect = botInput(s);
    history.push({ t: s.time, dash: perfect.dash, jump: perfect.jump });
    // o que o bot "viu" há `reaction` segundos
    let seen = history[0];
    let drop = 0;
    for (let i = 0; i < history.length; i++) {
      if (history[i].t <= s.time - skill.reaction) {
        seen = history[i];
        drop = i;
      } else break;
    }
    if (drop > 0) history.splice(0, drop);
    if (seen.dash && !prevDash && roll() < skill.dodgeMiss) ignoreUntil = s.time + MISS_WINDOW;
    prevDash = seen.dash;
    const dash = seen.dash && s.time >= ignoreUntil;
    const sl = Math.floor(s.time / AIM_SLICE);
    if (sl !== slice) {
      slice = sl;
      noiseYaw = (roll() * 2 - 1) * skill.aimError;
      noisePitch = (roll() * 2 - 1) * skill.aimError;
    }
    return { ...perfect, dash, jump: seen.jump, yaw: perfect.yaw + noiseYaw, pitch: perfect.pitch + noisePitch };
  };
}
