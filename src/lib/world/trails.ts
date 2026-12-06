/**
 * Trilhas pisadas na mata: da borda da mata (ou da estrada) até cada miúdo e cada marco que fica dentro de mata
 * densa. É um sinal fixo: quem está em cima ou a poucos metros dela vê um caminho que leva a algum lugar. Puro e
 * determinístico: nasce só do relevo, da água e da máscara de mata (nada de prop nem colisor, que dependem dela:
 * o espalhador é que se afasta da trilha, `trailDist`).
 *
 * Método: busca de custo mínimo (Dijkstra) na grade de 2 m do chão, de cada alvo até o chão aberto, a estrada ou uma
 * trilha já feita; os alvos mais perto da borda vão primeiro, então os de dentro emendam nelas (um tronco só pra um
 * grupo). Desvia de água, de encosta íngreme e das outras peças; a linha final é suavizada.
 *
 * Depois, as vias (`TRAIL_VIAS`): trilhas de caçador que passam por onde a medida do que se vê ainda cega, escolhidas
 * por `tools/trilhas.ts`. Uma rede do farol a cada miúdo e travessias orla a orla foram medidas e rendiam ~3 pontos
 * por 100 m contra ~13 das vias, então ficou só a trilha de borda de cada farol (todo farol é um marco em mata densa).
 */
import { FIELD_EDGE, FIELD_N, FIELD_STEP, field, sample } from "./field";
import { FIND_CLEAR, finds } from "./finds";
import { HALF, ROADS, type Pt } from "./layout";
import { MINOR_BESIDE_TRAIL, minors } from "./minor";
import { FOREST_DENSE, type Sign } from "./signReach";
import { WAYMARKS } from "./sites";

export type TrailPt = { x: number; z: number };
export type Trail = {
  /** de que alvo a trilha parte (a ponta de dentro é o alvo, a de fora é a borda, a estrada ou outra trilha) */
  target: TrailPt & { kind: "miudo" | "marco" | "via"; id: number };
  /**
   * "borda": do alvo à orla, estrada ou outra trilha (os marcos de farol incluídos: é a trilha que chega ao farol);
   * "via": de um ponto de passagem (`TRAIL_VIAS`) à rede, por onde a medida do que se vê ainda cega.
   */
  role: "borda" | "via";
  /** polilinha do alvo (primeiro ponto, exatamente nele) até a ponta de fora */
  pts: TrailPt[];
  /** índice da trilha em que ela emenda, ou -1 se acaba na borda da mata ou na estrada */
  joins: number;
};

/** Chão aberto: máscara de mata até aqui (bem fora do que o sinal chama de mata densa). */
export const TRAIL_OPEN = 0.35;
/** Estrada: a trilha pode acabar encostada nela (m do eixo). */
const ROAD_NEAR = 2;
/** Encosta que a trilha aceita entre dois nós (tangente): acima disso é parede. */
const MAX_SLOPE = 1.05;
/** Folga (m) da água, de peça de achado e de outro alvo. */
const WATER_CLEAR = 1.5;
const KEEP_MINOR = 3.2;
const KEEP_FIND = FIND_CLEAR;
/** O planejador de vias conta como coberto o ponto a até isto do eixo (o sinal da trilha vale 8 m: folga pro desvio da suavização). */
const COVER = 7;
/** De quantos em quantos metros o planejador fixa um ponto de passagem, e a que distância dele a busca dá o ponto por alcançado. */
const WAYPOINT_EVERY = 20;
const WAYPOINT_NEAR = 2.5;
/** Quanto cada ponto cego por perto barateia o nó pro planejador (soma, e o custo cai pela razão 1/(1+soma)). */
const SEEK = 0.25;
/** O menos de pontos cegos novos que uma via tem de cobrir pra valer a pena. */
const MIN_GAIN = 1;

