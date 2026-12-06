// Sondas do filtro: rodam o GLSL de verdade (no navegador) e comparam com o espelho em TS que os testes exercitam.
// Quem chama é `tools/sonda.mjs`, pela página `tools/sonda.html`. Sem isto, o espelho e o shader podem divergir
// e nenhum teste nota (o vitest roda em node, sem WebGL).
import * as THREE from "three";
import { mergeCells, type MergeCell } from "../lib/farMerge";
import { BAYER4, SUB_X, SUB_Y } from "../lib/glyphShape";
import { COUNTER, ACCENT_TINT, accentCell, gridFor, accentPeak, ACCENT_SOLID, accentCompact, BAR_GLYPH, FIGURE_GEO_MATERIAL, GROUND_GEO_MATERIAL, markGroundColor, ObraPass, PALETTES, PAPER_SNAP, PREP_A, type Frame } from "./obra";

export type ProbeMiss = { rows: string[]; x: number; y: number; glsl: boolean; ts: boolean };
/** `blocks`: em quantas células o shader respondeu "bloco" (se der 0 ou todas, a sonda não provou nada). */
export type ProbeResult = { name: string; checked: number; blocks: number; misses: ProbeMiss[] };

/** Sorteio com semente (mulberry32): as grades aleatórias são as mesmas a cada rodada. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** As grades dos testes de `accentCompact`, mais casos de borda da tela. */
const FIXED: string[][] = [
  ["#"],
  ["##"],
  ["###"],
  ["####"],
  ["##", "##"],
  ["###", "###"],
  ["###", "###", "###"],
  ["#", "#", "#"],
  ["#..", ".#.", "..#"],
  ["..#", ".#.", "#.."],
  ["##...##", ".......", "##...##"],
  ["#.#.#.#"],
  ["########", "........", "#......#"],
];

/** Componente de cor linear (como o shader escreve no alvo) em 0..255. */
const linear = (hex: number): [number, number, number] => {
  const c = new THREE.Color().setHex(hex);
  return [c.r * 255, c.g * 255, c.b * 255];
};
const dist2 = (px: Uint8Array, o: number, c: readonly [number, number, number]): number => (px[o] - c[0]) ** 2 + (px[o + 1] - c[1]) ** 2 + (px[o + 2] - c[2]) ** 2;

/**
 * Bloco cheio de acento: o FINAL decide igual ao `accentCompact`? Cada célula de acento vai com o glifo vazio sobre
 * tinta, então o pixel sai acento (bloco) ou tinta (só a marca, que aqui não existe): não há terceiro caso.
 */
export function probeAccent(renderer: THREE.WebGLRenderer, obra: ObraPass, random = 200): ProbeResult {
  const p = PALETTES[obra.palette];
  const accent = linear(p.accent);
  const ink = linear(p.ink);
  const rand = seeded(12);
  const grids = [...FIXED];
  for (let i = 0; i < random; i++) {
    const cols = 4 + Math.floor(rand() * 10);
    const rows = 3 + Math.floor(rand() * 6);
    const fill = 0.15 + rand() * 0.5;
    grids.push(Array.from({ length: rows }, () => Array.from({ length: cols }, () => (rand() < fill ? "#" : ".")).join("")));
  }
  const misses: ProbeMiss[] = [];
  let checked = 0;
  let blocks = 0;
  const on = Math.ceil(ACCENT_SOLID * 255) + 1;
  for (const rows of grids) {
    const cols = rows[0].length;
    const cells = new Uint8Array(cols * rows.length * 4);
    const lit = (x: number, y: number): boolean => rows[y]?.[x] === "#";
    for (let y = 0; y < rows.length; y++) for (let x = 0; x < cols; x++) if (lit(x, y)) cells[(y * cols + x) * 4 + 1] = on;
    const px = obra.probeFinal(renderer, cells, cols, rows.length);
    for (let y = 0; y < rows.length; y++) {
      for (let x = 0; x < cols; x++) {
        if (!lit(x, y)) continue;
        const o = (y * cols + x) * 4;
        const glsl = dist2(px, o, accent) < dist2(px, o, ink);
        const ts = accentCompact(lit, x, y);
        checked++;
        if (glsl) blocks++;
        if (glsl !== ts) misses.push({ rows, x, y, glsl, ts });
      }
    }
  }
  return { name: "bloco de acento (FINAL x accentCompact)", checked, blocks, misses };
}

/**
 * O corte do bloco de acento nos dois bytes vizinhos de `ACCENT_SOLID`: um bloco 2 × 2 numa grade 5 × 5 com o acento um
 * degrau de 8 bits ABAIXO do corte não vira bloco em célula nenhuma; no primeiro byte que alcança o corte, vira (a
 * sonda grande só usava um valor folgado acima do corte, e um `>` trocado por `>=` passava).
 */
export function probeAccentCut(renderer: THREE.WebGLRenderer, obra: ObraPass): FarAreaCheck[] {
  const p = PALETTES[obra.palette];
  const accent = linear(p.accent);
  const ink = linear(p.ink);
  const n = 5;
  const at = Math.ceil(ACCENT_SOLID * 255);
  // um bloco 2 × 2 no meio: é a forma que o espelho aceita como brasa (grade toda acesa não é bloco pra ele)
  const lit = (x: number, y: number): boolean => x >= 1 && x <= 2 && y >= 1 && y <= 2;
  const blocksWith = (byte: number): number => {
    const cells = new Uint8Array(n * n * 4);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (lit(x, y)) cells[(y * n + x) * 4 + 1] = byte;
    const px = obra.probeFinal(renderer, cells, n, n);
    let blocks = 0;
    for (let i = 0; i < n * n; i++) if (dist2(px, i * 4, accent) < dist2(px, i * 4, ink)) blocks++;
    return blocks;
  };
  const below = blocksWith(at - 1);
  const on = blocksWith(at);
  let want = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (lit(x, y) && accentCompact(lit, x, y)) want++;
  return [
    { name: `corte do bloco de acento: byte ${at - 1} (abaixo de ACCENT_SOLID) não vira bloco`, ok: below === 0, detail: `${below} de ${n * n} células em bloco` },
    { name: `corte do bloco de acento: byte ${at} (o primeiro no corte) vira bloco como no espelho`, ok: on === want && want > 0, detail: `${on} células em bloco, o espelho quer ${want}` },
  ];
}

/** Preparo sintético: `tone(sx, sy)` 0 tinta .. 1 papel e `line(sx, sy)` por amostra, tudo numa zona só. */
function prepOf(cols: number, rows: number, zone: number, tone: (sx: number, sy: number) => number, line: (sx: number, sy: number) => boolean): Uint8Array {
  const w = cols * SUB_X;
  const h = rows * SUB_Y;
  const prep = new Uint8Array(w * h * 4);
  for (let sy = 0; sy < h; sy++) {
    for (let sx = 0; sx < w; sx++) {
      const o = (sy * w + sx) * 4;
      prep[o] = Math.round(tone(sx, sy) * 255);
      prep[o + 2] = line(sx, sy) ? 255 : 0;
      prep[o + 3] = Math.round(zone * 255);
    }
  }
  return prep;
}

/**
 * Brilho pequeno sem célula dona (ver `ACCENT_PEAK`), no FINAL contra os espelhos: em grades sorteadas de células
 * vazias, de franja e cheias, sai bloco exatamente onde `accentPeak` ou (`célula cheia` e `accentCompact`)
 * dizem. E os casos por extenso: uma franja sozinha vira bloco; duas iguais lado a lado, só uma; franja encostada
 * em célula cheia, não; franja fraca demais, não.
 */
