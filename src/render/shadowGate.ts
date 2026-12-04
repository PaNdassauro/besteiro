/**
 * Quando o mapa de sombra do sol precisa ser redesenhado. Ele não precisa de todo quadro: só muda se o
 * foco (já arredondado pra grade de texels) andou, se o sol girou um tiquinho, se mudou o que está em
 * cena (zona, saco, bicho que entrou ou saiu) ou, num ritmo baixo, enquanto há bicho se mexendo por perto.
 */

/** Intervalo (s) entre redesenhos enquanto há quem projeta sombra se mexendo. */
export const SHADOW_MOVING_PERIOD = 0.25;
/** Giro do sol (graus) a partir do qual o mapa é refeito. */
export const SHADOW_SUN_DEG = 0.1;
/** Foco que andou menos que isto (m) é o mesmo foco. */
const FOCUS_EPS = 1e-3;
const SUN_COS = Math.cos((SHADOW_SUN_DEG * Math.PI) / 180);

/** O que o quadro sabe sobre a sombra. Reaproveitável: quem usa só reescreve os campos. */
export type ShadowInput = {
  /** O mapa está ligado (de noite o sol não projeta e o three nem o desenha). */
  on: boolean;
  /** Foco da câmera de luz, já no passo da grade. */
  fx: number;
  fy: number;
  fz: number;
  /** Direção do alvo ao sol (qualquer comprimento). */
  sx: number;
  sy: number;
  sz: number;
  /** Muda sempre que muda o que está em cena (zona, bicho que entra ou sai, saco). */
  epoch: number;
  /** Há quem projeta sombra se mexendo perto o bastante pra aparecer no mapa. */
  moving: boolean;
};

export function newShadowInput(): ShadowInput {
  return { on: false, fx: 0, fy: 0, fz: 0, sx: 0, sy: 1, sz: 0, epoch: 0, moving: false };
}

/** Guarda o que foi desenhado da última vez e responde, quadro a quadro, se é hora de desenhar de novo. */
export class ShadowGate {
  private has = false;
  private fx = 0;
  private fy = 0;
  private fz = 0;
  private sx = 0;
  private sy = 1;
  private sz = 0;
  private epoch = 0;
  private wasMoving = false;
  private at = 0;

  /** `true` = redesenhe agora (e já anota o que vai ser desenhado). `now` em segundos. */
  due(i: ShadowInput, now: number): boolean {
    if (!i.on) {
      this.has = false; // ao ligar de novo o mapa está velho: desenha
      return false;
    }
    const len = Math.hypot(i.sx, i.sy, i.sz) || 1;
    const sx = i.sx / len;
    const sy = i.sy / len;
    const sz = i.sz / len;
    const go =
      !this.has ||
      i.epoch !== this.epoch ||
      Math.abs(i.fx - this.fx) > FOCUS_EPS ||
      Math.abs(i.fy - this.fy) > FOCUS_EPS ||
      Math.abs(i.fz - this.fz) > FOCUS_EPS ||
      sx * this.sx + sy * this.sy + sz * this.sz < SUN_COS ||
      (i.moving && now - this.at >= SHADOW_MOVING_PERIOD) ||
      (this.wasMoving && !i.moving); // parou: um último desenho com a pose final
    if (go) {
      this.has = true;
      this.fx = i.fx;
      this.fy = i.fy;
      this.fz = i.fz;
      this.sx = sx;
      this.sy = sy;
      this.sz = sz;
      this.epoch = i.epoch;
      this.at = now;
    }
    this.wasMoving = i.moving;
    return go;
  }
}