/** Meia largura (m) do miolo da trilha (o filtro o desenha em papel: `TRAIL_BAND` em `render/obra.ts`). */
export const TRAIL_HALF = 0.6;
/** Raio (m) em que o índice de `trailDist` guarda cada trecho: além disto a distância pode sair `Infinity`. */
export const TRAIL_FADE = 1.9;
/** Distância (m) do eixo em que o espalhador não põe árvore, moita nem pedra. */
export const TRAIL_CLEAR = 2.2;

const N = FIELD_N;
const nodeX = (i: number): number => -FIELD_EDGE + i * FIELD_STEP;
const idxOf = (v: number): number => Math.min(N - 1, Math.max(0, Math.round((v + FIELD_EDGE) / FIELD_STEP)));

/** Fila de prioridade mínima (heap binário) de (custo, nó). */
class Heap {
  private cost: number[] = [];
  private node: number[] = [];
  get size(): number {
    return this.cost.length;
  }
  push(c: number, k: number): void {
    let i = this.cost.length;
    this.cost.push(c);
    this.node.push(k);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.cost[p] <= c) break;
      this.cost[i] = this.cost[p];
      this.node[i] = this.node[p];
      i = p;
    }
    this.cost[i] = c;
    this.node[i] = k;
  }
  pop(): { c: number; k: number } {
    const c0 = this.cost[0];
    const k0 = this.node[0];
    const c = this.cost.pop() as number;
    const k = this.node.pop() as number;
    const n = this.cost.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let l = 2 * i + 1;
        if (l >= n) break;
        if (l + 1 < n && this.cost[l + 1] < this.cost[l]) l++;
        if (this.cost[l] >= c) break;
        this.cost[i] = this.cost[l];
        this.node[i] = this.node[l];
        i = l;
      }
      this.cost[i] = c;
      this.node[i] = k;
    }
    return { c: c0, k: k0 };
  }
}

type Target = TrailPt & { kind: "miudo" | "marco" | "via"; id: number };

/** Os alvos: miúdo e marco dentro de mata densa. */
function targets(): Target[] {
  const out: Target[] = [];
  const f = field().forest;
  // jirau, árvore oca e ossada moram ao pé de uma trilha que já existe (`MINOR_BESIDE_TRAIL`): não pedem trilha de borda
  for (const m of minors()) if (!MINOR_BESIDE_TRAIL.has(m.kind) && sample(f, m.x, m.z) > FOREST_DENSE) out.push({ x: m.x, z: m.z, kind: "miudo", id: m.id });
  WAYMARKS.forEach((m, i) => {
    if (sample(f, m.x, m.z) > FOREST_DENSE) out.push({ x: m.x, z: m.z, kind: "marco", id: i });
  });
  return out;
}

/** Chaikin: corta os cantos duas vezes (as pontas ficam onde estão). */
function smooth(pts: TrailPt[]): TrailPt[] {
  let p = pts;
  for (let it = 0; it < 2; it++) {
    if (p.length < 3) break;
    const q: TrailPt[] = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i];
      const b = p[i + 1];
      q.push({ x: 0.75 * a.x + 0.25 * b.x, z: 0.75 * a.z + 0.25 * b.z }, { x: 0.25 * a.x + 0.75 * b.x, z: 0.25 * a.z + 0.75 * b.z });
    }
    q.push(p[p.length - 1]);
    p = q;
  }
  return p;
}

