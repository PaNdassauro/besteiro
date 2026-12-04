/**
 * Colisão no plano (x, z): círculos (troncos, pedras) e caixas giradas (casas, muros), numa grade
 * de células pra só testar o que está perto. Quem anda é um círculo; resolver empurra pra fora.
 */

export type Circle = { kind: "circle"; x: number; z: number; r: number };
/** Caixa girada: centro, meias medidas (antes de girar) e giro em torno de y. */
export type Box = { kind: "box"; x: number; z: number; hw: number; hd: number; rot: number };
export type Shape = Circle | Box;

/** Piso por onde se anda acima do chão (ponte, cais): caixa com o topo em `top`. */
export type Floor = { x: number; z: number; hw: number; hd: number; rot: number; top: number };

const CELL = 8;

export class ColliderGrid {
  private cells = new Map<number, Shape[]>();
  readonly floors: Floor[] = [];
  count = 0;

  private key(cx: number, cz: number): number {
    return (cx + 4096) * 8192 + (cz + 4096);
  }

  add(s: Shape): void {
    const ext = s.kind === "circle" ? s.r : Math.hypot(s.hw, s.hd);
    const x0 = Math.floor((s.x - ext) / CELL);
    const x1 = Math.floor((s.x + ext) / CELL);
    const z0 = Math.floor((s.z - ext) / CELL);
    const z1 = Math.floor((s.z + ext) / CELL);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const k = this.key(cx, cz);
        let list = this.cells.get(k);
        if (!list) this.cells.set(k, (list = []));
        list.push(s);
      }
    }
    this.count++;
  }

  /** Formas que podem tocar um círculo em (x, z) de raio r. */
  near(x: number, z: number, r: number): Shape[] {
    const out = new Set<Shape>();
    for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++) {
      for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++) {
        for (const s of this.cells.get(this.key(cx, cz)) ?? []) out.add(s);
      }
    }
    return [...out];
  }

  /** Empurra o círculo (pos, r) pra fora de tudo que ele invade. Devolve se encostou. */
  resolve(pos: { x: number; z: number }, r: number): boolean {
    let hit = false;
    // duas voltas: sair de uma forma pode empurrar pra dentro da vizinha
    for (let pass = 0; pass < 2; pass++) {
      for (const s of this.near(pos.x, pos.z, r)) {
        if (s.kind === "circle") hit = pushCircle(pos, r, s) || hit;
        else hit = pushBox(pos, r, s) || hit;
      }
    }
    return hit;
  }

  /** Algo sólido toca o círculo? */
  blocked(x: number, z: number, r: number): boolean {
    const p = { x, z };
    return this.near(x, z, r).some((s) => (s.kind === "circle" ? pushCircle({ ...p }, r, s) : pushBox({ ...p }, r, s)));
  }

  /** Topo do piso mais alto sob (x, z) que esteja ao alcance dos pés (até `footY + step`). */
  floorAt(x: number, z: number, footY: number, step = 0.7): number | null {
    let best: number | null = null;
    for (const f of this.floors) {
      const c = Math.cos(f.rot);
      const s = Math.sin(f.rot);
      const dx = x - f.x;
      const dz = z - f.z;
      const lx = dx * c - dz * s;
      const lz = dx * s + dz * c;
      if (Math.abs(lx) <= f.hw && Math.abs(lz) <= f.hd && f.top <= footY + step && (best === null || f.top > best)) {
        best = f.top;
      }
    }
    return best;
  }
}

function pushCircle(p: { x: number; z: number }, r: number, c: Circle): boolean {
  const dx = p.x - c.x;
  const dz = p.z - c.z;
  const d = Math.hypot(dx, dz);
  const min = r + c.r;
  if (d >= min) return false;
  if (d < 1e-6) {
    p.x = c.x + min;
    return true;
  }
  p.x = c.x + (dx / d) * min;
  p.z = c.z + (dz / d) * min;
  return true;
}

/**
 * Giro de mundo → local: o three gira um objeto por `rot` em torno de y com
 * x' = x cos + z sin, z' = -x sin + z cos; o inverso é o que vai aqui.
 */
function pushBox(p: { x: number; z: number }, r: number, b: Box): boolean {
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  const dx = p.x - b.x;
  const dz = p.z - b.z;
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const qx = Math.max(-b.hw, Math.min(b.hw, lx));
  const qz = Math.max(-b.hd, Math.min(b.hd, lz));
  let ox = lx - qx;
  let oz = lz - qz;
  let d = Math.hypot(ox, oz);
  if (d >= r) return false;
  if (d < 1e-6) {
    // centro dentro da caixa: sai pelo lado mais perto
    const ex = b.hw - Math.abs(lx);
    const ez = b.hd - Math.abs(lz);
    if (ex < ez) {
      ox = Math.sign(lx) || 1;
      oz = 0;
      d = -ex;
    } else {
      ox = 0;
      oz = Math.sign(lz) || 1;
      d = -ez;
    }
    const push = r - d;
    const nlx = lx + ox * push;
    const nlz = lz + oz * push;
    p.x = b.x + nlx * c + nlz * s;
    p.z = b.z - nlx * s + nlz * c;
    return true;
  }
  const k = r / d;
  const nlx = qx + ox * k;
  const nlz = qz + oz * k;
  p.x = b.x + nlx * c + nlz * s;
  p.z = b.z - nlx * s + nlz * c;
  return true;
}
