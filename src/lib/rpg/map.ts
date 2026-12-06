import { field, groundAt, sample, slopeField } from "../world/field";
import { HALF, PLACES, ROADS, type PlaceId } from "../world/layout";
import { SNOW_LINE } from "../world/terrain";

/**
 * Mapa do vale em ASCII pra tela de mapa. Camadas, de baixo pra cima: relevo, estradas, lugares,
 * marcadores e o jogador. Sem moldura: quem desenha põe a sua.
 */
export type MapMarker = { x: number; z: number; glyph: string };
export type MapOpts = {
  cols: number;
  rows: number;
  discovered: readonly PlaceId[];
  player: { x: number; z: number; yaw: number };
  markers?: readonly MapMarker[];
};

/** Uma letra por lugar. */
export const PLACE_LETTER: Readonly<Record<PlaceId, string>> = {
  vau: "V",
  encruzilhada: "E",
  pedras: "P",
  forte: "F",
  torre: "T",
  lago: "L",
  mina: "M",
  pico: "C",
  tumulo: "O",
  acampamento: "A",
  estrada: "S",
};

const SPAN = 2 * HALF;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Célula (coluna, linha) de um ponto do mundo, presa dentro do mapa. */
export function cellOf(cols: number, rows: number, x: number, z: number): { c: number; r: number } {
  return {
    c: clamp(Math.floor(((x + HALF) / SPAN) * cols), 0, cols - 1),
    r: clamp(Math.floor(((z + HALF) / SPAN) * rows), 0, rows - 1),
  };
}

/** Sorteio determinístico por célula, em [0, 1). */
function hash(c: number, r: number): number {
  let h = Math.imul(c + 1, 374761393) ^ Math.imul(r + 1, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const SUB = [0.2, 0.5, 0.8] as const; // 3×3 amostras por célula

/** Glifo do relevo numa célula, pela média de amostras. */
function terrainGlyph(cols: number, rows: number, c: number, r: number): string {
  const f = field();
  let water = 0;
  let h = 0;
  let forest = 0;
  let slope = 0;
  for (const v of SUB) {
    for (const u of SUB) {
      const x = -HALF + ((c + u) / cols) * SPAN;
      const z = -HALF + ((r + v) / rows) * SPAN;
      if (sample(f.water, x, z) < 0) water++;
      h += groundAt(x, z);
      forest += sample(f.forest, x, z);
      slope += slopeField(x, z);
    }
  }
  const n = SUB.length * SUB.length;
  h /= n;
  forest /= n;
  slope /= n;
  if (water >= 2) return "~";
  if (h > SNOW_LINE) return "^";
  if (h > 34 && slope > 1.1) return "#"; // penhasco (letra não: "A" é o acampamento)
  if (forest > 0.55) return '"';
  if (h > 44) return "-";
  if (h > 32) return ":";
  if (h > 22) return ".";
  return hash(c, r) < 0.1 ? "," : " ";
}

const layerCache = new Map<string, string[]>();

/** Marca uma célula de estrada pela direção do trecho, vista na tela (célula ≈ 2× mais alta que larga). */
function roadGlyph(dx: number, dz: number, cellW: number, cellH: number): string {
  const vx = dx / cellW;
  const vy = (dz / cellH) * 2;
  const ax = Math.abs(vx);
  const ay = Math.abs(vy);
  if (ay < ax * 0.4) return "=";
  if (ax < ay * 0.4) return "|";
  return vx * vy > 0 ? "\\" : "/";
}

/** Só o relevo e as estradas (sem lugares nem jogador); guardado por tamanho. */
export function terrainLayer(cols: number, rows: number): string[] {
  const key = `${cols}x${rows}`;
  const hit = layerCache.get(key);
  if (hit) return hit;
  const grid: string[][] = [];
  for (let r = 0; r < rows; r++) {
    const line: string[] = [];
    for (let c = 0; c < cols; c++) line.push(terrainGlyph(cols, rows, c, r));
    grid.push(line);
  }
  // estradas: amostra a cada 1/4 de célula, sem buracos
  const cellW = SPAN / cols;
  const cellH = SPAN / rows;
  const step = Math.min(cellW, cellH) / 4;
  for (const road of ROADS) {
    for (let i = 0; i < road.length - 1; i++) {
      const a = road[i];
      const b = road[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const glyph = roadGlyph(dx, dz, cellW, cellH);
      const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / step));
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const { c, r } = cellOf(cols, rows, a.x + dx * t, a.z + dz * t);
        grid[r][c] = glyph;
      }
    }
  }
  const out = grid.map((l) => l.join(""));
  layerCache.set(key, out);
  return out;
}

/** Seta do jogador pelo quadrante do yaw (0 = norte; cresce virando à esquerda, pro oeste). */
function arrow(yaw: number): string {
  const a = Math.atan2(Math.sin(yaw), Math.cos(yaw));
  if (Math.abs(a) < Math.PI / 4) return "^";
  if (Math.abs(a) >= (3 * Math.PI) / 4) return "v";
  return a > 0 ? "<" : ">";
}

export function renderMap(o: MapOpts): string[] {
  const { cols, rows } = o;
  const grid = terrainLayer(cols, rows).map((l) => l.split(""));
  const seen = new Set<PlaceId>(o.discovered);
  for (const p of PLACES) {
    const { c, r } = cellOf(cols, rows, p.x, p.z);
    if (p.discover <= 0 || seen.has(p.id)) grid[r][c] = PLACE_LETTER[p.id];
    else grid[r][c] = "?";
  }
  for (const m of o.markers ?? []) {
    if (Math.abs(m.x) > HALF || Math.abs(m.z) > HALF || m.glyph.length === 0) continue;
    const { c, r } = cellOf(cols, rows, m.x, m.z);
    grid[r][c] = m.glyph[0];
  }
  const pc = cellOf(cols, rows, o.player.x, o.player.z);
  grid[pc.r][pc.c] = arrow(o.player.yaw);
  return grid.map((l) => l.join(""));
}

/** Legenda: uma linha por lugar; o que ainda não foi descoberto aparece como `?  ???`. */
export function mapLegend(discovered: readonly PlaceId[]): string[] {
  const seen = new Set<PlaceId>(discovered);
  return PLACES.map((p) =>
    p.discover <= 0 || seen.has(p.id) ? `${PLACE_LETTER[p.id]}  ${p.name}` : "?  ???",
  );
}