export function probeAccentPeak(renderer: THREE.WebGLRenderer, obra: ObraPass): FarAreaCheck[] {
  const p = PALETTES[obra.palette];
  const accent = linear(p.accent);
  const ink = linear(p.ink);
  const solid = Math.ceil(ACCENT_SOLID * 255) + 40;
  const blocksOf = (bytes: number[], cols: number, rows: number): { glsl: boolean[]; ts: boolean[] } => {
    const cells = new Uint8Array(cols * rows * 4);
    bytes.forEach((b, i) => (cells[i * 4 + 1] = b));
    const px = obra.probeFinal(renderer, cells, cols, rows);
    const g = (x: number, y: number): number => (x < 0 || y < 0 || x >= cols || y >= rows ? 0 : bytes[y * cols + x] / 255);
    const lit = (x: number, y: number): boolean => g(x, y) >= ACCENT_SOLID;
    const glsl: boolean[] = [];
    const ts: boolean[] = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      glsl.push(dist2(px, (y * cols + x) * 4, accent) < dist2(px, (y * cols + x) * 4, ink));
      ts.push((lit(x, y) && accentCompact(lit, x, y)) || accentPeak(g, x, y));
    }
    return { glsl, ts };
  };
  const rand = seeded(31);
  let checked = 0;
  let peaks = 0;
  const misses: string[] = [];
  for (let i = 0; i < 120; i++) {
    const cols = 4 + Math.floor(rand() * 8);
    const rows = 3 + Math.floor(rand() * 5);
    const bytes = Array.from({ length: cols * rows }, () => {
      const r = rand();
      // franja com poucos valores distintos: empates de propósito
      return r < 0.5 ? 0 : r < 0.85 ? 8 + 8 * Math.floor(rand() * 5) : solid;
    });
    const { glsl, ts } = blocksOf(bytes, cols, rows);
    glsl.forEach((b, k) => {
      checked++;
      if (bytes[k] < Math.round(ACCENT_TINT * 255) && b) peaks++;
      if (b !== ts[k]) misses.push(`grade ${cols} x ${rows} (${k % cols}, ${Math.floor(k / cols)}) byte ${bytes[k]}: shader ${b}, espelho ${ts[k]}`);
    });
  }
  const count = (bytes: number[], cols: number, rows: number): number => blocksOf(bytes, cols, rows).glsl.filter(Boolean).length;
  const f = 40; // franja com ~39% de brilho
  const alone = count([0, 0, 0, 0, f, 0, 0, 0, 0], 3, 3);
  const pair = count([0, 0, 0, 0, 0, f, f, 0, 0, 0, 0, 0], 4, 3);
  const quad = count([0, 0, 0, 0, 0, f, f, 0, 0, f, f, 0, 0, 0, 0, 0], 4, 4);
  const bySolid = blocksOf([0, 0, 0, 0, 0, f, solid, 0, 0, 0, 0, 0], 4, 3).glsl[5];
  const weak = count([0, 0, 0, 0, 10, 0, 0, 0, 0], 3, 3);
  return [
    { name: "pico de franja (FINAL x accentPeak + accentCompact)", ok: misses.length === 0 && peaks > 0, detail: `${checked} células, ${peaks} picos de franja, ${misses.length} divergências${misses.length ? `: ${misses.slice(0, 3).join("; ")}` : ""}` },
    { name: "brilho pequeno é uma célula só: sozinho, dividido em duas e em quatro", ok: alone === 1 && pair === 1 && quad === 1, detail: `${alone}, ${pair} e ${quad} blocos` },
    { name: "franja encostada em célula cheia não vira bloco; franja fraca demais também não", ok: !bySolid && weak === 0, detail: `encostada: ${bySolid ? "bloco" : "sem bloco"}; fraca: ${weak} blocos` },
  ];
}

/**
 * Acento por célula no MATCH (ver `ACCENT_CELL`), contra o espelho `accentCell`: a franja de um brilho (menos de
 * metade da célula) não tinge; metade ou mais vira candidata a bloco. Não há terceiro valor (o aro em acento do
 * golpe armado saiu na rodada 16).
 */
export function probeAccentCell(renderer: THREE.WebGLRenderer, obra: ObraPass): FarAreaCheck[] {
  const n = SUB_X * SUB_Y;
  // amostras de brilho por célula
  const cases: number[] = [0, 1, n / 4, n / 2 - 1, n / 2, n - 1, n];
  const cols = cases.length;
  const prep = prepOf(cols, 1, PREP_A.near, () => 0, () => false);
  cases.forEach((glow, c) => {
    for (let i = 0; i < n; i++) {
      const sx = c * SUB_X + (i % SUB_X);
      const sy = Math.floor(i / SUB_X);
      prep[(sy * cols * SUB_X + sx) * 4 + 1] = i < glow ? 255 : 0;
    }
  });
  const px = obra.probeMatch(renderer, prep, cols, 1, { area: 0, farEdge: 0 });
  const misses: string[] = [];
  const got: number[] = [];
  cases.forEach((glow, c) => {
    const g = px[c * 4 + 1];
    got.push(g);
    const want = Math.round(accentCell(glow, glow / n, n) * 255);
    if (Math.abs(g - want) > 1) misses.push(`brilho ${glow}: shader ${g}, espelho ${want}`);
  });
  const solid = Math.ceil(ACCENT_SOLID * 255);
  const tint = Math.ceil(ACCENT_TINT * 255);
  // a tabela esperada, por extenso (o espelho podia errar junto com o shader): vazio, quatro franjas, dois blocos
  const shape = got[0] === 0 && got.slice(1, 4).every((g) => g > 0 && g < tint) && got.slice(4).every((g) => g >= solid);
  return [{ name: "acento por célula (MATCH x accentCell): franja não tinge, metade ou mais é bloco, nada no meio", ok: misses.length === 0 && shape, detail: `bytes ${got.join(", ")}${misses.length ? `; ${misses.join("; ")}` : ""}` }];
}

/** `drawn`: posições ao longo do traço com glifo; `doubled`: posições em que duas células vizinhas desenharam. */
export type StrokeRow = { pull: boolean; zone: "perto" | "longe"; dir: "vertical" | "horizontal"; width: number; phase: number; drawn: number; doubled: number; of: number };

/**
 * Um traço reto de `width` amostras numa fase qualquer da grade: em quantas das células que ele atravessa o MATCH
 * devolve um glifo que não é o vazio? É a medida por trás de "traço de 1 amostra some em metade das células".
 * Conta por posição ao longo do traço: basta uma das células tocadas naquela posição sair com glifo.
 */
