/** Todos os ASCII imprimíveis, do espaço ao til: 95 glifos. O índice no atlas é `código - 32`. */
export const CHARSET = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join("");

export const LUT_SIZE = 256;

/**
 * Tabela brilho → glifo. `inks[i]` é quanta tinta o glifo i deposita (qualquer escala).
 * Para cada nível de brilho, escolhe o glifo de tinta mais próxima — assim a rampa segue
 * a fonte de verdade, não uma ordem decorada. Nível 0 é sempre o glifo mais vazio.
 */
export function buildLut(inks: readonly number[]): Uint8Array {
  const lut = new Uint8Array(LUT_SIZE);
  if (inks.length === 0) return lut;
  const order = inks.map((ink, i) => ({ ink, i })).sort((a, b) => a.ink - b.ink || a.i - b.i);
  const lo = order[0].ink;
  const span = order[order.length - 1].ink - lo || 1;
  let k = 0;
  for (let level = 0; level < LUT_SIZE; level++) {
    const want = lo + (level / (LUT_SIZE - 1)) * span;
    while (k + 1 < order.length && Math.abs(order[k + 1].ink - want) <= Math.abs(order[k].ink - want)) k++;
    lut[level] = order[k].i;
  }
  return lut;
}

/**
 * Glifo de contorno para um gradiente de brilho (gx pra direita, gy pra cima):
 * a linha desenhada é perpendicular ao gradiente.
 */
export function edgeGlyph(gx: number, gy: number): "|" | "/" | "-" | "\\" {
  const t = (Math.atan2(gy, gx) + Math.PI) % Math.PI; // direção do gradiente, módulo 180°
  const s = Math.round(t / (Math.PI / 4)) % 4;
  return (["|", "\\", "-", "/"] as const)[s];
}
