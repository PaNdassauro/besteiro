import type { State } from "./game";
import { shortestTell, swoopTellSeconds } from "./dragon";
import { bodyCenter, eyePos, type Input } from "./player";
import { T } from "./tuning";
import { add, dist, rand, scale, sub } from "./vec";

/**
 * Um besteiro automático: mira com antecipação, anda de lado, esquiva, pula, sai do
 * fogo e bebe o frasco na hora calma. Serve de prova de que a luta é vencível (teste)
 * e de modo demonstração (`?demo`).
 */
export function botInput(s: State): Input {
  return decide(s, 1, Math.floor(s.time / 1.5) % 2 === 0 ? 1 : -1);
}

/**
 * A decisão do perfeito. `leadMul` escala o adiantamento da mira (1 = exato) e `side` é o lado do passo; o
 * perfeito usa 1 e o metrônomo de 1,5 s, o mediano erra os dois (`makeBot`).
 */
function decide(s: State, leadMul: number, side: 1 | -1, byCount = false): Input {
  const d = s.dragon;
  const p = s.player;
  const eye = eyePos(p);

  // mira no pescoço, onde o corpo vai estar quando o virote chegar
  const target = d.spine[2];
  const eta = dist(eye, target) / T.boltSpeed;
  const lead = add(target, scale(d.vel, eta * leadMul));
  lead.y += 0.5 * T.boltGravity * eta * eta;
  const to = sub(lead, eye);
  const yaw = Math.atan2(-to.x, -to.z);
  const pitch = Math.atan2(to.y, Math.hypot(to.x, to.z));

  // perto da borda, volta pro centro
  const nearEdge = Math.hypot(p.pos.x, p.pos.z) > T.arenaR * 0.7;

  const pc = bodyCenter(p);
  const fireClose = s.fireballs.some((f) => dist(f.pos, pc) < 5);
  // reage à partida do rasante (`snap`, o modo `swoop`) e à cabeça perto; `byCount` (ablação) não olha a partida: `makeBot` esquiva por contagem
  const swoopClose = (d.mode === "slamDive" || (!byCount && d.mode === "swoop")) && dist(d.spine[0], pc) < 16;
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
 *  - `aimError`: erro de mira (rad, sorteado em cada fatia de 0,4 s), pra cada lado;
 *  - `leadError`: erro do adiantamento da mira (fração do adiantamento exato, sorteada a cada fatia, pra cada lado);
 *  - `sideJitter`: variação (fração de 1,5 s) de quanto o bot demora a trocar o lado do passo.
 * O pulo erra na mesma taxa da esquiva (`dodgeMiss`).
 */
export type BotSkill = { reaction: number; dodgeMiss: number; aimError: number; leadError: number; sideJitter: number };

export const PERFECT_BOT: BotSkill = { reaction: 0, dodgeMiss: 0, aimError: 0, leadError: 0, sideJitter: 0 };
/**
 * O jogador mediano: reage em 0,25 s; erra 1 esquiva em 5 e 1 pulo em 5 (a mesma taxa); mira com ~3° de erro (a 20 m,
 * ~1 m de desvio) e adianta o tiro com 30% de erro pra mais ou pra menos; troca o lado do passo entre 0,75 e 2,25 s
 * (±50% dos 1,5 s do metrônomo do perfeito).
 */
export const MEDIAN_BOT: BotSkill = { reaction: 0.25, dodgeMiss: 0.2, aimError: 0.05, leadError: 0.3, sideJitter: 0.5 };

/**
 * O jogador lento: mesmos erros do mediano, mas reage em 0,4 s (reflexo de quem joga cansado, no celular ou com
 * ping). É o piso de quem ainda deve conseguir passar o primeiro dragão.
 */
export const SLOW_BOT: BotSkill = { ...MEDIAN_BOT, reaction: 0.4 };

/**
 * Como o erro de esquiva sente o aviso do dragão: `margin` é a folga (s) que o jogador precisa além da reação; `slope`,
 * quanto o erro cresce por segundo de aviso que falta; `cap`, o teto (mesmo sem aviso nenhum o bot acerta o resto).
 */
export const TELL_SENSE = { margin: 0.2, slope: 4, cap: 0.6 } as const;

/**
 * Chance de ignorar uma esquiva dado o aviso que o dragão dá (s): `dodgeMiss` de base, mais o que falta de janela quando o
 * aviso é mais curto que a reação do bot (+ `TELL_SENSE.margin`). Quem reage rápido não sente o aviso encurtar; o lento sente.
 */
export function dodgeMissFor(skill: BotSkill, tellSeconds: number): number {
  return Math.min(TELL_SENSE.cap, skill.dodgeMiss + Math.max(0, skill.reaction + TELL_SENSE.margin - tellSeconds) * TELL_SENSE.slope);
}

/** Quanto dura a esquiva ignorada (s): depois disso o bot tenta de novo se o perigo continua. */
const MISS_WINDOW = 0.5;
const AIM_SLICE = 0.4;
/** Largura do toque de esquiva da ablação por contagem (s). */
const DT_COUNT = 0.05;

/**
 * `countAfter`: ablação de teste. O bot esquiva do rasante POR CONTAGEM: um toque de esquiva `countAfter` s depois do fim
 * do aviso (o instante em que a partida sairia sem espera), ignorando a partida de verdade (`snap`). Sem a opção, o bot
 * esquiva pela partida e pela cabeça perto, como sempre.
 */
export type BotOptions = { countAfter?: number };

/** Um bot com defeito: mesma decisão do perfeito, mas atrasada, às vezes sem esquiva e com a mira trêmula. Sorteio por semente. */
export function makeBot(skill: BotSkill, seed: number, opts: BotOptions = {}): (s: State) => Input {
  const byCount = opts.countAfter !== undefined;
  if (!byCount && Object.values(skill).every((v) => v === 0)) return botInput;
  let tellEnd = -1; // s.time em que o aviso do rasante acabou (só na ablação por contagem)
  let rng = seed * 2654435761 + 97;
  const roll = (): number => {
    const [v, next] = rand(rng);
    rng = next;
    return v;
  };
  const history: { t: number; dash: boolean; jump: boolean }[] = [];
  let prevDash = false;
  let prevJump = false;
  let ignoreUntil = -1;
  let ignoreJumpUntil = -1;
  let side: 1 | -1 = 1;
  let nextSwitch = 1.5;
  let noiseLead = 0;
  let slice = -1;
  let noiseYaw = 0;
  let noisePitch = 0;
  return (s) => {
    if (s.time >= nextSwitch) {
      side = side === 1 ? -1 : 1;
      nextSwitch = s.time + 1.5 * (1 + (roll() * 2 - 1) * skill.sideJitter);
    }
    const perfect = decide(s, 1 + noiseLead, side, byCount);
    if (byCount) {
      // esquiva por contagem: UM toque, `countAfter` s depois do fim do aviso (a partida sem espera), sem olhar a partida de verdade
      const d = s.dragon;
      if (d.mode === "swoopTell" && tellEnd < 0) tellEnd = s.time - d.t + swoopTellSeconds(d);
      if (d.mode !== "swoopTell" && d.mode !== "swoop") tellEnd = -1;
      const at = tellEnd + (opts.countAfter ?? 0);
      if (tellEnd >= 0 && s.time >= at && s.time < at + DT_COUNT) perfect.dash = true;
    }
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
    if (seen.dash && !prevDash && roll() < dodgeMissFor(skill, shortestTell(s.dragon))) ignoreUntil = s.time + MISS_WINDOW;
    prevDash = seen.dash;
    const dash = seen.dash && s.time >= ignoreUntil;
    if (seen.jump && !prevJump && roll() < skill.dodgeMiss) ignoreJumpUntil = s.time + MISS_WINDOW;
    prevJump = seen.jump;
    const jump = seen.jump && s.time >= ignoreJumpUntil;
    const sl = Math.floor(s.time / AIM_SLICE);
    if (sl !== slice) {
      slice = sl;
      noiseYaw = (roll() * 2 - 1) * skill.aimError;
      noisePitch = (roll() * 2 - 1) * skill.aimError;
      noiseLead = (roll() * 2 - 1) * skill.leadError;
    }
    return { ...perfect, dash, jump, yaw: perfect.yaw + noiseYaw, pitch: perfect.pitch + noisePitch };
  };
}