export function measureStrokes(renderer: THREE.WebGLRenderer, obra: ObraPass): StrokeRow[] {
  const out: StrokeRow[] = [];
  const cols = 6;
  const rows = 6;
  for (const pull of [true, false]) for (const zone of ["perto", "longe"] as const) {
    for (const dir of ["vertical", "horizontal"] as const) {
      const period = dir === "vertical" ? SUB_X : SUB_Y;
      for (const width of [1, 2, 3]) {
        for (let phase = 0; phase < period; phase++) {
          // o traço passa pela célula 2 (e, se a fase transborda, pela 3)
          const at = 2 * period + phase;
          const on = (s: number): boolean => s >= at && s < at + width;
          const prep = prepOf(cols, rows, zone === "perto" ? PREP_A.near : PREP_A.far, () => 1, (sx, sy) => on(dir === "vertical" ? sx : sy));
          const px = obra.probeMatch(renderer, prep, cols, rows, { area: 1, farEdge: 1, edgePull: pull ? 1 : 0 });
          const glyph = (cx: number, cy: number): number => px[(cy * cols + cx) * 4];
          let drawn = 0;
          let doubled = 0;
          const along = dir === "vertical" ? rows : cols;
          for (let i = 0; i < along; i++) {
            const hits = [2, 3].filter((c) => (dir === "vertical" ? glyph(c, i) : glyph(i, c)) !== 0).length;
            if (hits > 0) drawn++;
            if (hits > 1) doubled++;
          }
          out.push({ pull, zone, dir, width, phase, drawn, doubled, of: along });
        }
      }
    }
  }
  return out;
}

export type FarAreaCheck = { name: string; ok: boolean; detail: string };

/**
 * Tom por área ao longe (ver `FAR_AREA`): ilha pequena vai com a maioria, massa grande fica, e a célula de fronteira
 * com os dois tons dentro dela vira traço (com `farEdge` ligado) ou tom liso (desligado).
 */
export function probeFarArea(renderer: THREE.WebGLRenderer, obra: ObraPass): FarAreaCheck[] {
  const cols = 20;
  const rows = 12;
  const checks: FarAreaCheck[] = [];
  const run = (tone: (sx: number, sy: number) => number, farEdge: number): { paper: (cx: number, cy: number) => boolean; glyph: (cx: number, cy: number) => number } => {
    const px = obra.probeMatch(renderer, prepOf(cols, rows, PREP_A.far, tone, () => false), cols, rows, { area: 1, farEdge });
    return { paper: (cx, cy) => px[(cy * cols + cx) * 4 + 3] >= 128, glyph: (cx, cy) => px[(cy * cols + cx) * 4] };
  };
  // ilha de tinta de w x h células num campo de papel, começando na célula (8, 5)
  const island = (w: number, h: number) => (sx: number, sy: number): number => {
    const cx = Math.floor(sx / SUB_X);
    const cy = Math.floor(sy / SUB_Y);
    return cx >= 8 && cx < 8 + w && cy >= 5 && cy < 5 + h ? 0 : 1;
  };
  for (const [w, h] of [[1, 1], [2, 1], [3, 2]] as const) {
    const r = run(island(w, h), 1);
    let ink = 0;
    for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) if (!r.paper(cx, cy)) ink++;
    checks.push({ name: `ilha de ${w} x ${h} some no papel`, ok: ink === 0, detail: `${ink} células de tinta sobraram` });
  }
  {
    const r = run(island(8, 6), 1);
    let core = 0;
    for (let cy = 6; cy < 10; cy++) for (let cx = 10; cx < 14; cx++) if (!r.paper(cx, cy)) core++;
    checks.push({ name: "massa de 8 x 6 mantém o miolo em tinta", ok: core === 16, detail: `${core} de 16 células do miolo em tinta` });
  }
  // campo de meio-tom (60% de papel por amostra, em xadrez) de 10 x 6 células, perto: o miolo vira liso, a beira não
  {
    const tone = (sx: number, sy: number): number => {
      const cx = Math.floor(sx / SUB_X);
      const cy = Math.floor(sy / SUB_Y);
      if (cx < 5 || cx >= 15 || cy < 3 || cy >= 9) return 1;
      return (sx * 3 + sy * 5) % 5 < 3 ? 1 : 0;
    };
    const px = obra.probeMatch(renderer, prepOf(cols, rows, PREP_A.near, tone, () => false), cols, rows, { area: 1, farEdge: 1 });
    const glyph = (cx: number, cy: number): number => px[(cy * cols + cx) * 4];
    let core = 0;
    for (let cy = 5; cy < 7; cy++) for (let cx = 8; cx < 12; cx++) if (glyph(cx, cy) === 0) core++;
    const off = obra.probeMatch(renderer, prepOf(cols, rows, PREP_A.near, tone, () => false), cols, rows, { area: 0, farEdge: 1 });
    let marked = 0;
    for (let cy = 5; cy < 7; cy++) for (let cx = 8; cx < 12; cx++) if (off[(cy * cols + cx) * 4] !== 0) marked++;
    checks.push({ name: "campo de meio-tom: o miolo vira liso de dia (e de noite guarda a marca)", ok: core === 8 && marked === 8, detail: `${core} de 8 células do miolo lisas de dia; ${marked} de 8 com marca sem tom por área` });
  }
  // pontilhado de Bayer por amostra com 62% de papel, perto: a média lida das vizinhas tem de ser a do campo. Com a
  // subamostra em diagonal reta as 6 amostras caíam todas na metade baixa da matriz, o campo lia 0% e saía tinta
  {
    const tone = (sx: number, sy: number): number => (BAYER4[(sx & 3) + ((sy & 3) << 2)] >= 6 / 16 ? 1 : 0);
    const px = obra.probeMatch(renderer, prepOf(cols, rows, PREP_A.near, tone, () => false), cols, rows, { area: 1, farEdge: 1 });
    let paper = 0;
    let n = 0;
    for (let cy = 3; cy < rows - 3; cy++) {
      for (let cx = 4; cx < cols - 4; cx++) {
        n++;
        if (px[(cy * cols + cx) * 4 + 3] >= 128) paper++;
      }
    }
    checks.push({ name: "pontilhado de Bayer com 62% de papel lê como claro (sem viés na subamostra)", ok: paper === n, detail: `${paper} de ${n} células do miolo em papel` });
  }
  // fronteira vertical no meio da coluna 10 (metade de cada célula num tom)
  const half = (sx: number): number => (sx < 10 * SUB_X + SUB_X / 2 ? 0 : 1);
  for (const farEdge of [1, 0]) {
    const r = run(half, farEdge);
    let strokes = 0;
    let side = 0;
    for (let cy = 2; cy < rows - 2; cy++) {
      if (r.glyph(10, cy) !== 0) strokes++;
      if (!r.paper(6, cy) && r.paper(14, cy) && r.glyph(6, cy) === 0 && r.glyph(14, cy) === 0) side++;
    }
    const n = rows - 4;
    checks.push({
      name: farEdge ? "fronteira de massa ao longe vira traço" : "sem farEdge a fronteira fica lisa",
      ok: (farEdge ? strokes === n : strokes === 0) && side === n,
      detail: `${strokes} de ${n} células da fronteira com traço; ${side} de ${n} linhas com os dois lados lisos`,
    });
  }
  return checks;
}

/**
 * Passe de maioria ao longe (ver `lib/farMerge`): o MERGE de verdade contra o espelho `mergeCells`, célula a célula,
 * em grades sorteadas com semente (manchas, ilhas, células presas, traços) e numa reta vertical longa.
 */