function build(vias: readonly (readonly TrailPt[])[], plan?: { blind: readonly TrailPt[]; meters: number }): { trails: Trail[]; chosen: TrailPt[][] } {
  const f = field();
  const keep = new Uint8Array(N * N);
  const markKeep = (x: number, z: number, r: number): void => {
    const i0 = idxOf(x - r);
    const i1 = idxOf(x + r);
    const j0 = idxOf(z - r);
    const j1 = idxOf(z + r);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (Math.hypot(nodeX(i) - x, nodeX(j) - z) <= r) keep[j * N + i] = 1;
  };
  for (const m of minors()) markKeep(m.x, m.z, KEEP_MINOR);
  for (const m of WAYMARKS) markKeep(m.x, m.z, KEEP_MINOR + 2.5);
  for (const fd of finds()) markKeep(fd.x, fd.z, KEEP_FIND);

  const ok = (k: number): boolean => {
    const i = k % N;
    const j = (k - i) / N;
    return f.water[k] >= WATER_CLEAR && f.place[k] > 1 && Math.abs(nodeX(i)) <= HALF - 8 && Math.abs(nodeX(j)) <= HALF - 8;
  };
  const open = (k: number): boolean => f.forest[k] <= TRAIL_OPEN || (f.road[k] <= ROAD_NEAR && ok(k));
  const onTrail = new Int32Array(N * N).fill(-1); // índice da trilha que passa perto do nó

  const dist = new Float64Array(N * N); // double: com float32 o custo arredondado pra cima voltava a ser "melhor" e a busca não acabava
  const stamp = new Int32Array(N * N);
  const parent = new Int32Array(N * N);
  let gen = 0;

  // os mais perto da borda primeiro: os de dentro emendam nas trilhas deles
  const all = targets();
  const openCells: TrailPt[] = [];
  for (let j = 0; j < N; j += 4) for (let i = 0; i < N; i += 4) if (f.forest[j * N + i] <= TRAIL_OPEN) openCells.push({ x: nodeX(i), z: nodeX(j) });
  const edge = (t: TrailPt): number => {
    let d = Infinity;
    for (const o of openCells) d = Math.min(d, Math.hypot(o.x - t.x, o.z - t.z));
    return d;
  };
  const order = all.map((t) => ({ t, d: edge(t) })).sort((a, b) => a.d - b.d || a.t.x - b.t.x || a.t.z - b.t.z);

  /** Busca de custo mínimo de `t` até o primeiro nó que `isGoal` aceita; os nós da trilha própria custam menos se `cheap`. */
  const route = (t: TrailPt, isGoal: (k: number) => boolean, bonus: Float32Array | null = null): { cells: TrailPt[]; goal: number } | null => {
    const start = idxOf(t.z) * N + idxOf(t.x);
    gen++;
    const heap = new Heap();
    dist[start] = 0;
    stamp[start] = gen;
    parent[start] = -1;
    heap.push(0, start);
    let goal = -1;
    while (heap.size > 0) {
      const { c, k } = heap.pop();
      if (c > dist[k]) continue;
      if (k !== start && isGoal(k)) {
        goal = k;
        break;
      }
      const i = k % N;
      const j = (k - i) / N;
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          const ni = i + di;
          const nj = j + dj;
          if ((di === 0 && dj === 0) || ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
          const n = nj * N + ni;
          if (!ok(n)) continue;
          // peça de outro alvo, de achado: desvia, a não ser perto do próprio alvo
          if (keep[n] && Math.hypot(nodeX(ni) - t.x, nodeX(nj) - t.z) > 4) continue;
          const len = FIELD_STEP * (di !== 0 && dj !== 0 ? Math.SQRT2 : 1);
          const slope = Math.abs(f.height[n] - f.height[k]) / len;
          if (slope > MAX_SLOPE) continue;
          const nc = c + (len * (1 + 3 * slope)) / (bonus ? 1 + bonus[n] : 1);
          if (stamp[n] !== gen || nc < dist[n]) {
            stamp[n] = gen;
            dist[n] = nc;
            parent[n] = k;
            heap.push(nc, n);
          }
        }
      }
    }
    if (goal < 0) return null;
    const cells: TrailPt[] = [];
    for (let k = goal; k >= 0; k = parent[k]) cells.push({ x: nodeX(k % N), z: nodeX((k - (k % N)) / N) });
    cells.reverse(); // do alvo pra fora
    return { cells, goal };
  };

  const trails: Trail[] = [];
  /** Guarda a trilha e marca em `onTrail` os nós a até 1,5 m do eixo. */
  const commit = (t: Target, role: Trail["role"], cells: TrailPt[], joins: number): number => {
    const raw: TrailPt[] = [{ x: t.x, z: t.z }, ...cells.slice(1)];
    const pts = smooth(raw);
    const id = trails.length;
    trails.push({ target: t, role, pts, joins });
    for (const p of pts) {
      const i0 = idxOf(p.x - 1.5);
      const i1 = idxOf(p.x + 1.5);
      const j0 = idxOf(p.z - 1.5);
      const j1 = idxOf(p.z + 1.5);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (onTrail[j * N + i] < 0 && Math.hypot(nodeX(i) - p.x, nodeX(j) - p.z) <= 1.5) onTrail[j * N + i] = id;
    }
    return id;
  };

  // 1. do alvo à orla, à estrada ou a uma trilha
  for (const { t } of order) {
    const r = route(t, (k) => open(k) || onTrail[k] >= 0);
    if (!r) continue; // alvo sem caminho (cercado de água ou de parede): fica sem trilha
    commit(t, "borda", r.cells, onTrail[r.goal]);
  }

  // 2. vias: trilhas de caçador que passam por onde a medida ainda cega. Cada uma é uma fila de pontos (o primeiro é
  // o alvo); entre dois pontos a busca é a mesma de sempre, e do último segue até a orla ou a rede
  const addVia = (chain: readonly TrailPt[], n: number): number => {
    const cells: TrailPt[] = [];
    let at: TrailPt = chain[0];
    for (let w = 1; w <= chain.length; w++) {
      const next = chain[w];
      const r = next
        ? route(at, (k) => Math.hypot(nodeX(k % N) - next.x, nodeX((k - (k % N)) / N) - next.z) <= WAYPOINT_NEAR)
        : route(at, (k) => open(k) || onTrail[k] >= 0);
      if (!r) return -1;
      cells.push(...(cells.length === 0 ? r.cells : r.cells.slice(1)));
      at = r.cells[r.cells.length - 1];
      if (!next) return commit({ x: chain[0].x, z: chain[0].z, kind: "via", id: n }, "via", cells, onTrail[r.goal]);
    }
    return -1;
  };
  vias.forEach((v, n) => addVia(v, n));
  const chosen: TrailPt[][] = [];
  if (plan) {
    // guloso: o ponto cego cuja trilha até a rede cobre mais pontos cegos por metro; até gastar `plan.meters`
    let left = plan.blind.filter((p) => !trails.some((t) => nearPath(p, t.pts, COVER)));
    let spent = 0;
    // cada nó custa menos quanto mais ponto cego há por perto: a trilha procura o vazio em vez de ir reta à rede
    const bonus = new Float32Array(N * N);
    const refresh = (): void => {
      bonus.fill(0);
      for (const p of left) {
        const i0 = idxOf(p.x - COVER);
        const i1 = idxOf(p.x + COVER);
        const j0 = idxOf(p.z - COVER);
        const j1 = idxOf(p.z + COVER);
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (Math.hypot(nodeX(i) - p.x, nodeX(j) - p.z) <= COVER) bonus[j * N + i] += SEEK;
      }
    };
    while (spent < plan.meters && left.length > 0) {
      refresh();
      let best: { chain: TrailPt[]; len: number; gain: number } | null = null;
      for (const v of left) {
        if (!ok(idxOf(v.z) * N + idxOf(v.x))) continue;
        const r = route(v, (k) => open(k) || onTrail[k] >= 0, bonus);
        if (!r) continue;
        const len = pathLen(r.cells);
        const gain = left.reduce((a, p) => a + (nearPath(p, r.cells, COVER) ? 1 : 0), 0);
        if (spent + len <= plan.meters && gain >= MIN_GAIN && (!best || gain / (len + 12) > best.gain / (best.len + 12))) best = { chain: waypoints(r.cells), len, gain };
      }
      if (!best) break;
      const id = addVia(best.chain, vias.length + chosen.length);
      if (id < 0) break;
      chosen.push(best.chain);
      spent += pathLen(trails[id].pts);
      left = left.filter((p) => !nearPath(p, trails[id].pts, COVER));
    }
  }
  return { trails, chosen };
}

