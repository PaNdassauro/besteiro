import { T } from "./tuning";
import type { Stats } from "./upgrades";
import { clamp, v3, type V3 } from "./vec";

/** O que o jogador (ou o bot) quer fazer neste passo. Olhar é absoluto, em radianos. */
export type Input = {
  moveX: number; // -1 esquerda … 1 direita
  moveZ: number; // -1 trás … 1 frente
  jump: boolean;
  dash: boolean; // borda: verdadeiro só no passo em que foi apertado
  heal: boolean; // borda
  fire: boolean;
  aim: boolean;
  yaw: number;
  pitch: number;
};

export const NO_INPUT: Input = {
  moveX: 0,
  moveZ: 0,
  jump: false,
  dash: false,
  heal: false,
  fire: false,
  aim: false,
  yaw: 0,
  pitch: 0,
};

export type Player = {
  pos: V3; // pés
  vel: V3;
  yaw: number;
  pitch: number;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  grounded: boolean;
  dashT: number; // tempo restante do impulso
  dashCd: number;
  dashDir: V3;
  dodging: number; // janela de invulnerabilidade da esquiva
  perfected: boolean; // esta esquiva já rendeu foco
  iframes: number; // invulnerável depois de apanhar
  hurtT: number; // só pro feedback visual
  flasks: number;
  drinkT: number; // bebendo: anda devagar, não atira, não esquiva; cura no fim
  focus: number; // segundos de foco: o próximo virote sai mais forte
};

export type PlayerEvent = "dash" | "jump" | "drink" | "healed";

export function createPlayer(stats: Stats): Player {
  return {
    pos: v3(0, 0, 0),
    vel: v3(),
    yaw: 0,
    pitch: 0,
    hp: stats.maxHp,
    maxHp: stats.maxHp,
    stamina: stats.maxStamina,
    maxStamina: stats.maxStamina,
    grounded: true,
    dashT: 0,
    dashCd: 0,
    dashDir: v3(),
    dodging: 0,
    perfected: false,
    iframes: 0,
    hurtT: 0,
    flasks: stats.maxFlasks,
    drinkT: 0,
    focus: 0,
  };
}

/** Direção do olhar. yaw 0 olha pra -Z (convenção da câmera do three, ordem YXZ). */
export function lookDir(yaw: number, pitch: number): V3 {
  const cp = Math.cos(pitch);
  return { x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp };
}

export function eyePos(p: Player): V3 {
  return { x: p.pos.x, y: p.pos.y + T.eyeH, z: p.pos.z };
}

export function bodyCenter(p: Player): V3 {
  return { x: p.pos.x, y: p.pos.y + T.bodyH, z: p.pos.z };
}

export function stepPlayer(p: Player, input: Input, dt: number): PlayerEvent[] {
  const events: PlayerEvent[] = [];
  p.yaw = input.yaw;
  p.pitch = clamp(input.pitch, -1.5, 1.5);

  p.dashCd = Math.max(0, p.dashCd - dt);
  p.dodging = Math.max(0, p.dodging - dt);
  p.iframes = Math.max(0, p.iframes - dt);
  p.hurtT = Math.max(0, p.hurtT - dt);
  p.focus = Math.max(0, p.focus - dt);

  // frasco: um gole que te deixa exposto; a cura só vem no fim
  if (p.drinkT > 0) {
    p.drinkT -= dt;
    if (p.drinkT <= 0) {
      p.drinkT = 0;
      p.hp = Math.min(p.maxHp, p.hp + T.flaskHeal);
      events.push("healed");
    }
  } else if (input.heal && p.flasks > 0 && p.hp < p.maxHp && p.dashT <= 0) {
    p.flasks -= 1;
    p.drinkT = T.flaskTime;
    events.push("drink");
  }
  const drinking = p.drinkT > 0;

  // direção desejada no plano, relativa ao olhar
  const fx = -Math.sin(p.yaw);
  const fz = -Math.cos(p.yaw);
  const rx = Math.cos(p.yaw);
  const rz = -Math.sin(p.yaw);
  let wx = rx * input.moveX + fx * input.moveZ;
  let wz = rz * input.moveX + fz * input.moveZ;
  const wl = Math.hypot(wx, wz);
  if (wl > 1) {
    wx /= wl;
    wz /= wl;
  }

  if (input.dash && !drinking && p.dashT <= 0 && p.dashCd <= 0 && p.stamina >= T.dashCost) {
    // sem direção, a esquiva é pra trás
    p.dashDir = wl > 0.01 ? v3(wx / wl, 0, wz / wl) : v3(-fx, 0, -fz);
    p.dashT = T.dashTime;
    p.dashCd = T.dashCooldown;
    p.dodging = T.dashIframes;
    p.perfected = false;
    p.stamina -= T.dashCost;
    events.push("dash");
  }

  if (p.dashT > 0) {
    p.dashT -= dt;
    p.vel.x = p.dashDir.x * T.dashSpeed;
    p.vel.z = p.dashDir.z * T.dashSpeed;
  } else {
    p.stamina = Math.min(p.maxStamina, p.stamina + T.staminaRegen * dt);
    const speed = input.aim || drinking ? T.aimSpeed : T.runSpeed;
    const dvx = wx * speed - p.vel.x;
    const dvz = wz * speed - p.vel.z;
    const dv = Math.hypot(dvx, dvz);
    const maxDv = (p.grounded ? T.groundAccel : T.airAccel) * dt;
    const k = dv > maxDv ? maxDv / dv : 1;
    p.vel.x += dvx * k;
    p.vel.z += dvz * k;
  }

  if (input.jump && p.grounded) {
    p.vel.y = T.jumpV;
    p.grounded = false;
    events.push("jump");
  }

  p.vel.y -= T.gravity * dt;
  p.pos.x += p.vel.x * dt;
  p.pos.y += p.vel.y * dt;
  p.pos.z += p.vel.z * dt;

  if (p.pos.y <= 0) {
    p.pos.y = 0;
    p.vel.y = 0;
    p.grounded = true;
  }

  const r = Math.hypot(p.pos.x, p.pos.z);
  if (r > T.arenaR) {
    p.pos.x *= T.arenaR / r;
    p.pos.z *= T.arenaR / r;
  }
  return events;
}
