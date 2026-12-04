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
  /** Células guardam índices em `shapes` (não a forma): dá pra carimbar sem alocar nada. */
  private cells = new Map<number, number[]>();
  private shapes: Shape[] = [];
  /** Carimbo de geração por forma: evita repetir a que ocupa várias células na mesma consulta. */
  private seen: number[] = [];
  private gen = 0;
  /** Rascunho reutilizado: índices das formas da última consulta. */
  private scratch: number[] = [];
  private scratchLen = 0;
  /** Ponto de rascunho do `blocked` (cada forma testa uma cópia fresca). */
  private probe = { x: 0, z: 0 };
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
    const id = this.shapes.length;
    this.shapes.push(s);
    this.seen.push(0);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const k = this.key(cx, cz);
        let list = this.cells.get(k);
        if (!list) this.cells.set(k, (list = []));
        list.push(id);
      }
    }
    this.count++;
  }

  /** Enche `scratch` com as formas (sem repetir) que podem tocar o círculo; sem alocar por chamada. */
  private gather(x: number, z: number, r: number): void {
    const g = ++this.gen;
    this.scratchLen = 0;
    const cx1 = Math.floor((x + r) / CELL);
    const cz1 = Math.floor((z + r) / CELL);
    for (let cx = Math.floor((x - r) / CELL); cx <= cx1; cx++) {
      for (let cz = Math.floor((z - r) / CELL); cz <= cz1; cz++) {
        const list = this.cells.get(this.key(cx, cz));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const id = list[i];
          if (this.seen[id] === g) continue;
          this.seen[id] = g;
          this.scratch[this.scratchLen++] = id;
        }
      }
    }
  }

  /** Formas que podem tocar um círculo em (x, z) de raio r. Aloca o array: fora do caminho quente. */
  near(x: number, z: number, r: number): Shape[] {
    this.gather(x, z, r);
    const out: Shape[] = [];
    for (let i = 0; i < this.scratchLen; i++) out.push(this.shapes[this.scratch[i]]);
    return out;
  }

  /** Empurra o círculo (pos, r) pra fora de tudo que ele invade. Devolve se encostou. */
  resolve(pos: { x: number; z: number }, r: number): boolean {
    let hit = false;
    // duas voltas: sair de uma forma pode empurrar pra dentro da vizinha
    for (let pass = 0; pass < 2; pass++) {
      this.gather(pos.x, pos.z, r);
      for (let i = 0; i < this.scratchLen; i++) {
        const s = this.shapes[this.scratch[i]];
        if (s.kind === "circle") hit = pushCircle(pos, r, s) || hit;
        else hit = pushBox(pos, r, s) || hit;
      }
    }
    return hit;
  }

  /** Algo sólido toca o círculo? */
  blocked(x: number, z: number, r: number): boolean {
    this.gather(x, z, r);
    const p = this.probe;
    for (let i = 0; i < this.scratchLen; i++) {
      const s = this.shapes[this.scratch[i]];
      p.x = x;
      p.z = z;
      if (s.kind === "circle" ? pushCircle(p, r, s) : pushBox(p, r, s)) return true;
    }
    return false;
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