/** Os pontos de passagem de um caminho: o início e um a cada `WAYPOINT_EVERY` m, sem o fim (que cai na rede). */
function waypoints(cells: readonly TrailPt[]): TrailPt[] {
  const out: TrailPt[] = [{ x: Math.round(cells[0].x), z: Math.round(cells[0].z) }];
  let acc = 0;
  for (let i = 1; i < cells.length - 1; i++) {
    acc += Math.hypot(cells[i].x - cells[i - 1].x, cells[i].z - cells[i - 1].z);
    if (acc >= WAYPOINT_EVERY) {
      out.push({ x: Math.round(cells[i].x / FIELD_STEP) * FIELD_STEP, z: Math.round(cells[i].z / FIELD_STEP) * FIELD_STEP });
      acc = 0;
    }
  }
  return out;
}

const pathLen = (pts: readonly TrailPt[]): number => {
  let m = 0;
  for (let i = 1; i < pts.length; i++) m += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  return m;
};

/** O ponto está a até `r` m de algum segmento da polilinha? */
function nearPath(p: TrailPt, pts: readonly TrailPt[], r: number): boolean {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len2 = dx * dx + dz * dz;
    const u = len2 > 0 ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2)) : 0;
    if (Math.hypot(p.x - (a.x + u * dx), p.z - (a.z + u * dz)) <= r) return true;
  }
  return false;
}

