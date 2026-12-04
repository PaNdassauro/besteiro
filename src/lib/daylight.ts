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

/** Quanto é dia: 0 de noite, 1 com o sol alto. Transição no nascer e no pôr. */
export function dayK(hours: number): number {
  const y = sunDir(hours).y;
  const t = Math.min(1, Math.max(0, (y + 0.08) / 0.38));
  return t * t * (3 - 2 * t);
}

/** "07:30" */
export function clockText(hours: number): string {
  const h = Math.floor(((hours % 24) + 24) % 24);
  const m = Math.floor((((hours % 1) + 1) % 1) * 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Nome da parte do dia. */
export function dayPart(hours: number): string {
  const h = ((hours % 24) + 24) % 24;
  if (h < 5) return "madrugada";
  if (h < 7) return "aurora";
  if (h < 12) return "manhã";
  if (h < 17) return "tarde";
  if (h < 19.5) return "crepúsculo";
  return "noite";
}