export function probeMerge(renderer: THREE.WebGLRenderer, obra: ObraPass): FarAreaCheck[] {
  const rand = seeded(20261206);
  const grids: { cols: number; rows: number; cells: MergeCell[] }[] = [];
  for (let g = 0; g < 40; g++) {
    const cols = 8 + Math.floor(rand() * 20);
    const rows = 6 + Math.floor(rand() * 12);
    // meio-plano inclinado mais chiado: massa com beira, ilhas e buracos
    const a = rand() * Math.PI;
    const noise = 0.03 + rand() * 0.15;
    const cells: MergeCell[] = [];
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const side = (x - cols / 2) * Math.cos(a) + (y - rows / 2) * Math.sin(a) > 0;
        const paper = rand() < noise ? !side : side;
        const k = rand();
        cells.push({ glyph: rand() < 0.2 ? 1 + Math.floor(rand() * 9) : 0, paper, loose: k < 0.15 ? 0 : k < 0.85 ? 1 : 2 });
      }
    }
    grids.push({ cols, rows, cells });
  }
  // a reta vertical longa
  grids.push({ cols: 8, rows: 10, cells: Array.from({ length: 80 }, (_, i) => ({ glyph: 0, paper: i % 8 >= 4, loose: 1 as const })) });
  const B = [0, 128, 255] as const;
  let checked = 0;
  let flips = 0;
  let bars = 0;
  const misses: string[] = [];
  for (const g of grids) {
    const bytes = new Uint8Array(g.cols * g.rows * 4);
    g.cells.forEach((c, i) => {
      bytes[i * 4] = c.glyph;
      bytes[i * 4 + 2] = B[c.loose];
      bytes[i * 4 + 3] = c.paper ? 255 : 0;
    });
    const px = obra.probeMerge(renderer, bytes, g.cols, g.rows);
    const ts = mergeCells(g.cells, g.cols, g.rows, BAR_GLYPH);
    for (let i = 0; i < ts.length; i++) {
      const glsl = { glyph: px[i * 4], paper: px[i * 4 + 3] >= 128 };
      checked++;
      if (glsl.paper !== g.cells[i].paper) flips++;
      if (glsl.glyph === BAR_GLYPH && g.cells[i].glyph !== BAR_GLYPH) bars++;
      if (glsl.glyph !== ts[i].glyph || glsl.paper !== ts[i].paper) {
        misses.push(`grade ${g.cols} x ${g.rows} (${i % g.cols}, ${Math.floor(i / g.cols)}): shader ${glsl.glyph}/${glsl.paper ? "papel" : "tinta"} · espelho ${ts[i].glyph}/${ts[i].paper ? "papel" : "tinta"}`);
      }
    }
  }
  return [
    {
      name: "maioria ao longe (MERGE x mergeCells)",
      ok: misses.length === 0 && flips > 0 && flips < checked && bars > 0,
      detail: `${checked} células, ${flips} trocas de tom, ${bars} traços de reta, ${misses.length} divergências${misses.length ? `: ${misses.slice(0, 4).join("; ")}` : ""}`,
    },
  ];
}

const DAY: Frame = { hurt: 0, danger: 0, focus: 0, time: 0, fade: 0, day: 1, shadow: false, figures: false };

/** Cena mínima do PREP: um chão plano de cor lisa (sem luz) e uma trilha reta ao longo de z, em x = 0. */
function trailScene(obra: ObraPass, grey: number, withTrail: boolean): { scene: THREE.Scene; camera: THREE.PerspectiveCamera; dispose: () => void } {
  const scene = new THREE.Scene();
  const mat = markGroundColor(new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(grey, grey, grey, THREE.LinearSRGBColorSpace) }));
  const geo = new THREE.PlaneGeometry(80, 80).rotateX(-Math.PI / 2);
  const ground = new THREE.Mesh(geo, mat);
  ground.userData.geoMaterial = GROUND_GEO_MATERIAL;
  scene.add(ground);
  // campo de distância: 128 x 128 texels de 0,5 m em volta da origem, valendo 0 a 4 m do eixo x = 0
  const n = 128;
  const step = 0.5;
  const reach = 4;
  const min = (-n * step) / 2 + step / 2;
  const field = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) field[j * n + i] = withTrail ? Math.round(255 * Math.max(0, 1 - Math.abs(min + i * step) / reach)) : 0;
  const tex = new THREE.DataTexture(field, n, n, THREE.RedFormat, THREE.UnsignedByteType);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  obra.setTrail(tex, { n, min, step, reach });
  const camera = new THREE.PerspectiveCamera(60, 4 / 3, 0.1, 200);
  camera.position.set(0, 1.7, 9);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  return { scene, camera, dispose: () => (geo.dispose(), mat.dispose(), tex.dispose()) };
}

/** Trechos seguidos de amostras com traço numa linha do PREP: [início, largura]. */
function runsOf(data: Uint8Array, width: number, y: number): [number, number][] {
  const runs: [number, number][] = [];
  let start = -1;
  for (let x = 0; x <= width; x++) {
    const on = x < width && data[(y * width + x) * 4 + 2] > 127;
    if (on && start < 0) start = x;
    if (!on && start >= 0) {
      runs.push([start, x - start]);
      start = -1;
    }
  }
  return runs;
}

/**
 * PREP de verdade: a trilha são duas beiras de ~2 amostras (ao sol com falhas, na sombra contínuas), o miolo é
 * papel ao sol e tinta na sombra, sem trilha não há traço nenhum, e o chão de dia só tem dois tons, com UM corte
 * (o cinza do chão sobe de 0 a 255 e o tom troca de tinta pra papel uma vez só, sem meio-tom nem volta).
 */