/**
 * Pontos de passagem das trilhas (x, z), achados por `planTrailVias` (`tools/trilhas.ts`) sobre os pontos que a
 * medida do que se vê (`density.ts`) ainda deixa sem nada à vista dentro da mata: cada um puxa uma trilha até a
 * rede. Dados fixos, como os miúdos: a trilha não lê a medida.
 */
export const TRAIL_VIAS: readonly (readonly TrailPt[])[] = [
  [{ x: -230, z: 190 }],
  [{ x: -110, z: -80 }],
  [{ x: 30, z: 250 }],
  [{ x: -120, z: -90 }],
  [{ x: -20, z: 80 }],
  [{ x: 30, z: 260 }],
  [{ x: 150, z: -60 }],
  [{ x: -260, z: 190 }],
  [{ x: -150, z: -30 }, { x: -130, z: -26 }],
  [{ x: 70, z: 270 }, { x: 50, z: 270 }],
  [{ x: 160, z: -10 }, { x: 162, z: 8 }],
  [{ x: -60, z: -260 }],
  [{ x: -220, z: -270 }, { x: -200, z: -266 }],
  [{ x: -200, z: -210 }, { x: -212, z: -194 }],
  [{ x: -170, z: -40 }, { x: -154, z: -30 }],
  [{ x: 180, z: -20 }, { x: 162, z: -12 }],
  [{ x: 200, z: -240 }],
  [{ x: 210, z: -10 }, { x: 226, z: 2 }],
  [{ x: -220, z: -250 }, { x: -206, z: -264 }],
  [{ x: -200, z: -20 }, { x: -212, z: -4 }],
  [{ x: 190, z: -10 }],
  [{ x: -80, z: 110 }, { x: -96, z: 122 }],
  [{ x: -70, z: 90 }, { x: -80, z: 106 }],
  [{ x: -60, z: 70 }, { x: -66, z: 88 }],
  [{ x: -130, z: -100 }],
  [{ x: 240, z: -90 }, { x: 244, z: -110 }],
  [{ x: -30, z: -170 }],
  [{ x: 150, z: -20 }],
  [{ x: 140, z: -10 }],
  [{ x: 140, z: -30 }],
  [{ x: -60, z: -180 }, { x: -68, z: -198 }],
  [{ x: -10, z: -150 }, { x: 10, z: -152 }],
  [{ x: -50, z: 60 }],
  [{ x: -40, z: -240 }],
  [{ x: -20, z: -140 }],
  [{ x: -20, z: -160 }],
  [{ x: 250, z: -80 }],
  [{ x: 230, z: -80 }],
  [{ x: 240, z: -70 }],
  [{ x: 220, z: -90 }],
  [{ x: -270, z: -140 }],
  [{ x: -30, z: -250 }],
  [{ x: 280, z: -60 }, { x: 276, z: -40 }],
  [{ x: -220, z: -200 }],
  [{ x: -200, z: -220 }],
  [{ x: -130, z: -210 }],
  [{ x: -130, z: -200 }],
  [{ x: -10, z: 70 }],
  [{ x: 20, z: -140 }],
  [{ x: 30, z: 240 }],
  [{ x: 60, z: -170 }],
  [{ x: 70, z: 280 }, { x: 50, z: 280 }],
  [{ x: -40, z: 20 }, { x: -34, z: 0 }],
  [{ x: -50, z: 30 }],
  [{ x: 80, z: 260 }],
  [{ x: 30, z: -180 }],
  [{ x: 20, z: -190 }],
  [{ x: 10, z: -180 }],
  [{ x: -280, z: 210 }, { x: -270, z: 226 }],
  [{ x: -280, z: 180 }],
  [{ x: -80, z: -80 }],
  [{ x: -80, z: -70 }],
  [{ x: 60, z: -260 }],
  [{ x: 140, z: -70 }],
  [{ x: -130, z: -40 }],
  [{ x: -230, z: 210 }],
  [{ x: -40, z: -190 }],
  [{ x: 170, z: -60 }],
  [{ x: 180, z: 10 }],
  [{ x: -290, z: -170 }],
  [{ x: -60, z: -50 }],
  [{ x: 20, z: 240 }],
  [{ x: 110, z: -280 }],
  [{ x: 150, z: -290 }],
  [{ x: 160, z: 120 }],
  [{ x: -190, z: -40 }],
  [{ x: -130, z: -110 }],
  [{ x: -120, z: -100 }],
  [{ x: -110, z: -110 }],
  [{ x: -110, z: -90 }],
  [{ x: -60, z: -250 }],
  [{ x: -60, z: 90 }],
  [{ x: -50, z: 70 }],
  [{ x: -20, z: -150 }],
  [{ x: -10, z: -140 }],
  [{ x: 30, z: -190 }],
  [{ x: 140, z: -80 }],
  [{ x: 140, z: -20 }],
  [{ x: 150, z: -10 }],
  [{ x: 220, z: -10 }],
  [{ x: 220, z: 40 }],
  [{ x: -30, z: -260 }],
  [{ x: 20, z: -150 }],
  [{ x: 40, z: 240 }],
  [{ x: 170, z: 20 }],
  [{ x: 170, z: 120 }],
  [{ x: 240, z: -10 }],
  [{ x: -80, z: 250 }, { x: -62, z: 240 }],
  [{ x: -80, z: 240 }],
  [{ x: -70, z: 250 }],
  [{ x: -140, z: -90 }],
  [{ x: 130, z: -70 }],
  [{ x: 260, z: 170 }, { x: 260, z: 150 }],
  [{ x: 230, z: -10 }],
  [{ x: -250, z: 200 }],
  [{ x: -210, z: 30 }],
];

