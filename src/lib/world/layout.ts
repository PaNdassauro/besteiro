/**
 * O mapa das Terras de Brumafria, feito à mão: lugares, estradas, rio e lago.
 * Norte é -z. O vale jogável é o quadrado [-HALF, HALF]²; além dele, só serra.
 */

export const HALF = 320;

export type PlaceId =
  | "vau"
  | "encruzilhada"
  | "pedras"
  | "forte"
  | "torre"
  | "lago"
  | "mina"
  | "pico"
  | "tumulo"
  | "acampamento"
  | "estrada";

export type Place = {
  id: PlaceId;
  name: string;
  x: number;
  z: number;
  /** Raio que o relevo aplaina e o mato evita. 0: só um ponto de referência. */
  r: number;
  /** Raio em que o lugar conta como descoberto. */
  discover: number;
};

export const PLACES: readonly Place[] = [
  { id: "estrada", name: "Estrada do Sul", x: 40, z: 290, r: 0, discover: 0 },
  { id: "vau", name: "Vau do Corvo", x: -55, z: 150, r: 46, discover: 52 },
  { id: "encruzilhada", name: "Encruzilhada", x: 10, z: 40, r: 9, discover: 18 },
  { id: "pedras", name: "Pedras de Pé", x: 75, z: -5, r: 15, discover: 26 },
  { id: "forte", name: "Forte Quebrado", x: 175, z: -110, r: 34, discover: 60 },
  { id: "torre", name: "Torre do Vigia", x: 250, z: 60, r: 14, discover: 40 },
  { id: "lago", name: "Lago Espelho", x: 140, z: 185, r: 0, discover: 70 },
  { id: "mina", name: "Mina Velha", x: 80, z: -222, r: 16, discover: 34 },
  { id: "pico", name: "Pico da Cinza", x: -170, z: -175, r: 42, discover: 60 },
  { id: "tumulo", name: "Túmulo de Ossofundo", x: -215, z: 60, r: 20, discover: 40 },
  { id: "acampamento", name: "Acampamento dos Caçadores", x: -150, z: 238, r: 16, discover: 32 },
];

export function place(id: PlaceId): Place {
  const p = PLACES.find((q) => q.id === id);
  if (!p) throw new Error(`lugar desconhecido: ${id}`);
  return p;
}

export type Pt = { x: number; z: number };

/**
 * Trilha do Pico da Cinza: espiral de uma volta e um quarto em volta do cume, do pé (onde a
 * estrada chega) até a borda da arena. O relevo sobe por ela numa rampa suave.
 */
export const TRAIL_TURNS = 1.25;
export function peakTrail(): Pt[] {
  const cx = -170;
  const cz = -175;
  const a0 = Math.atan2(-122 - cz, -128 - cx);
  const r0 = Math.hypot(-128 - cx, -122 - cz);
  const out: Pt[] = [];
  const n = 48;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = a0 + t * TRAIL_TURNS * Math.PI * 2;
    const r = r0 + (40 - r0) * t;
    out.push({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r });
  }
  return out;
}

/** Estradas de terra, como polilinhas. */
export const ROADS: readonly (readonly Pt[])[] = [
  // do sul até a vila
  [
    { x: 40, z: 330 },
    { x: 38, z: 260 },
    { x: 22, z: 200 },
    { x: -10, z: 170 },
    { x: -55, z: 150 },
  ],
  // da vila à encruzilhada (passa a ponte)
  [
    { x: -55, z: 150 },
    { x: -30, z: 105 },
    { x: -8, z: 70 },
    { x: 10, z: 40 },
  ],
  // encruzilhada → pedras → forte
  [
    { x: 10, z: 40 },
    { x: 75, z: -5 },
    { x: 125, z: -55 },
    { x: 175, z: -110 },
  ],
  // encruzilhada → mina
  [
    { x: 10, z: 40 },
    { x: 25, z: -60 },
    { x: 55, z: -150 },
    { x: 80, z: -222 },
  ],
  // encruzilhada → pé do pico (dali, a trilha)
  [
    { x: 10, z: 40 },
    { x: -40, z: -20 },
    { x: -100, z: -85 },
    { x: -128, z: -122 },
  ],
  peakTrail(),
  // vila → túmulo
  [
    { x: -55, z: 150 },
    { x: -120, z: 118 },
    { x: -175, z: 85 },
    { x: -215, z: 60 },
  ],
  // vila → acampamento
  [
    { x: -55, z: 150 },
    { x: -100, z: 200 },
    { x: -150, z: 238 },
  ],
  // encruzilhada → torre (passa perto do lago)
  [
    { x: 10, z: 40 },
    { x: 80, z: 75 },
    { x: 165, z: 72 },
    { x: 250, z: 60 },
  ],
];

