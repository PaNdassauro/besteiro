/** Cada rodada traz um dragão de outra linhagem: nome pro HUD, cores pro desenho. */
export type DragonKind = { name: string; color: number; fury: number; wing: number };

export const DRAGON_KINDS: readonly DragonKind[] = [
  { name: "DRAGÃO RUBRO", color: 0xe0402c, fury: 0xff8a1e, wing: 0x8a2a58 },
  { name: "DRAGÃO ESMERALDA", color: 0x2fc46a, fury: 0xd8ff3a, wing: 0x1f6a5a },
  { name: "DRAGÃO SAFIRA", color: 0x3a7cf0, fury: 0x6af0ff, wing: 0x3a2a9a },
  { name: "DRAGÃO AMETISTA", color: 0xa44ae0, fury: 0xff5ad0, wing: 0x5a1f7a },
  { name: "DRAGÃO DE OSSO", color: 0xe8e0c8, fury: 0xff4030, wing: 0x6a6a72 },
];

const ROMAN = ["", " II", " III", " IV", " V", " VI", " VII", " VIII", " IX", " X"];

/** Linhagem da rodada (a partir de 1). Depois da última, o ciclo recomeça. */
export function kindFor(level: number): DragonKind {
  const i = Math.max(0, Math.floor(level) - 1);
  return DRAGON_KINDS[i % DRAGON_KINDS.length];
}

/** Nome com a volta do ciclo: o sexto dragão é "DRAGÃO RUBRO II". */
export function dragonName(level: number): string {
  const i = Math.max(0, Math.floor(level) - 1);
  const lap = Math.floor(i / DRAGON_KINDS.length);
  return kindFor(level).name + (ROMAN[lap] ?? ` +${lap}`);
}
