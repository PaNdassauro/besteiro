import type { State } from "./game";
import { bodyCenter, eyePos, type Input } from "./player";
import { T } from "./tuning";
import { add, dist, scale, sub } from "./vec";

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