/**
 * O rio desce do flanco do Pico da Cinza até o Lago Espelho. O nível d'água em cada ponto sai do
 * relevo (`terrain.ts`), sempre descendo.
 */
export const RIVER: readonly Pt[] = [
  { x: -262, z: -62 },
  { x: -185, z: -28 },
  { x: -100, z: 0 },
  { x: -55, z: 40 },
  { x: -10, z: 78 },
  { x: 40, z: 112 },
  { x: 95, z: 152 },
  { x: 140, z: 185 },
];

export const RIVER_W = 5; // meia largura da água
export const LAKE = { x: 140, z: 185, r: 52, y: 2.5 };

/** Distância de (x, z) ao segmento a-b, e o parâmetro t do ponto mais perto. */
export function segDist(x: number, z: number, a: Pt, b: Pt): { d: number; t: number } {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / l2));
  const ex = x - (a.x + dx * t);
  const ez = z - (a.z + dz * t);
  return { d: Math.sqrt(ex * ex + ez * ez), t };
}

/** Distância à polilinha mais perto (e, pro rio, o nível d'água ali). */
export function polyDist(x: number, z: number, line: readonly (Pt & { y?: number })[]): { d: number; y: number } {
  let best = Infinity;
  let y = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i];
    const b = line[i + 1];
    const s = segDist(x, z, a, b);
    if (s.d < best) {
      best = s.d;
      y = (a.y ?? 0) + ((b.y ?? 0) - (a.y ?? 0)) * s.t;
    }
  }
  return { d: best, y };
}

export function roadDist(x: number, z: number): number {
  let best = Infinity;
  for (const r of ROADS) best = Math.min(best, polyDist(x, z, r).d);
  return best;
}

/** Ponto onde dois segmentos se cruzam (ou null). */
export function segCross(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const r = { x: b.x - a.x, z: b.z - a.z };
  const s = { x: d.x - c.x, z: d.z - c.z };
  const den = r.x * s.z - r.z * s.x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * s.z - (c.z - a.z) * s.x) / den;
  const u = ((c.x - a.x) * r.z - (c.z - a.z) * r.x) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { x: a.x + r.x * t, z: a.z + r.z * t } : null;
}

/** Onde as estradas cruzam o rio (lá vão as pontes), com a direção da estrada. */
export function bridgeSpots(): { x: number; z: number; dirX: number; dirZ: number }[] {
  const out: { x: number; z: number; dirX: number; dirZ: number }[] = [];
  for (const road of ROADS) {
    for (let i = 0; i < road.length - 1; i++) {
      for (let k = 0; k < RIVER.length - 1; k++) {
        const p = segCross(road[i], road[i + 1], RIVER[k], RIVER[k + 1]);
        if (p) {
          const dx = road[i + 1].x - road[i].x;
          const dz = road[i + 1].z - road[i].z;
          const l = Math.hypot(dx, dz) || 1;
          out.push({ x: p.x, z: p.z, dirX: dx / l, dirZ: dz / l });
        }
      }
    }
  }
  return out;
}