/** O planejador: dados os pontos cegos, escolhe vias (até `meters` m de trilha nova). Só ferramenta e teste. */
export function planTrailVias(blind: readonly TrailPt[], meters: number): TrailPt[][] {
  return build([], { blind, meters }).chosen;
}

let cache: Trail[] | null = null;
/** Todas as trilhas, sempre as mesmas. */
export function trails(): Trail[] {
  if (!cache) cache = build(TRAIL_VIAS).trails;
  return cache;
}

/** Metros de trilha (soma das polilinhas). */
export function trailMeters(list: readonly Trail[] = trails()): number {
  let m = 0;
  for (const t of list) for (let i = 1; i < t.pts.length; i++) m += Math.hypot(t.pts[i].x - t.pts[i - 1].x, t.pts[i].z - t.pts[i - 1].z);
  return m;
}

// ---- consulta barata -------------------------------------------------------------------------

const CELL = 8;
type Index = { cells: Map<number, number[]>; segs: number[]; near: Uint8Array };
let index: Index | null = null;
const key = (cx: number, cz: number): number => (cx + 4096) * 8192 + (cz + 4096);

function ensureIndex(): Index {
  if (index) return index;
  const cells = new Map<number, number[]>();
  const segs: number[] = [];
  const near = new Uint8Array(N * N); // 1 onde há trilha a menos de ~6 m: o resto nem chega às contas
  for (const t of trails()) {
    for (let i = 1; i < t.pts.length; i++) {
      const a = t.pts[i - 1];
      const b = t.pts[i];
      const s = segs.length / 4;
      segs.push(a.x, a.z, b.x, b.z);
      const x0 = Math.floor((Math.min(a.x, b.x) - TRAIL_FADE) / CELL);
      const x1 = Math.floor((Math.max(a.x, b.x) + TRAIL_FADE) / CELL);
      const z0 = Math.floor((Math.min(a.z, b.z) - TRAIL_FADE) / CELL);
      const z1 = Math.floor((Math.max(a.z, b.z) + TRAIL_FADE) / CELL);
      for (let cx = x0; cx <= x1; cx++) {
        for (let cz = z0; cz <= z1; cz++) {
          const kk = key(cx, cz);
          const l = cells.get(kk);
          if (l) l.push(s);
          else cells.set(kk, [s]);
        }
      }
      const ci0 = idxOf(Math.min(a.x, b.x) - 6);
      const ci1 = idxOf(Math.max(a.x, b.x) + 6);
      const cj0 = idxOf(Math.min(a.z, b.z) - 6);
      const cj1 = idxOf(Math.max(a.z, b.z) + 6);
      for (let j = cj0; j <= cj1; j++) for (let ii = ci0; ii <= ci1; ii++) near[j * N + ii] = 1;
    }
  }
  index = { cells, segs, near };
  return index;
}