export function probePrep(renderer: THREE.WebGLRenderer, obra: ObraPass): FarAreaCheck[] {
  const checks: FarAreaCheck[] = [];
  const measure = (grey: number, withTrail: boolean): { rows: number; two: number; wide: number; any: number; core: number; coreN: number; out: number } => {
    const t = trailScene(obra, grey, withTrail);
    const { data, width, height } = obra.probePrep(renderer, t.scene, t.camera, DAY);
    t.dispose();
    // metade de baixo da tela: chão de perto (2 a 9 m), onde a trilha tem de 10 a 60 amostras de largura
    let two = 0;
    let wide = 0;
    let any = 0;
    let core = 0;
    let coreN = 0;
    let out = 0;
    const rows = Math.floor(height / 2);
    for (let y = 0; y < rows; y++) {
      const runs = runsOf(data, width, y);
      if (runs.length > 0) any++;
      if (runs.length === 2) two++;
      if (runs.some(([, w]) => w > 4)) wide++;
      // o miolo: a coluna do meio da tela (x = 0 no mundo)
      core += data[(y * width + Math.floor(width / 2)) * 4];
      // o chão fora da trilha: uma coluna a um oitavo da largura da tela
      out += data[(y * width + Math.floor(width / 8)) * 4];
      coreN++;
    }
    return { rows, two, wide, any, core: core / coreN / 255, coreN, out: out / coreN / 255 };
  };
  const sun = measure(1, true);
  checks.push({ name: "PREP · trilha ao sol: duas beiras finas (com falhas), miolo em papel", ok: sun.two >= sun.rows * 0.6 && sun.wide === 0 && sun.core > 0.98, detail: `${sun.two} de ${sun.rows} linhas com duas beiras; ${sun.wide} com beira de mais de 4 amostras; miolo ${sun.core.toFixed(2)}` });
  const shade = measure(0.02, true);
  // (era "miolo em tinta", < 0,02: duas beiras num quadro todo preto não liam como caminho. O miolo agora leva o
  // pontilhado do chão, o negativo do que há em volta: mais claro que a tinta de fora, longe de ser papel)
  checks.push({ name: "PREP · trilha na sombra: duas beiras contínuas, miolo pontilhado num chão de tinta", ok: shade.two >= shade.rows * 0.95 && shade.wide === 0 && shade.core > 0.02 && shade.core < 0.3 && shade.out < 0.005, detail: `${shade.two} de ${shade.rows} linhas com duas beiras; ${shade.wide} com beira de mais de 4 amostras; miolo ${shade.core.toFixed(3)}; chão de fora ${shade.out.toFixed(3)}` });
  const none = measure(1, false);
  checks.push({ name: "PREP · sem trilha no campo não há traço no chão liso", ok: none.any === 0, detail: `${none.any} de ${none.rows} linhas com traço` });
  // corte de tom do chão: varre os 256 cinzas que o alvo de 8 bits representa
  const tones: number[] = [];
  for (let g = 0; g < 256; g++) {
    const t = trailScene(obra, g / 255, false);
    const { data, width, height } = obra.probePrep(renderer, t.scene, t.camera, DAY);
    t.dispose();
    tones.push(data[(Math.floor(height / 4) * width + Math.floor(width / 2)) * 4]);
  }
  const flips = tones.filter((v, i) => i > 0 && v !== tones[i - 1]).length;
  const cut = tones.findIndex((v) => v > 127);
  const twoTone = tones.every((v) => v === 0 || v === 255);
  // face clara com luz (ver PAPER_SNAP): parede lisa a 8 m, SEM a classe de chão, numa escada de 256 cinzas. Nenhum
  // cinza pode dar um campo INTEIRO entre o corte e o papel sem ser papel (era o xadrez de Bayer que virava um "." por
  // célula; amostra clara solta num campo de meio-tom é pontilhado legítimo e não conta). Controle: com a regra
  // desligada a mesma escada passa por ali (a sonda mede a regra, e não uma parede que nunca tem esse tom)
  const lightSamples = (): number => {
    let n = 0;
    const lo = Math.ceil(255 * (1 - PAPER_SNAP)) + 1;
    for (let g = 0; g < 256; g += 1) {
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(g / 255, g / 255, g / 255, THREE.LinearSRGBColorSpace) });
      const geo = new THREE.PlaneGeometry(60, 30);
      const wall = new THREE.Mesh(geo, mat);
      wall.position.set(0, 1.7, -8);
      const scene = new THREE.Scene();
      scene.add(wall);
      const camera = new THREE.PerspectiveCamera(72, 320 / 240, 0.1, 1400);
      camera.position.set(0, 1.7, 0);
      camera.lookAt(0, 1.7, -8);
      camera.updateMatrixWorld(true);
      const { data, width, height } = obra.probePrep(renderer, scene, camera, DAY);
      geo.dispose();
      mat.dispose();
      // janela de 8 × 8 amostras no meio da tela (cobre o xadrez de 4 × 4 inteiro)
      let min = 255;
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) min = Math.min(min, data[((Math.floor(height / 2) + y) * width + Math.floor(width / 2) + x) * 4]);
      }
      if (min >= lo && min < 255) n++;
    }
    return n;
  };
  const snapOn = lightSamples();
  obra.tune({ paperSnap: 0 });
  const snapOff = lightSamples();
  obra.tune({ paperSnap: PAPER_SNAP });
  checks.push({ name: "PREP · face clara com luz é papel liso: nenhuma amostra entre o corte e o papel", ok: snapOn === 0 && snapOff >= 2, detail: `${snapOn} cinzas com o campo inteiro quase papel com a regra, ${snapOff} sem ela (controle), em 256 cinzas` });
  checks.push({ name: "PREP · chão de dia em dois tons com um corte só", ok: twoTone && flips === 1 && cut > 0, detail: `corte no cinza ${cut} de 255 (${cut - 1} é tinta, ${cut} é papel); ${flips} troca(s); ${twoTone ? "sem" : "COM"} meio-tom` });
  return checks;
}

/**
 * Cena mínima da figura ao longe: chão de papel, um paredão de tinta a `dist + gap` m e uma figura escura (caixa de
 * `w` × `h` m, com a marca de figura no passe de geometria) a `dist` m, de frente pra câmera.
 */
function figureScene(
  dist: number,
  gap: number,
  w: number,
  h: number,
  wallTone: "ink" | "paper" | "half" = "ink",
  // onde ficam as figuras (x do mundo, m) e a largura do paredão: uma no meio, a não ser na sonda da tela larga
  xs: readonly number[] = [0],
  wallW = 60,
): { scene: THREE.Scene; camera: THREE.PerspectiveCamera; body: THREE.Mesh; bodies: THREE.Mesh[]; dispose: () => void } {
  const scene = new THREE.Scene();
  const paper = markGroundColor(new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(1, 1, 1, THREE.LinearSRGBColorSpace) }));
  const ink = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0.02, 0.02, 0.02, THREE.LinearSRGBColorSpace) });
  const groundGeo = new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2);
  const ground = new THREE.Mesh(groundGeo, paper);
  ground.userData.geoMaterial = GROUND_GEO_MATERIAL;
  // "half": a divisa (orla e campo): metade esquerda do paredão em tinta, metade direita em papel
  const half = wallTone === "half";
  const wallGeo = new THREE.PlaneGeometry(half ? wallW / 2 : wallW, 14);
  const wall = new THREE.Group();
  for (const side of half ? [-1, 1] : [0]) {
    const m = new THREE.Mesh(wallGeo, wallTone === "paper" || side === 1 ? paper : ink);
    m.position.set((side * wallW) / 4, 7, -(dist + gap));
    wall.add(m);
  }
  const bodyGeo = new THREE.BoxGeometry(w, h, 0.6);
  const bodies = xs.map((x) => {
    const body = new THREE.Mesh(bodyGeo, ink);
    body.position.set(x, h / 2 + 0.3, -dist);
    body.userData.geoMaterial = FIGURE_GEO_MATERIAL;
    return body;
  });
  scene.add(ground, wall, ...bodies);
  const camera = new THREE.PerspectiveCamera(72, 1280 / 720, 0.1, 1400);
  camera.position.set(0, 1.7, 0);
  camera.lookAt(0, 1.2, -dist);
  camera.updateMatrixWorld(true);
  return { scene, camera, body: bodies[0], bodies, dispose: () => (groundGeo.dispose(), wallGeo.dispose(), bodyGeo.dispose(), paper.dispose(), ink.dispose()) };
}

/**
 * Figura ao longe contra tinta, no filtro inteiro (PREP, MATCH e MERGE) e na grade do jogo (1280 × 720, célula de
 * 11 px): em volta da caixa tem de sobrar um aro de papel, senão o lobo na orla é tinta sobre tinta.
 */
