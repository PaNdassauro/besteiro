// Sondas do filtro: rodam o GLSL de verdade (no navegador) e comparam com o espelho em TS que os testes exercitam.
// Quem chama é `tools/sonda.mjs`, pela página `tools/sonda.html`. Sem isto, o espelho e o shader podem divergir
// e nenhum teste nota (o vitest roda em node, sem WebGL).
import * as THREE from "three";
import { SUB_X, SUB_Y } from "../lib/glyphShape";
import { ACCENT_SOLID, accentCompact, GROUND_GEO_MATERIAL, markGroundColor, ObraPass, PALETTES, PREP_A, type Frame } from "./obra";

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
    return { paper: (cx, cy) => px[(cy * cols + cx) * 4 + 2] >= 128, glyph: (cx, cy) => px[(cy * cols + cx) * 4] };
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
  const measure = (grey: number, withTrail: boolean): { rows: number; two: number; wide: number; any: number; core: number; coreN: number } => {
    const t = trailScene(obra, grey, withTrail);
    const { data, width, height } = obra.probePrep(renderer, t.scene, t.camera, DAY);
    t.dispose();
    // metade de baixo da tela: chão de perto (2 a 9 m), onde a trilha tem de 10 a 60 amostras de largura
    let two = 0;
    let wide = 0;
    let any = 0;
    let core = 0;
    let coreN = 0;
    const rows = Math.floor(height / 2);
    for (let y = 0; y < rows; y++) {
      const runs = runsOf(data, width, y);
      if (runs.length > 0) any++;
      if (runs.length === 2) two++;
      if (runs.some(([, w]) => w > 4)) wide++;
      // o miolo: a coluna do meio da tela (x = 0 no mundo)
      core += data[(y * width + Math.floor(width / 2)) * 4];
      coreN++;
    }
    return { rows, two, wide, any, core: core / coreN / 255, coreN };
  };
  const sun = measure(1, true);
  checks.push({ name: "PREP · trilha ao sol: duas beiras finas (com falhas), miolo em papel", ok: sun.two >= sun.rows * 0.6 && sun.wide === 0 && sun.core > 0.98, detail: `${sun.two} de ${sun.rows} linhas com duas beiras; ${sun.wide} com beira de mais de 4 amostras; miolo ${sun.core.toFixed(2)}` });
  const shade = measure(0.02, true);
  checks.push({ name: "PREP · trilha na sombra: duas beiras contínuas, miolo em tinta", ok: shade.two >= shade.rows * 0.95 && shade.wide === 0 && shade.core < 0.02, detail: `${shade.two} de ${shade.rows} linhas com duas beiras; ${shade.wide} com beira de mais de 4 amostras; miolo ${shade.core.toFixed(2)}` });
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
  checks.push({ name: "PREP · chão de dia em dois tons com um corte só", ok: twoTone && flips === 1 && cut > 0, detail: `corte no cinza ${cut} de 255 (${cut - 1} é tinta, ${cut} é papel); ${flips} troca(s); ${twoTone ? "sem" : "COM"} meio-tom` });
  return checks;
}

export type ProbeReport = { accent: ProbeResult; strokes: StrokeRow[]; farArea: FarAreaCheck[]; prep: FarAreaCheck[] };

/** Roda todas as sondas num renderizador próprio. Falha alto se o WebGL2 não subir. */
export function runProbes(): ProbeReport {
  const renderer = new THREE.WebGLRenderer({ canvas: document.createElement("canvas") });
  try {
    const obra = new ObraPass();
    renderer.setSize(320, 240, false);
    obra.setSize(320, 240, 12);
    return { accent: probeAccent(renderer, obra), strokes: measureStrokes(renderer, obra), farArea: probeFarArea(renderer, obra), prep: probePrep(renderer, obra) };
  } finally {
    renderer.dispose();
  }
}
