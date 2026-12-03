/** Barra em ASCII: `[#####.....]`. `frac` fora de 0..1 é cortado. */
export function bar(frac: number, width: number): string {
  const f = Math.min(1, Math.max(0, frac || 0));
  // qualquer resto de vida mostra ao menos um bloco: barra vazia só com zero
  const full = f > 0 ? Math.max(1, Math.round(f * width)) : 0;
  return `[${"#".repeat(full)}${".".repeat(width - full)}]`;
}
