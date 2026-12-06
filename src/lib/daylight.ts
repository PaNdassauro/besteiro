import type { V3 } from "./vec";

/** Um dia de jogo em segundos de verdade. */
export const DAY_SECONDS = 16 * 60;

/** Hora do dia (0..24) → direção do sol (unitária). Nasce a leste (+x) às 6h, se põe a oeste às 18h. */
export function sunDir(hours: number): V3 {
  const a = ((hours - 6) / 24) * Math.PI * 2;
  // o sol passa um pouco ao sul (+z), não a pino
  const y = Math.sin(a);
  const x = Math.cos(a);
  const tilt = 0.45;
  const l = Math.hypot(x, y * Math.cos(tilt), y * Math.sin(tilt));
  return { x: x / l, y: (y * Math.cos(tilt)) / l, z: (y * Math.sin(tilt)) / l };
}

/**
 * Altura mínima da LUZ (sombreamento e mapa de sombra). O disco do sol no céu segue o caminho de verdade, mas a
 * luz para de descer aqui (~53°, o sol das 10 h e das 14 h): a sombra de um pinheiro de 12 m fica em ~9 m. Sombra
 * comprida em 1 bit é faixa de tinta: com a luz a 40° (15 h) a mata inteira virava tinta (a copa de uma árvore
 * cobre o chão até a seguinte) e, em campo aberto, a faixa no chão lia como rio ou vala. A hora do dia se lê no
 * disco do sol, no rumo da sombra (que segue girando) e no céu; não no comprimento dela.
 */
export const LIGHT_MIN_Y = 0.8;
/** Direção da luz do sol numa hora: `sunDir`, com a altura presa em `LIGHT_MIN_Y` (o rumo no chão não muda). */
export function lightDir(hours: number): V3 {
  const s = sunDir(hours);
  if (s.y >= LIGHT_MIN_Y) return s;
  const flat = Math.hypot(s.x, s.z);
  if (flat < 1e-6) return { x: 0, y: 1, z: 0 };
  const k = Math.sqrt(1 - LIGHT_MIN_Y * LIGHT_MIN_Y) / flat;
  return { x: s.x * k, y: LIGHT_MIN_Y, z: s.z * k };
}

/**
 * Quanto de sombra projetada o sol faz: 1 com o disco acima do horizonte, 0 com ele posto. No crepúsculo o céu ainda
 * ilumina (`dayK` só zera com o sol ~5° abaixo do horizonte), e a luz presa em `LIGHT_MIN_Y` seguia fazendo sombra
 * de sol a 27° com o sol já posto.
 */
export const SHADOW_SUN = { from: 0, to: 0.06 } as const;
export function shadowK(hours: number): number {
  const t = Math.min(1, Math.max(0, (sunDir(hours).y - SHADOW_SUN.from) / (SHADOW_SUN.to - SHADOW_SUN.from)));
  return t * t * (3 - 2 * t);
}

/** Quanto é dia: 0 de noite, 1 com o sol alto. Transição no nascer e no pôr. */
export function dayK(hours: number): number {
  const y = sunDir(hours).y;
  const t = Math.min(1, Math.max(0, (y + 0.08) / 0.38));
  return t * t * (3 - 2 * t);
}

/** Luz do sol a pino e luz ambiente (noite + o que o dia soma): os números que `render/world/sky.ts` usa. */
export const SUN_LIGHT = 2.4;
export const AMBIENT_LIGHT = { night: 0.45, day: 0.6 } as const;

/** Luz que o chão plano recebe a uma hora (ambiente + sol × altura do sol), nas unidades das luzes da cena. */
export function flatLight(hours: number): number {
  const day = dayK(hours);
  return AMBIENT_LIGHT.night + AMBIENT_LIGHT.day * day + SUN_LIGHT * day * lightDir(hours).y;
}

/**
 * Compensação de exposição do CHÃO com o sol baixo. A curva de tom do dia é dura: quando a luz no chão plano caía
 * abaixo do corte (das ~15h45 em diante, e antes das ~8h15) o vale inteiro virava tinta com o céu ainda claro, e o
 * "dia" durava 7 h e meia das 12. O olho se acostuma: o chão ao sol segue papel até perto do pôr do sol. `ref` é a
 * hora de referência (a luz das 15 h, que ainda é papel com folga); `cap` limita o ganho pra sombra seguir tinta
 * (chão na sombra só tem o ambiente, e ambiente × cap fica abaixo da luz das 16h30, que já era tinta).
 */
export const GROUND_LIFT = { ref: 15, cap: 1.7 } as const;
export function groundLift(hours: number): number {
  const day = dayK(hours);
  if (day <= 0) return 1;
  const k = Math.min(GROUND_LIFT.cap, Math.max(1, flatLight(GROUND_LIFT.ref) / flatLight(hours)));
  // some junto com o dia: de noite a curva é outra e não há o que compensar
  return 1 + (k - 1) * day;
}

/** "07:30" */
export function clockText(hours: number): string {
  const h = Math.floor(((hours % 24) + 24) % 24);
  const m = Math.floor((((hours % 1) + 1) % 1) * 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Horas em que o nome da parte do dia troca. O crepúsculo começa com o disco do sol posto (18 h), não antes: às 17h15 o céu ainda é dia claro. */
export const DAY_PART = { aurora: 5, manha: 7, tarde: 12, fimDeTarde: 16.5, crepusculo: 18, noite: 19.5 } as const;

/** Nome da parte do dia. */
export function dayPart(hours: number): string {
  const h = ((hours % 24) + 24) % 24;
  if (h < DAY_PART.aurora) return "madrugada";
  if (h < DAY_PART.manha) return "aurora";
  if (h < DAY_PART.tarde) return "manhã";
  if (h < DAY_PART.fimDeTarde) return "tarde";
  if (h < DAY_PART.crepusculo) return "fim de tarde";
  if (h < DAY_PART.noite) return "crepúsculo";
  return "noite";
}
