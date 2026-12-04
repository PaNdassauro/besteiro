/** Barra em ASCII: `[#####.....]`. `frac` fora de 0..1 é cortado. */
export function bar(frac: number, width: number, fill = "#", empty = "."): string {
  const f = Math.min(1, Math.max(0, frac || 0));
  // qualquer resto de vida mostra ao menos um bloco: barra vazia só com zero
  const full = f > 0 ? Math.max(1, Math.round(f * width)) : 0;
  return `[${fill.repeat(full)}${empty.repeat(width - full)}]`;
}

/** O yaw que olha de (x, z) pra (tx, tz) (yaw 0 olha pra -z; cresce virando à esquerda). */
export const yawTo = (x: number, z: number, tx: number, tz: number): number => Math.atan2(-(tx - x), -(tz - z));

/** Diferença de ângulos em (-π, π]. */
export const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export type Marker = { yaw: number; glyph: string };

/**
 * Bússola em ASCII: uma faixa de `width` caracteres que mostra `span` radianos em volta do olhar.
 * Pontos cardeais em letra, tracinhos a cada 15°, e os marcadores por cima.
 */
export function compass(yaw: number, width: number, span: number, markers: readonly Marker[] = []): string {
  const row: string[] = Array.from({ length: width }, () => " ");
  const col = (a: number): number => Math.round((0.5 - wrapAngle(a - yaw) / span) * (width - 1));
  const inView = (a: number): boolean => Math.abs(wrapAngle(a - yaw)) <= span / 2;
  for (let d = 0; d < 360; d += 15) {
    const a = (-d * Math.PI) / 180; // virar à direita diminui o yaw
    if (inView(a)) row[col(a)] = d % 45 === 0 ? "|" : "'";
  }
  const cardinals: [string, number][] = [
    ["N", 0],
    ["NE", -Math.PI / 4],
    ["L", -Math.PI / 2],
    ["SE", (-3 * Math.PI) / 4],
    ["S", Math.PI],
    ["SO", (3 * Math.PI) / 4],
    ["O", Math.PI / 2],
    ["NO", Math.PI / 4],
  ];
  for (const [name, a] of cardinals) {
    if (!inView(a)) continue;
    const c = col(a) - Math.floor((name.length - 1) / 2);
    for (let i = 0; i < name.length; i++) if (c + i >= 0 && c + i < width) row[c + i] = name[i];
  }
  for (const m of markers) if (inView(m.yaw)) row[col(m.yaw)] = m.glyph;
  return row.join("");
}