export function probeFigure(renderer: THREE.WebGLRenderer, obra: ObraPass): FarAreaCheck[] {
  const checks: FarAreaCheck[] = [];
  renderer.setSize(1280, 720, false);
  obra.setSize(1280, 720, 11);
  try {
    // [distância, aro ligado, paredão em papel]
    for (const [dist, figures, wallPaper] of [[12, true, false], [12, false, false], [30, true, false], [30, false, false], [30, false, true]] as const) {
      const t = figureScene(dist, 4, 1.5, 1.5, wallPaper ? "paper" : "ink");
      const { data, cols, rows } = obra.probeCells(renderer, t.scene, t.camera, { ...DAY, figures });
      t.dispose();
      // a caixa cai no meio da tela: conta o papel numa janela em volta, da linha dos pés pra cima (abaixo é chão)
      const cx = Math.floor(cols / 2);
      const cy = Math.floor(rows / 2);
      const lines: string[] = [];
      let paperCells = 0;
      let inkCells = 0;
      for (let y = cy + 5; y >= cy - 5; y--) {
        let line = "";
        for (let x = cx - 9; x <= cx + 9; x++) {
          const i = (y * cols + x) * 4;
          const isPaper = data[i + 3] > 127;
          if (isPaper && y >= cy - 1) paperCells++;
          if (!isPaper && y >= cy - 1) inkCells++;
          line += isPaper ? "." : "#";
        }
        lines.push(line);
      }
      // de perto (aquém de COUNTER.from) quem solta a figura é o aro: sem ele ela some no paredão (controle negativo:
      // a sonda mede o aro, e não outra coisa). Ao longe há a contratroca: mesmo sem aro a figura sai em papel contra
      // a tinta; e contra um paredão de PAPEL ela segue tinta (controle negativo da contratroca)
      const far = dist > COUNTER.from;
      const ok = wallPaper ? inkCells >= 4 : figures || far ? paperCells >= 6 : paperCells === 0;
      const name = wallPaper
        ? `figura a ${dist} m contra paredão de PAPEL segue tinta (sem contratroca)`
        : figures
          ? `figura escura a ${dist} m contra paredão de tinta: papel em volta ou por dentro`
          : far
            ? `a ${dist} m, mesmo sem o aro, a figura sai em papel contra a tinta (contratroca)`
            : `sem o aro, a figura a ${dist} m some no paredão`;
      checks.push({ name, ok, detail: `${paperCells} células de papel e ${inkCells} de tinta na janela${ok ? "" : `\n${lines.join("\n")}`}` });
    }
    // contratroca por FIGURA INTEIRA (ver COUNTER): caixas de 2 × 5, 5 × 5 e 20 × 9 células a 30 m, sem o aro.
    // Contra tinta saem 100% em papel; contra papel, 100% em tinta; na divisa (meio paredão em tinta, meio em papel) a
    // figura inteira fica numa polaridade só. Por amostra (rodada 16) a de 20 × 9 nunca trocava e sumia na tinta
    const pxPerM = 360 / Math.tan((36 * Math.PI) / 180) / 30;
    for (const [cw, ch] of [[2, 5], [5, 5], [20, 9]] as const) {
      for (const wallTone of ["ink", "paper", "half"] as const) {
        // meia célula a mais de cada lado: a conta é só das células INTEIRAS dentro da caixa
        const t = figureScene(30, 4, ((cw + 1) * 1280) / 194 / pxPerM, ((ch + 1) * 11) / pxPerM, wallTone);
        const { data, cols, rows } = obra.probeCells(renderer, t.scene, t.camera, { ...DAY, figures: false });
        const box = new THREE.Box3().setFromObject(t.body);
        const a = new THREE.Vector3(box.min.x, box.min.y, box.max.z).project(t.camera);
        const b = new THREE.Vector3(box.max.x, box.max.y, box.max.z).project(t.camera);
        t.dispose();
        const x0 = Math.ceil((a.x * 0.5 + 0.5) * cols);
        const x1 = Math.floor((b.x * 0.5 + 0.5) * cols) - 1;
        const y0 = Math.ceil((a.y * 0.5 + 0.5) * rows);
        const y1 = Math.floor((b.y * 0.5 + 0.5) * rows) - 1;
        let paperCells = 0;
        let inkCells = 0;
        const lines: string[] = [];
        for (let y = y1 + 2; y >= y0 - 2; y--) {
          let line = "";
          for (let x = x0 - 2; x <= x1 + 2; x++) {
            const isPaper = data[(y * cols + x) * 4 + 3] > 127;
            if (x >= x0 && x <= x1 && y >= y0 && y <= y1) isPaper ? paperCells++ : inkCells++;
            line += isPaper ? "." : "#";
          }
          lines.push(line);
        }
        const whole = paperCells + inkCells >= cw * ch;
        const ok = whole && (wallTone === "ink" ? inkCells === 0 : wallTone === "paper" ? paperCells === 0 : inkCells === 0 || paperCells === 0);
        const want = wallTone === "ink" ? "sai inteira em papel" : wallTone === "paper" ? "segue inteira em tinta" : "fica inteira numa polaridade só";
        const where = wallTone === "ink" ? "contra tinta" : wallTone === "paper" ? "contra papel" : "sobre a divisa tinta/papel";
        checks.push({ name: `contratroca: figura de ${cw} × ${ch} células a 30 m ${where}, sem aro, ${want}`, ok, detail: `${paperCells} células de papel e ${inkCells} de tinta dentro da caixa (${x1 - x0 + 1} × ${y1 - y0 + 1})${ok ? "" : `\n${lines.join("\n")}`}` });
      }
    }
    // tela larga (ver a caixa de figura em FIG_INIT): 1920 × 1080 com célula de 7 px dá 457 colunas. O paredão é de
    // PAPEL no meio e de tinta só nas pontas (aquém da coluna 60 e além da 330): a figura da coluna 400 está contra
    // tinta e sai em papel; a da 228, contra papel, segue tinta. Com a caixa em coordenada absoluta de 8 bits a
    // coluna saturava em 255, a figura da 400 votava pelo anel da coluna 255 (papel) e ficava tinta sobre tinta.
    // Controle: sem a contratroca (`puppet` 0) todas ficam em tinta: o papel medido é dela
    {
      renderer.setSize(1920, 1080, false);
      obra.setSize(1920, 1080, 7);
      const wide = gridFor(1920, 1080, 7);
      const cellW = 1920 / wide.cols;
      const perM = 540 / Math.tan((36 * Math.PI) / 180) / 30;
      const xOf = (col: number): number => ((col - wide.cols / 2) * cellW) / perM;
      const wantCols = [20, 228, 400, 440];
      const t = figureScene(30, 4, (6 * cellW) / perM, (6 * 7) / perM, "paper", wantCols.map((c) => xOf(c + 0.5)), 140);
      const inkMat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0.02, 0.02, 0.02, THREE.LinearSRGBColorSpace) });
      const panels = [[-70, xOf(60)], [xOf(330), 70]].map(([x0, x1]) => {
        const geo = new THREE.PlaneGeometry(x1 - x0, 14);
        const m = new THREE.Mesh(geo, inkMat);
        m.position.set((x0 + x1) / 2, 7, -33.9);
        t.scene.add(m);
        return geo;
      });
      const count = (): { paper: number; ink: number; col: number }[] => {
        const { data, cols, rows } = obra.probeCells(renderer, t.scene, t.camera, { ...DAY, figures: false });
        return t.bodies.map((body) => {
          const box = new THREE.Box3().setFromObject(body);
          const a = new THREE.Vector3(box.min.x, box.min.y, box.max.z).project(t.camera);
          const b = new THREE.Vector3(box.max.x, box.max.y, box.max.z).project(t.camera);
          const x0 = Math.ceil((a.x * 0.5 + 0.5) * cols);
          const x1 = Math.floor((b.x * 0.5 + 0.5) * cols) - 1;
          const y0 = Math.ceil((a.y * 0.5 + 0.5) * rows);
          const y1 = Math.floor((b.y * 0.5 + 0.5) * rows) - 1;
          let paper = 0;
          let ink = 0;
          for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) data[(y * cols + x) * 4 + 3] > 127 ? paper++ : ink++;
          return { paper, ink, col: x0 };
        });
      };
      const on = count();
      obra.tune({ puppet: 0 });
      const off = count();
      obra.tune({ puppet: 1 });
      t.dispose();
      inkMat.dispose();
      for (const g of panels) g.dispose();
      const show = (list: { paper: number; ink: number; col: number }[]): string => list.map((f) => `col ${f.col}: ${f.paper} papel, ${f.ink} tinta`).join("; ");
      const flipped = [on[0], on[2], on[3]].every((f) => f.ink === 0 && f.paper >= 16);
      const ok = flipped && on[1].paper === 0 && on[1].ink >= 16 && on[2].col > 255 && off.every((f) => f.paper === 0 && f.ink >= 16);
      checks.push({ name: `contratroca em tela larga (${wide.cols} colunas): contra tinta nas colunas 20, 400 e 440 a figura sai inteira em papel; contra papel na 228 segue tinta`, ok, detail: `${show(on)} | sem contratroca: ${show(off)}` });
      renderer.setSize(1280, 720, false);
      obra.setSize(1280, 720, 11);
    }
    // figura a 60 m com a encosta em sombra a 220 m por trás: o ar ao longe desenha essa encosta em PAPEL, então o
    // fundo da figura é papel e ela segue tinta. (Com o tom cru da cena, a contratroca a via "contra tinta" e a
    // punha em papel: papel sobre papel, a figura sumia)
    {
      const scene = new THREE.Scene();
      const dark = markGroundColor(new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0, 0, 0, THREE.LinearSRGBColorSpace) }));
      const ink = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0.02, 0.02, 0.02, THREE.LinearSRGBColorSpace) });
      const geo = new THREE.PlaneGeometry(1800, 1800).rotateX(-Math.PI / 2).rotateZ((-35 * Math.PI) / 180);
      const slope = new THREE.Mesh(geo, dark);
      slope.userData.geoMaterial = GROUND_GEO_MATERIAL;
      const bodyGeo = new THREE.BoxGeometry(3, 3, 3);
      const body = new THREE.Mesh(bodyGeo, ink);
      body.userData.geoMaterial = FIGURE_GEO_MATERIAL;
      const camera = new THREE.PerspectiveCamera(72, 1280 / 720, 0.1, 2400);
      camera.position.set(300, 60, 0);
      const aim = new THREE.Vector3(-100, 40, 0).normalize();
      camera.lookAt(camera.position.clone().add(aim));
      camera.updateMatrixWorld(true);
      body.position.copy(camera.position).addScaledVector(aim, 60);
      scene.add(slope, body);
      const shot = (withBody: boolean): { inkCells: number; lines: string[] } => {
        body.visible = withBody;
        const { data, cols, rows } = obra.probeCells(renderer, scene, camera, { ...DAY, figures: true });
        const cx = Math.floor(cols / 2);
        const cy = Math.floor(rows / 2);
        let inkCells = 0;
        const lines: string[] = [];
        // (acima de cy + 1 a janela já pega o vazio atrás do plano, que é tinta)
        for (let y = cy + 1; y >= cy - 4; y--) {
          let line = "";
          for (let x = cx - 7; x <= cx + 7; x++) {
            const isPaper = data[(y * cols + x) * 4 + 3] > 127;
            if (!isPaper) inkCells++;
            line += isPaper ? "." : "#";
          }
          lines.push(line);
        }
        return { inkCells, lines };
      };
      const withBody = shot(true);
      const empty = shot(false);
      geo.dispose();
      bodyGeo.dispose();
      dark.dispose();
      ink.dispose();
      // controle: sem a figura a janela é toda papel (é o ar ao longe que pinta a encosta, e a tinta medida é da figura)
      const ok = withBody.inkCells >= 4 && empty.inkCells === 0;
      checks.push({ name: "figura a 60 m contra encosta em sombra a 220 m (ar ao longe = papel): segue tinta, não some", ok, detail: `${withBody.inkCells} células de tinta com a figura, ${empty.inkCells} sem ela${ok ? "" : `\n${withBody.lines.join("\n")}\n(sem a figura)\n${empty.lines.join("\n")}`}` });
    }
  } finally {
    renderer.setSize(320, 240, false);
    obra.setSize(320, 240, 12);
  }
  return checks;
}

