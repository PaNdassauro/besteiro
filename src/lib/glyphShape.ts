/**
 * Forma dos glifos: cada célula é amostrada em SUB_X × SUB_Y pontos, e cada glifo vira um vetor
 * com a tinta de cada pedaço. O filtro escolhe o glifo cujo vetor mais se parece com a luz da
 * célula: uma borda inclinada vira `/`, uma faixa de baixo vira `_`, um ponto aceso vira `.`.
 */
export const SUB_X = 4;
export const SUB_Y = 6;
export const SUB_N = SUB_X * SUB_Y;

/**
 * Tinta média de cada pedaço do glifo a partir dos pixels (0..255, um canal) da célula w × h.
 * Ordem: linha a linha, de cima pra baixo; dentro da linha, da esquerda pra direita.
 */
export function cellCoverage(px: ArrayLike<number>, w: number, h: number, stride = 1): Float32Array {
  const out = new Float32Array(SUB_N);
  const cnt = new Float32Array(SUB_N);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(SUB_Y - 1, Math.floor((y / h) * SUB_Y));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(SUB_X - 1, Math.floor((x / w) * SUB_X));
      const k = sy * SUB_X + sx;
      out[k] += px[(y * w + x) * stride] / 255;
      cnt[k] += 1;
    }
  }
  for (let k = 0; k < SUB_N; k++) out[k] = cnt[k] ? out[k] / cnt[k] : 0;
  return out;
}

/**
 * Normaliza as coberturas de todos os glifos juntos: o pedaço mais cheio de todos vira 1.
 * Assim o glifo mais denso casa com luz cheia e o espaço com escuro.
 */
export function normalizeMasks(masks: Float32Array[]): Float32Array[] {
  let max = 0;
  for (const m of masks) for (const v of m) max = Math.max(max, v);
  const k = max > 0 ? 1 / max : 1;
  return masks.map((m) => m.map((v) => Math.min(1, v * k)));
}

/** Glifo de máscara mais parecida com o retalho `patch` (erro quadrático). Referência do shader. */
export function bestGlyph(patch: ArrayLike<number>, masks: readonly Float32Array[], allowed?: readonly number[]): number {
  let best = 0;
  let bestCost = Infinity;
  const ids = allowed ?? masks.map((_, i) => i);
  for (const i of ids) {
    const m = masks[i];
    let c = 0;
    for (let k = 0; k < SUB_N; k++) {
      const d = patch[k] - m[k];
      c += d * d;
    }
    if (c < bestCost) {
      bestCost = c;
      best = i;
    }
  }
  return best;
}

/** Matriz de Bayer 4×4 em [0, 1): o limiar do pontilhado ordenado. */
export const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