/** Distância (m) do ponto ao eixo da trilha mais perto; `Infinity` se não há uma a menos de ~`TRAIL_CLEAR`. */
export function trailDist(x: number, z: number): number {
  const ix = ensureIndex();
  if (ix.near[idxOf(z) * N + idxOf(x)] === 0) return Infinity;
  const l = ix.cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
  if (!l) return Infinity;
  let best = Infinity;
  for (const s of l) {
    const ax = ix.segs[s * 4];
    const az = ix.segs[s * 4 + 1];
    const bx = ix.segs[s * 4 + 2];
    const bz = ix.segs[s * 4 + 3];
    const dx = bx - ax;
    const dz = bz - az;
    const len2 = dx * dx + dz * dz;
    const u = len2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / len2)) : 0;
    best = Math.min(best, Math.hypot(x - (ax + u * dx), z - (az + u * dz)));
  }
  return best;
}

/**
 * A trilha como sinal fixo da medida do que se vê: pontos a cada `spacing` m do eixo, ao nível do chão (`top` 0),
 * visíveis a até `TRAIL_SEE` m. A mata no caminho conta como pros outros (um raio a ≤ 8 m cabe nos 12 m).
 */
export const TRAIL_SEE = 8;
export function trailSigns(spacing = 3): Sign[] {
  const out: Sign[] = [];
  for (const t of trails()) {
    let carry = 0;
    for (let i = 1; i < t.pts.length; i++) {
      const a = t.pts[i - 1];
      const b = t.pts[i];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      let s = carry;
      for (; s < len; s += spacing) out.push({ x: a.x + ((b.x - a.x) * s) / len, z: a.z + ((b.z - a.z) * s) / len, top: 0, range: TRAIL_SEE, type: "trilha" });
      carry = s - len;
    }
  }
  return out;
}

// ---- campo de distância pro desenho ------------------------------------------------------------