/**
 * Sombra do sol de verdade (ver `SUN_SHADE`), no PREP: uma encosta de 35° em papel, vista de frente a 60–400 m. Com
 * o sol baixo atrás dela ganha curvas de nível em tinta e o tom não muda (o traço vai no canal de traço, a encosta
 * segue papel: o tom do quadro é o mesmo do quadro sem curva); com o sol baixo de frente, com o sol
 * alto, ou sem o rumo do sol no quadro, não ganha traço nenhum (controles negativos).
 */
export function probeSunShade(renderer: THREE.WebGLRenderer, obra: ObraPass): FarAreaCheck[] {
  const scene = new THREE.Scene();
  const mat = markGroundColor(new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(1, 1, 1, THREE.LinearSRGBColorSpace) }));
  // normal (0,57 · 0,82 · 0): a encosta desce pro lado +x, onde está a câmera
  const geo = new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2).rotateZ((-35 * Math.PI) / 180);
  const slope = new THREE.Mesh(geo, mat);
  slope.userData.geoMaterial = GROUND_GEO_MATERIAL;
  scene.add(slope);
  // a encosta é vista DE BAIXO (o olho 45 m acima do pé dela, o alvo 120 m acima do olho): é onde a curva veste o
  // relevo. Vista de cima ela não leva curva (ver FAR_AIR.down): a segunda câmera, 300 m acima, é esse controle
  const eye = (y: number): THREE.PerspectiveCamera => {
    const c = new THREE.PerspectiveCamera(60, 4 / 3, 0.1, 1400);
    c.position.set(150, y, 0);
    c.lookAt(-40, 60, 0);
    c.updateMatrixWorld(true);
    return c;
  };
  let camera = eye(-60);
  // a CRISTA da encosta contra o céu ganha um traço (ver FAR_AIR.crest): é a fila com traço mais alta do quadro, de
  // ponta a ponta. Ela é contada à parte: o que esta sonda mede são as curvas de nível, abaixo dela
  const measure = (sun: Frame["sun"]): { lines: number; rows: number; tone: number; where: string; crest: number } => {
    const { data, width, height } = obra.probePrep(renderer, scene, camera, { ...DAY, sun });
    let lines = 0;
    let rows = 0;
    let tone = 0;
    const where: string[] = [];
    let crest = 0;
    for (let y = height - 1; y >= 0; y--) {
      let inRow = 0;
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 2] > 127) inRow++;
        tone += data[(y * width + x) * 4];
      }
      if (inRow > width * 0.9 && lines === 0 && crest === 0) {
        crest = inRow;
        continue;
      }
      lines += inRow;
      if (inRow > width * 0.3) rows++;
      if (inRow > 0 && where.length < 8) where.push(`linha ${y} de ${height}: ${inRow}`);
    }
    return { lines, rows, tone: tone / (width * height * 255), where: where.join("; "), crest };
  };
  const behind = measure({ x: -0.94, y: 0.34, z: 0 });
  const front = measure({ x: 0.94, y: 0.34, z: 0 });
  const high = measure({ x: -0.6, y: 0.8, z: 0 });
  const off = measure(undefined);
  camera = eye(360);
  const above = measure({ x: -0.94, y: 0.34, z: 0 });
  geo.dispose();
  mat.dispose();
  return [
    { name: "PREP · encosta de costas pro sol baixo: curvas de nível em tinta, tom em papel", ok: behind.rows >= 4 && Math.abs(behind.tone - front.tone) < 0.002, detail: `${behind.rows} linhas com traço em mais de 30% da largura (${behind.lines} amostras); tom do quadro ${behind.tone.toFixed(3)}, igual ao do quadro sem curva (${front.tone.toFixed(3)})` },
    { name: "PREP · a mesma encosta de costas pro sol, vista de cima: sem curva de nível (seria uma pauta)", ok: above.rows === 0, detail: `${above.rows} linhas com traço em mais de 30% da largura (${above.lines} amostras)` },
    { name: "PREP · a crista da encosta ao longe contra o céu é um traço só, com sol ou sem", ok: [behind, front, high, off].every((m) => m.crest > 0), detail: `amostras com traço na fila da crista: ${[behind, front, high, off].map((m) => m.crest).join(" · ")}` },
    { name: "PREP · encosta de frente pro sol baixo: sem traço", ok: front.lines === 0, detail: `${front.lines} amostras com traço${front.lines ? ` (${front.where})` : ""}` },
    { name: "PREP · sol alto: sem traço", ok: high.lines === 0, detail: `${high.lines} amostras com traço` },
    { name: "PREP · sem rumo do sol no quadro: sem traço", ok: off.lines === 0, detail: `${off.lines} amostras com traço` },
  ];
}

