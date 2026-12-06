/**
 * Quando o mapa de sombra do sol precisa ser redesenhado. Ele não precisa de todo quadro: só muda se o
 * foco (a célula dele na grade de texels) mudou, se o sol girou um tiquinho, se mudou o que está em
 * cena (zona, saco, bicho que entrou ou saiu) ou, num ritmo baixo, enquanto há bicho se mexendo por perto.
 */

/** Intervalo (s) entre redesenhos enquanto há quem projeta sombra se mexendo. */
export const SHADOW_MOVING_PERIOD = 0.25;
/** Giro do sol (graus) a partir do qual o mapa é refeito. */
export const SHADOW_SUN_DEG = 0.1;
/**
 * A luz do sol anda em degraus de hora (1/15 h ≈ 1° de giro): com o dia correndo a 0,375°/s, seguir o sol
 * do céu quadro a quadro passava do limiar a cada 0,27 s e refazia o mapa ~3,7 vezes por segundo, parado.
 * Em degraus, parado, o mapa se refaz a cada ~2,7 s.
 */
export const SHADOW_HOUR_STEP = 1 / 15;
/** Hora que a LUZ usa (a do céu segue contínua). */
export function lightHours(hours: number): number {
  return Math.round(hours / SHADOW_HOUR_STEP) * SHADOW_HOUR_STEP;
}
/** Chaves de foco que diferem menos que isto são a mesma. */
const FOCUS_EPS = 1e-3;
const SUN_COS = Math.cos((SHADOW_SUN_DEG * Math.PI) / 180);

/** O que o quadro sabe sobre a sombra. Reaproveitável: quem usa só reescreve os campos. */
export type ShadowInput = {
  /** O mapa está ligado (de noite o sol não projeta e o three nem o desenha). */
  on: boolean;
  /** Célula do foco da câmera de luz na grade de texels (o par que `Sky` expõe): igual = mesma imagem. */
  ka: number;
  kb: number;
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
  return { on: false, ka: 0, kb: 0, sx: 0, sy: 1, sz: 0, epoch: 0, moving: false };
}

/** Guarda o que foi desenhado da última vez e responde, quadro a quadro, se é hora de desenhar de novo. */
export class ShadowGate {
  private has = false;
  private ka = 0;
  private kb = 0;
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
      Math.abs(i.ka - this.ka) > FOCUS_EPS ||
      Math.abs(i.kb - this.kb) > FOCUS_EPS ||
      sx * this.sx + sy * this.sy + sz * this.sz < SUN_COS ||
      (i.moving && now - this.at >= SHADOW_MOVING_PERIOD) ||
      (this.wasMoving && !i.moving); // parou: um último desenho com a pose final
    if (go) {
      this.has = true;
      this.ka = i.ka;
      this.kb = i.kb;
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