/** Passo (m) e alcance (m) do campo de distância da trilha: além de `TRAIL_FIELD.reach` o campo vale 0. */
export const TRAIL_FIELD = { step: 0.5, reach: 4 } as const;
/** `road`: 255 onde a linha mais perto é ESTRADA (o filtro a desenha mais longe que a trilha pisada), 0 onde é trilha. */
export type TrailField = { data: Uint8Array; road: Uint8Array; n: number; min: number; step: number; reach: number };
let fieldCache: TrailField | null = null;

/**
 * A trilha como campo de distância numa grade (`n` × `n`, do canto `min`, um texel a cada `step` m): cada texel
 * guarda `255 · (1 − d / reach)`, com `d` a distância ao eixo mais perto. É o que o filtro lê pra desenhar a
 * trilha (`TRAIL_BAND` em `render/obra.ts`): o tom do chão não muda mais.
 */
export function trailField(): TrailField {
  if (fieldCache) return fieldCache;
  fieldCache = buildField(trails().map((t) => ({ pts: t.pts, inset: 0 })));
  return fieldCache;
}

/**
 * Meia largura (m) com que a ESTRADA entra no campo que o filtro desenha. O tom do chão dela (mais claro que o
 * capim) some na curva dura do dia: estrada e campina eram o mesmo papel, e o cruzamento não se via (três rodadas
 * de crítica). No campo ela é uma trilha larga: a distância guardada é a do eixo MENOS `ROAD_HALF − TRAIL_HALF`, e
 * o filtro, que risca a beira a `TRAIL_HALF` do "eixo", risca a beira de verdade da estrada sem saber de nada.
 */
export const ROAD_HALF = 2.2;
let pathCache: TrailField | null = null;
/** Trilhas pisadas e estradas num campo só: é este que o filtro lê (`trailField` segue só com as trilhas). */
export function pathField(): TrailField {
  if (pathCache) return pathCache;
  pathCache = buildField([...trails().map((t) => ({ pts: t.pts, inset: 0 })), ...ROADS.map((pts) => ({ pts, inset: ROAD_HALF - TRAIL_HALF }))]);
  return pathCache;
}

function buildField(lines: readonly { pts: readonly Pt[]; inset: number }[]): TrailField {
  const { step, reach } = TRAIL_FIELD;
  const n = Math.round((2 * HALF) / step) + 1;
  const best = new Float32Array(n * n).fill(reach);
  const road = new Uint8Array(n * n);
  const at = (v: number): number => Math.min(n - 1, Math.max(0, Math.round((v + HALF) / step)));
  for (const { pts, inset } of lines) {
    const pad = reach + inset;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len2 = dx * dx + dz * dz;
      const i0 = at(Math.min(a.x, b.x) - pad);
      const i1 = at(Math.max(a.x, b.x) + pad);
      const j0 = at(Math.min(a.z, b.z) - pad);
      const j1 = at(Math.max(a.z, b.z) + pad);
      for (let j = j0; j <= j1; j++) {
        const z = -HALF + j * step;
        for (let ii = i0; ii <= i1; ii++) {
          const x = -HALF + ii * step;
          const u = len2 > 0 ? Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / len2)) : 0;
          const d = Math.max(0, Math.hypot(x - (a.x + u * dx), z - (a.z + u * dz)) - inset);
          if (d < best[j * n + ii]) {
            best[j * n + ii] = d;
            road[j * n + ii] = inset > 0 ? 255 : 0;
          }
        }
      }
    }
  }
  const data = new Uint8Array(n * n);
  for (let k = 0; k < data.length; k++) data[k] = Math.round(255 * (1 - best[k] / reach));
  return { data, road, n, min: -HALF, step, reach };
}

/** Distância (m) lida do campo no texel mais perto do ponto (o filtro interpola; isto é pra teste e ferramenta). */
export function trailFieldDist(f: TrailField, x: number, z: number): number {
  const i = Math.min(f.n - 1, Math.max(0, Math.round((x - f.min) / f.step)));
  const j = Math.min(f.n - 1, Math.max(0, Math.round((z - f.min) / f.step)));
  return (1 - f.data[j * f.n + i] / 255) * f.reach;
}