/**
 * Ar ao longe (`FAR_AIR`): a mesma encosta de 35°, agora de cor preta (em sombra). Vista de 220 m ou mais sai em papel
 * com curvas de nível em tinta; vista de perto (30 m) segue tinta; de noite (`day` 0) segue tinta mesmo de longe.
 */
/** Teto de pares de células vizinhas com tom trocado na costura do ar ao longe (medido na rodada 16: 0,0 a 0,2%). */
const FAR_AIR_SEAM_MAX = 0.01;
export function probeFarAir(renderer: THREE.WebGLRenderer, obra: ObraPass): FarAreaCheck[] {
  const scene = new THREE.Scene();
  const mat = markGroundColor(new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0, 0, 0, THREE.LinearSRGBColorSpace) }));
  const geo = new THREE.PlaneGeometry(1800, 1800).rotateX(-Math.PI / 2).rotateZ((-35 * Math.PI) / 180);
  const slope = new THREE.Mesh(geo, mat);
  slope.userData.geoMaterial = GROUND_GEO_MATERIAL;
  scene.add(slope);
  const camera = new THREE.PerspectiveCamera(60, 4 / 3, 0.1, 2400);
  const measure = (cx: number, cy: number, day: number): { paper: number; lines: number } => {
    camera.position.set(cx, cy, 0);
    camera.lookAt(cx - 100, cy + 40, 0);
    camera.updateMatrixWorld(true);
    const { data, width, height } = obra.probePrep(renderer, scene, camera, { ...DAY, day });
    let paper = 0;
    let lines = 0;
    let n = 0;
    // só a metade de baixo do quadro: no alto a encosta foge pro horizonte (e, de perto, passa do alcance)
    for (let y = 0; y < height / 2; y++) {
      for (let x = 0; x < width; x++) {
        const k = (y * width + x) * 4;
        n++;
        if (data[k] > 127) paper++;
        if (data[k + 2] > 127) lines++;
      }
    }
    return { paper: paper / n, lines: lines / n };
  };
  // costura: fração de pares de células vizinhas (na horizontal) com tom de maioria diferente. Com o corte pontilhado
  // por célula de tela (rodada 15) a faixa de 119 a 161 m era um tabuleiro; com o corte lento no mundo, a costura é
  // uma linha e quase nenhum par troca
  const seam = (cx: number, cy: number): { flips: number; paper: number } => {
    camera.position.set(cx, cy, 0);
    camera.lookAt(cx - 100, cy + 40, 0);
    camera.updateMatrixWorld(true);
    const { data, width, height } = obra.probePrep(renderer, scene, camera, { ...DAY, day: 1 });
    const cols = Math.floor(width / SUB_X);
    const rows = Math.floor(height / SUB_Y);
    const major = (c: number, r: number): boolean => {
      let paper = 0;
      for (let y = 0; y < SUB_Y; y++) for (let x = 0; x < SUB_X; x++) if (data[((r * SUB_Y + y) * width + c * SUB_X + x) * 4] > 127) paper++;
      return paper * 2 > SUB_X * SUB_Y;
    };
    let flips = 0;
    let pairs = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 1; c < cols; c++) {
        pairs++;
        if (major(c, r) !== major(c - 1, r)) flips++;
      }
    }
    let paper = 0;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (major(c, r)) paper++;
    return { flips: flips / pairs, paper: paper / (cols * rows) };
  };
  // o raio do centro do quadro bate no plano a 118, 140 e 162 m (a câmera olha rasante: o raio anda 4,4 vezes a
  // distância ao plano, que é 0,574 · x + 0,819 · y, com y = 0,2 · x)
  const seams = [36.6, 43.4, 50.1].map((x) => seam(x, x * 0.2));
  const far = measure(300, 60, 1); // a 220 m do plano
  const near = measure(36, 12, 1); // a 30 m (a 50 m o alto da metade de baixo já passa de 120 m e entra na costura)
  const night = measure(300, 60, 0);
  geo.dispose();
  mat.dispose();
  const pct = (v: number): string => `${(v * 100).toFixed(1)}%`;
  return [
    { name: "PREP · encosta em sombra a mais de 220 m, de dia: papel com curvas em tinta (ar ao longe)", ok: far.paper > 0.97 && far.lines > 0.02 && far.lines < 0.35, detail: `${pct(far.paper)} das amostras em papel, ${pct(far.lines)} com traço` },
    { name: "PREP · a mesma encosta a 30 m: segue tinta", ok: near.paper < 0.2, detail: `${pct(near.paper)} em papel` },
    { name: "PREP · a mesma encosta de longe, de noite: segue tinta", ok: night.paper < 0.2, detail: `${pct(night.paper)} em papel` },
    { name: "PREP · costura do ar ao longe no meio do quadro (118, 140 e 162 m): linha, não tabuleiro (pares de células vizinhas com tom trocado)", ok: seams.every((v) => v.flips <= FAR_AIR_SEAM_MAX && v.paper > 0.1 && v.paper < 0.9), detail: seams.map((v) => `${pct(v.flips)} trocados com ${pct(v.paper)} do quadro em papel`).join(" · ") },
  ];
}

export type ProbeReport = { accent: ProbeResult; strokes: StrokeRow[]; farArea: FarAreaCheck[]; prep: FarAreaCheck[]; merge: FarAreaCheck[]; figure: FarAreaCheck[]; sunShade: FarAreaCheck[]; farAir: FarAreaCheck[]; accentCut: FarAreaCheck[]; accentCell: FarAreaCheck[]; accentPeak: FarAreaCheck[] };

/** Roda todas as sondas num renderizador próprio. Falha alto se o WebGL2 não subir. */
export function runProbes(): ProbeReport {
  const renderer = new THREE.WebGLRenderer({ canvas: document.createElement("canvas") });
  try {
    const obra = new ObraPass();
    renderer.setSize(320, 240, false);
    obra.setSize(320, 240, 12);
    return { accent: probeAccent(renderer, obra), strokes: measureStrokes(renderer, obra), farArea: probeFarArea(renderer, obra), prep: probePrep(renderer, obra), merge: probeMerge(renderer, obra), accentCut: probeAccentCut(renderer, obra), accentCell: probeAccentCell(renderer, obra), accentPeak: probeAccentPeak(renderer, obra), sunShade: probeSunShade(renderer, obra), farAir: probeFarAir(renderer, obra), figure: probeFigure(renderer, obra) };
  } finally {
    renderer.dispose();
  }
}
