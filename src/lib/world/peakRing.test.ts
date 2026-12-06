import { describe, expect, it } from "vitest";
import { T } from "../tuning";
import { ColliderGrid } from "./collide";
import { groundAt, waterLevel } from "./field";
import { peakTrail, place } from "./layout";
import { CUME_PILLARS, LEAN_MAX, LINTEL_H, LOW_CREST, LOW_H, PORTAL_BACK, PORTAL_D, PORTAL_H, PORTAL_HALF, PORTAL_LEG_H, PORTAL_LINTEL_H, PORTAL_W, RING_ENTRANCE, RING_GAP, RING_LOOSE, RING_MAX_GAP, RING_MAX_SLOPE, RING_STONES, STONE_H, peakRing, ringShapes, type RingStone } from "./peakRing";
import { world } from "./world";

const r = peakRing();
const slope = (x: number, z: number): number => Math.hypot(groundAt(x + 1.5, z) - groundAt(x - 1.5, z), groundAt(x, z + 1.5) - groundAt(x, z - 1.5)) / 3;
const dist = (s: RingStone): number => Math.hypot(s.x - r.cx, s.z - r.cz);
/** Os quatro cantos da planta da pedra, em planta (o x local cai na tangente). */
const corners = (s: RingStone): { x: number; z: number }[] =>
  ([[1, 1], [1, -1], [-1, 1], [-1, -1]] as const).map(([u, w]) => ({
    x: s.x + u * s.w * 0.5 * Math.cos(s.yaw) + w * s.d * 0.5 * Math.sin(s.yaw),
    z: s.z - u * s.w * 0.5 * Math.sin(s.yaw) + w * s.d * 0.5 * Math.cos(s.yaw),
  }));
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/** Pontos da polilinha da trilha do pico, de `from` a `to` metros de trilha ANTES do fim, a cada `step` m (do mais longe ao fim). */
function trailSamples(from: number, to: number, step = 0.25): { x: number; z: number }[] {
  const t = peakTrail();
  const out: { x: number; z: number }[] = [];
  for (let d = from; d >= to - 1e-9; d -= step) {
    let left = d;
    for (let i = t.length - 1; i > 0; i--) {
      const a = t[i - 1];
      const b = t[i];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len >= left) {
        const f = left / len;
        out.push({ x: b.x + (a.x - b.x) * f, z: b.z + (a.z - b.z) * f });
        break;
      }
      left -= len;
    }
  }
  return out;
}
/** Colisor só com as pedras do anel (o que `ringShapes` entrega). */
const stonesOnly = (): ColliderGrid => {
  const g = new ColliderGrid();
  for (const sh of ringShapes()) g.add(sh);
  return g;
};
const portalStones = (): [RingStone, RingStone] => {
  const [a, b] = r.stones.filter((s) => s.portal);
  return [a, b];
};
/** Meia diagonal da planta de uma pedra: raio do círculo que a cobre. */
const halfDiag = (s: RingStone): number => Math.hypot(s.w, s.d) / 2;
/** Marcos do anel (tudo menos as pernas do portal), em ordem de ângulo a partir da entrada. */
const ringMarks = (): RingStone[] => r.stones.filter((s) => !s.portal).sort((a, b) => wrap(a.angle - r.portalAngle) - wrap(b.angle - r.portalAngle));
/**
 * O raio de visão de um ponto (olho) até um alvo, continuado até 1400 m, bate no relevo? Devolve se escapou pro céu.
 * Marcha de 0,5 m até 80 m, de 3 m até 300 m e de 10 m dali em diante.
 */
function escapesToSky(ex: number, ey: number, ez: number, tx: number, ty: number, tz: number): boolean {
  const dd = Math.hypot(tx - ex, tz - ez);
  const L = Math.hypot(dd, ty - ey);
  const [ux, uy, uz] = [(tx - ex) / L, (ty - ey) / L, (tz - ez) / L];
  for (let s = L; s < 1400; s += s < 80 ? 0.5 : s < 300 ? 3 : 10) if (ey + uy * s < groundAt(ex + ux * s, ez + uz * s)) return false;
  return true;
}

describe("a borda do cume (círculo de menires em volta da arena do dragão)", () => {
  it("o centro é o do Pico da Cinza, e o raio da regra é o da arena (`T.arenaR`)", () => {
    const p = place("pico");
    expect(r.cx).toBe(p.x);
    expect(r.cz).toBe(p.z);
    expect(r.arenaR).toBe(T.arenaR);
    expect(r.floor).toBeCloseTo(groundAt(p.x, p.z), 6);
  });

  it("são 16: 14 marcos do anel (altos e baixos) e 2 pernas do portal, sempre os mesmos", () => {
    expect(r.stones).toHaveLength(RING_STONES);
    expect(r.stones.filter((s) => s.portal)).toHaveLength(2);
    expect(r.stones.filter((s) => !s.portal)).toHaveLength(RING_LOOSE);
    expect(RING_STONES).toBeGreaterThanOrEqual(12);
    expect(RING_STONES).toBeLessThanOrEqual(16);
    expect(peakRing()).toBe(r);
  });

  // mudou: o portal saiu do anel (a trilha em espiral o mostrava de lado), então só os marcos ficam na faixa de raio do anel; a regra da arena vale pra todos
  it("nenhuma pedra invade o raio da regra: a face de dentro fica a pelo menos RING_GAP dele (e os marcos, no máximo 2,2 m além do raio de projeto)", () => {
    for (const [i, s] of r.stones.entries()) {
      const inner = Math.min(...corners(s).map((c) => Math.hypot(c.x - r.cx, c.z - r.cz)));
      expect(inner, `pedra ${i}: face de dentro`).toBeGreaterThanOrEqual(T.arenaR + RING_GAP - 0.5);
      if (!s.portal) {
        expect(dist(s), `pedra ${i}: raio`).toBeGreaterThanOrEqual(r.ringR - 1e-6);
        expect(dist(s), `pedra ${i}: raio`).toBeLessThanOrEqual(r.ringR + 2.2);
      }
      // inclinada só pra fora (o topo nunca invade a arena) e no máximo ~6° de lado; o portal e os marcos baixos ficam retos
      expect(s.lean).toBeGreaterThanOrEqual(0);
      expect(s.lean).toBeLessThanOrEqual(LEAN_MAX);
      expect(Math.abs(s.roll)).toBeLessThanOrEqual(LEAN_MAX);
      if (s.portal || s.low) expect([s.lean, s.roll], `pedra ${i}: reta`).toEqual([0, 0]);
    }
  });

  // mudou: a "boca" sem pedra do lado da chegada (~83° de borda sem marco, medido por Dário) acabou; agora nenhum vão passa de 40°
  it("nenhum vão da borda passa de 40° entre marcos vizinhos (visto do centro), e só UM vão tem a entrada, em portalAngle", () => {
    const marks = ringMarks();
    expect(marks).toHaveLength(RING_LOOSE);
    let entrance = 0;
    let widest = 0;
    for (let i = 0; i < marks.length; i++) {
      const a = marks[i];
      const b = marks[(i + 1) % marks.length];
      let gap = wrap(b.angle - a.angle);
      if (gap <= 0) gap += Math.PI * 2;
      widest = Math.max(widest, gap);
      expect((gap * 180) / Math.PI, `vão ${i} (graus)`).toBeLessThanOrEqual((RING_MAX_GAP * 180) / Math.PI);
      // o vão que contém portalAngle (um marco de cada lado dele) é a entrada
      if (wrap(a.angle - r.portalAngle) < 0 && wrap(b.angle - r.portalAngle) > 0) {
        entrance++;
        expect(gap, "a entrada é o vão de 2·RING_ENTRANCE").toBeCloseTo(2 * RING_ENTRANCE, 6);
      }
      // em metros: entre as faces ainda passa de 6 m de céu (com 14 marcos o passo é de 24,8° e a busca de chão manso tira até 5° de cada lado)
      expect(Math.hypot(a.x - b.x, a.z - b.z) - (a.w + b.w) / 2, `vão ${i} (m)`).toBeGreaterThanOrEqual(6);
    }
    expect(entrance, "um único vão de entrada em portalAngle").toBe(1);
    expect((widest * 180) / Math.PI, "o maior vão (graus)").toBeLessThanOrEqual(40);
  });

  it("onde o chão é íngreme demais (a rampa da trilha corta o círculo) o marco é BAIXO (rasa, sem inclinar, ao menos LOW_H sobre o próprio chão e LOW_CREST sobre o chão do cume); no resto, pedra alta", () => {
    const low = r.stones.filter((s) => s.low);
    expect(low.length, "há marcos baixos").toBeGreaterThanOrEqual(1);
    expect(low.length, "e são poucos").toBeLessThanOrEqual(4);
    expect(LOW_H).toBeLessThanOrEqual(1.2);
    for (const s of low) {
      expect(s.rise, "altura sobre o próprio chão").toBeGreaterThanOrEqual(LOW_H);
      expect(s.h, "topo acima do chão do cume").toBeGreaterThanOrEqual(LOW_CREST - 1e-9);
      expect(s.h, "e não passa muito disso (é marco baixo, não pilar): no máximo a altura de uma pedra alta").toBeLessThanOrEqual(STONE_H[0]);
      expect(s.top - s.ground).toBeCloseTo(s.rise, 9);
      // só do lado de quem chega (antes da entrada): é lá que a trilha corta a encosta
      expect(wrap(s.angle - r.portalAngle), "do lado da chegada").toBeLessThan(0);
      expect(slope(s.x, s.z)).toBeGreaterThan(0.7); // ao menos íngreme: onde dá pé, a pedra é alta
    }
    for (const s of r.stones.filter((q) => !q.low && !q.portal)) expect(slope(s.x, s.z), "alta em chão firme").toBeLessThanOrEqual(0.9);
    // as pedras altas que ladeiam a entrada ficam a ±RING_ENTRANCE, sem sacudida
    const flank = ringMarks().filter((s) => Math.abs(Math.abs(wrap(s.angle - r.portalAngle)) - RING_ENTRANCE) < 1e-9);
    expect(flank).toHaveLength(2);
    for (const s of flank) expect(s.low).toBe(false);
  });

  // mudou: o portal fica na trilha, longe do fim, onde o vão dá pro céu (no fim da trilha o fundo é ombro do cume e pilar: tinta)
  it("o portal atravessa a trilha: centro P a PORTAL_BACK m do fim, rumo da trilha como normal do vão, 6 a 7 m entre as faces", () => {
    const t = peakTrail();
    const end = t.at(-1);
    expect(end).toBeDefined();
    if (!end) return;
    // o rumo do fim da trilha visto do centro continua sendo `portalAngle` (a entrada do anel)
    expect(Math.abs(wrap(Math.atan2(end.z - r.cz, end.x - r.cx) - r.portalAngle))).toBeLessThan(1e-9);
    // P está na polilinha, a PORTAL_BACK m de trilha do fim
    const [first] = trailSamples(PORTAL_BACK, PORTAL_BACK);
    expect(Math.hypot(first.x - r.portal.x, first.z - r.portal.z)).toBeLessThan(1e-6);
    const [a, b] = portalStones();
    const tau = { x: Math.cos(r.portal.dir), z: Math.sin(r.portal.dir) };
    const sep = Math.hypot(b.x - a.x, b.z - a.z);
    expect(sep).toBeCloseTo(2 * PORTAL_HALF, 6);
    // o eixo entre as duas pernas é perpendicular ao rumo da trilha, e a trilha passa pelo meio (P a < 0,3 m do eixo)
    expect(Math.abs(((b.x - a.x) * tau.x + (b.z - a.z) * tau.z) / sep)).toBeLessThan(1e-9);
    const u = Math.max(0, Math.min(1, ((r.portal.x - a.x) * (b.x - a.x) + (r.portal.z - a.z) * (b.z - a.z)) / (sep * sep)));
    expect(Math.hypot(a.x + u * (b.x - a.x) - r.portal.x, a.z + u * (b.z - a.z) - r.portal.z)).toBeLessThan(0.3);
    // o vão entre as faces: 6 a 7 m, e as pernas mais finas que ele
    const gap = sep - PORTAL_W;
    expect(gap, "vão do portal").toBeGreaterThanOrEqual(6);
    expect(gap, "vão do portal").toBeLessThanOrEqual(7);
    expect(PORTAL_W, "perna mais fina que o vão").toBeLessThan(gap / 2);
    // o ângulo de cada uma é o real em torno do centro
    for (const s of [a, b]) expect(Math.abs(wrap(s.angle - Math.atan2(s.z - r.cz, s.x - r.cx)))).toBeLessThan(1e-12);
    // a largura da caixa corre ao longo do vão (n) e a profundidade ao longo da trilha: os cantos girados caem em n
    for (const s of [a, b]) {
      const [c1, c2, c3] = corners(s); // (u,w) = (1,1), (1,-1), (-1,1)
      expect(Math.abs((c3.x - c1.x) * tau.x + (c3.z - c1.z) * tau.z), "largura ⟂ trilha").toBeLessThan(1e-9);
      expect(Math.hypot(c3.x - c1.x, c3.z - c1.z)).toBeCloseTo(s.w, 9);
      expect(Math.abs((c2.x - c1.x) * -tau.z + (c2.z - c1.z) * tau.x), "profundidade ∥ trilha").toBeLessThan(1e-9);
      expect(Math.hypot(c2.x - c1.x, c2.z - c1.z)).toBeCloseTo(s.d, 9);
    }
    // as duas pernas chegam ao MESMO topo (o lintel assenta nas duas) e cada uma mostra pelo menos PORTAL_LEG_H acima do próprio chão
    expect(a.top).toBeCloseTo(b.top, 9);
    for (const s of [a, b]) {
      expect(s.rise, "perna sobre o próprio chão").toBeGreaterThanOrEqual(PORTAL_LEG_H - 1e-9);
      expect(s.rise, "perna sobre o próprio chão").toBeLessThanOrEqual(PORTAL_LEG_H + 2.5); // a perna de fora pisa mais baixo que a de dentro (o topo é o do chão mais alto)
      expect(s.h).toBeCloseTo(s.top - r.floor, 9);
    }
    // o lintel assenta no topo das pernas, liga as duas, passa do vão e tem uma espessura que se lê (a 44 m uma linha vale ~1,4 m)
    expect(r.lintel.x).toBeCloseTo(r.portal.x, 9);
    expect(r.lintel.z).toBeCloseTo(r.portal.z, 9);
    expect(r.lintel.y).toBeCloseTo(a.top, 9);
    expect(r.lintel.thick).toBe(PORTAL_LINTEL_H);
    expect(PORTAL_LINTEL_H).toBeGreaterThanOrEqual(2);
    expect(r.lintel.len).toBeGreaterThan(sep + PORTAL_W);
    expect(r.lintel.d).toBeGreaterThanOrEqual(PORTAL_D);
    expect(r.lintel.yaw).toBeCloseTo(a.yaw, 9);
    // e é a peça mais alta e larga do cume, depois dos pilares do sítio: maior que qualquer marco do anel
    for (const s of r.stones.filter((q) => !q.portal)) expect(s.rise).toBeLessThan(PORTAL_LEG_H);
  });

  // a trava do rasante do dragão: o rasante passa por cima de PORTAL_H + LINTEL_H (+ o corpo mais grosso) acima do chão do cume; quem mexe na altura livre dele lê esse teto
  it("o topo do portal (lintel incluso) fica abaixo do teto PORTAL_H + LINTEL_H acima do chão do cume, que o rasante do dragão respeita", () => {
    const top = r.lintel.y + r.lintel.thick - r.floor;
    expect(top, "topo do lintel acima do chão do cume").toBeLessThanOrEqual(PORTAL_H + LINTEL_H);
    // e nenhuma pedra do anel passa do teto
    for (const s of r.stones.filter((q) => !q.portal)) expect(s.h).toBeLessThanOrEqual(STONE_H[1]);
  });

  it("de frente pra quem sobe: de 15 a 45 m de trilha antes do portal, ele fica a menos de 40° do rumo de quem anda", () => {
    const pts = trailSamples(PORTAL_BACK + 45, PORTAL_BACK + 15);
    expect(pts.length).toBeGreaterThan(100);
    let worst = 0;
    for (const q of pts) {
      const ang = Math.abs(wrap(Math.atan2(r.portal.z - q.z, r.portal.x - q.x) - r.portal.dir));
      worst = Math.max(worst, ang);
    }
    expect((worst * 180) / Math.PI, "pior ângulo (graus)").toBeLessThan(40);
  });

  // a razão de o portal estar onde está: em print, no fim da trilha o vão era tinta (ombro do cume e pilares do sítio atrás dele)
  it("o vão é céu: de 20, 30 e 44 m de trilha antes do portal, mais de 70% da luz do vão chega ao céu (sem relevo nem pilar atrás), e no fim da trilha seria menos da metade", () => {
    const pillars = world().sites.filter((q) => q.kind === "pillar" && Math.hypot(q.x - r.cx, q.z - r.cz) < CUME_PILLARS.r + 6);
    const gapSky = (px: number, pz: number, dir: number, ground: number, back: number): number => {
      const [vp] = trailSamples(back, back);
      const ey = groundAt(vp.x, vp.z) + T.eyeH;
      const nx = -Math.sin(dir);
      const nz = Math.cos(dir);
      const half = (2 * PORTAL_HALF - PORTAL_W) / 2;
      let seen = 0;
      let total = 0;
      for (let k = -1; k <= 1; k += 0.5) {
        // do quarto de baixo (o fundo do vão, rente ao chão, sempre dá no chão logo atrás) até o lintel
        for (let v = 0.25; v <= 1.0001; v += 0.125) {
          const tx = px + nx * k * half;
          const tz = pz + nz * k * half;
          const ty = ground + v * PORTAL_LEG_H;
          total++;
          const dd = Math.hypot(tx - vp.x, tz - vp.z);
          const L = Math.hypot(dd, ty - ey);
          let blocked = false;
          for (const q of pillars) {
            for (let s = 0; s < L * 3 && !blocked; s += 0.5) {
              const f = s / L;
              if (Math.abs(vp.x + (tx - vp.x) * f - q.x) < q.w / 2 && Math.abs(vp.z + (tz - vp.z) * f - q.z) < q.w / 2 && ey + (ty - ey) * f < q.y + q.h) blocked = true;
            }
          }
          if (!blocked && escapesToSky(vp.x, ey, vp.z, tx, ty, tz)) seen++;
        }
      }
      return seen / total;
    };
    const [a, b] = portalStones();
    const ground = Math.max(a.ground, b.ground);
    for (const d of [20, 30, 44]) expect(gapSky(r.portal.x, r.portal.z, r.portal.dir, ground, PORTAL_BACK + d), `${d} m antes`).toBeGreaterThan(0.7);
    // o mesmo vão no fim da trilha (onde estava, a 2 m do fim): a vista de 20 e 44 m dá pra tinta
    const t = peakTrail();
    const last = t[t.length - 1];
    const prev = t[t.length - 2];
    const [e2] = trailSamples(2, 2);
    const dirEnd = Math.atan2(last.z - prev.z, last.x - prev.x);
    expect(gapSky(e2.x, e2.z, dirEnd, groundAt(e2.x, e2.z), 2 + 44), "vão no fim da trilha, a 44 m").toBeLessThan(0.5);
  });

  it("nenhuma em água nem em declive absurdo, e a encosta que sobra é só da rampa da trilha", () => {
    for (const [i, s] of r.stones.entries()) {
      expect(waterLevel(s.x, s.z), `pedra ${i}: água`).toBeNull();
      // (a perna de dentro do portal pisa no barranco da rampa da trilha, de ~57°: ela é reta e enterrada até o pé mais baixo, então vale até 1,8)
      expect(slope(s.x, s.z), `pedra ${i}: declive`).toBeLessThanOrEqual(s.portal ? 1.8 : RING_MAX_SLOPE);
    }
    // a imensa maioria pisa em chão manso
    expect(r.stones.filter((s) => slope(s.x, s.z) <= 0.3).length).toBeGreaterThanOrEqual(RING_STONES - 6);
  });

  it("não pisam no anel de pilares e braziers do sítio (`sites.ts`), e as constantes daqui (`CUME_PILLARS`) são as de lá", () => {
    const sites = world().sites.filter((q) => (q.kind === "pillar" || q.kind === "brazier") && Math.hypot(q.x - r.cx, q.z - r.cz) < CUME_PILLARS.r + 6);
    const pillars = sites.filter((q) => q.kind === "pillar");
    expect(pillars).toHaveLength(CUME_PILLARS.n);
    expect(sites.filter((q) => q.kind === "brazier")).toHaveLength(CUME_PILLARS.n / 2);
    for (const q of pillars) {
      expect(Math.hypot(q.x - r.cx, q.z - r.cz)).toBeCloseTo(CUME_PILLARS.r, 6);
      expect(q.w).toBe(CUME_PILLARS.half / Math.SQRT2 * 2);
    }
    for (const q of sites.filter((o) => o.kind === "brazier")) expect(Math.hypot(q.x - r.cx, q.z - r.cz)).toBeCloseTo(CUME_PILLARS.brazierR, 6);
    for (const [i, s] of r.stones.entries()) {
      if (s.portal) continue;
      for (const q of sites) {
        const reach = q.kind === "pillar" ? CUME_PILLARS.half : 0.6;
        expect(Math.hypot(s.x - q.x, s.z - q.z) - halfDiag(s) - reach, `pedra ${i} em ${q.kind}`).toBeGreaterThanOrEqual(0.7);
      }
    }
  });

  it("alturas e plantas variam (jitter semeado), e cada pedra alta se lê da régua do filtro: do centro à borda, 2 colunas de largura e 3 linhas de altura", () => {
    // (os marcos baixos, de ~1 m, são só marca no chão: a régua de 3 linhas vale pras pedras altas e pras pernas do portal)
    const loose = r.stones.filter((s) => !s.portal && !s.low);
    expect(new Set(loose.map((s) => s.h.toFixed(2))).size).toBeGreaterThan(7);
    expect(new Set(loose.map((s) => s.lean.toFixed(3))).size).toBeGreaterThan(7);
    // a d metros uma coluna vale ~0,016·d m e uma linha ~0,032·d m
    const d = T.arenaR + RING_GAP;
    for (const [i, s] of r.stones.entries()) {
      if (s.low) continue;
      expect(s.w / (0.016 * d), `pedra ${i}: colunas`).toBeGreaterThanOrEqual(2);
      expect(s.rise / (0.032 * d), `pedra ${i}: linhas`).toBeGreaterThanOrEqual(3);
    }
  });

  it("colidem como pedra no mundo, mas nunca dentro do raio da regra (o duelo não as sente)", () => {
    const shapes = ringShapes();
    expect(shapes).toHaveLength(RING_STONES);
    const w = world().colliders;
    for (const [i, s] of r.stones.entries()) expect(w.blocked(s.x, s.z, 0.4), `pedra ${i}`).toBe(true);
    const only = new ColliderGrid();
    for (const sh of shapes) only.add(sh);
    // dentro do raio da regra (com o corpo do besteiro de raio ~0,6 m) nada colide, em toda a volta
    for (let k = 0; k < 720; k++) {
      const a = (k / 720) * Math.PI * 2;
      expect(only.blocked(r.cx + Math.cos(a) * T.arenaR, r.cz + Math.sin(a) * T.arenaR, 0.6), `rumo ${k / 2}°`).toBe(false);
    }
  });

  // mudou: o portal fica longe do fim da trilha; a trilha atravessa o vão (6,2 m) e entra pelo vão do anel
  it("sem choque: a trilha (do portal ao fim) passa livre pelo vão do portal e pelo anel, e a entrada do anel também", () => {
    const only = stonesOnly();
    // um corpo de raio 0,6 m anda por TODA a polilinha, de 10 m antes do portal até o fim, sem bater
    const walk = trailSamples(PORTAL_BACK + 10, 0, 0.1);
    expect(walk.length).toBeGreaterThan(1000);
    for (const q of walk) expect(only.blocked(q.x, q.z, 0.6), `trilha em (${q.x.toFixed(1)}, ${q.z.toFixed(1)})`).toBe(false);
    // e do fim da trilha, em linha reta, até 2 m dentro do raio da arena (a entrada do anel)
    const end = peakTrail().at(-1);
    expect(end).toBeDefined();
    if (!end) return;
    const target = { x: r.cx + Math.cos(r.portalAngle) * (r.arenaR - 2), z: r.cz + Math.sin(r.portalAngle) * (r.arenaR - 2) };
    const len = Math.hypot(target.x - end.x, target.z - end.z);
    for (let d = 0; d <= len; d += 0.1) {
      const f = d / len;
      const x = end.x + (target.x - end.x) * f;
      const z = end.z + (target.z - end.z) * f;
      expect(only.blocked(x, z, 0.6), `entrada em (${x.toFixed(1)}, ${z.toFixed(1)})`).toBe(false);
    }
    // a trava não é decorativa: um corpo mais largo que o vão (6,2 m) não passa pelo portal
    expect(only.blocked(r.portal.x, r.portal.z, 3.6)).toBe(true);
  });

  it("nenhum marco alto tapa o portal de quem sobe a trilha (de 12 a 45 m antes dele): a linha de vista passa a mais de 3 m do centro de todos", () => {
    const loose = r.stones.filter((s) => !s.portal);
    const t = peakTrail();
    let seen = 0;
    for (const p of t) {
      const d = Math.hypot(p.x - r.portal.x, p.z - r.portal.z);
      if (d < 12 || d > 45) continue;
      // só o trecho de chegada (o ponto vem ANTES do portal no sentido da subida)
      if ((r.portal.x - p.x) * Math.cos(r.portal.dir) + (r.portal.z - p.z) * Math.sin(r.portal.dir) <= 0) continue;
      seen++;
      for (const s of loose) {
        const dx = r.portal.x - p.x;
        const dz = r.portal.z - p.z;
        const u = Math.min(1, Math.max(0, ((s.x - p.x) * dx + (s.z - p.z) * dz) / (dx * dx + dz * dz)));
        expect(Math.hypot(s.x - p.x - u * dx, s.z - p.z - u * dz), `marco em ${s.angle.toFixed(2)} na vista de (${p.x.toFixed(0)}, ${p.z.toFixed(0)})`).toBeGreaterThan(3);
      }
    }
    expect(seen).toBeGreaterThanOrEqual(3);
  });

  /**
   * Do olho (`EYE` m acima do chão onde ele está) ao TOPO de uma pedra: a visada passa por cima do relevo? (marcha de 0,5 m, e nos
   * últimos 1,5 m a pedra tem o seu chão). É o que a medida de 40° tem de usar: o marco cujo topo fica abaixo do chão do cume não aparece
   * de dentro, por mais que "exista" no anel.
   */
  const EYE = 1.7;
  const seesTop = (ex: number, ez: number, st: { x: number; z: number; top: number }): boolean => {
    const ey = groundAt(ex, ez) + EYE;
    const len = Math.hypot(st.x - ex, st.z - ez);
    const n = Math.ceil(len / 0.5);
    for (let k = 1; k < n; k++) {
      const u = k / n;
      if (len * (1 - u) < 1.5) break;
      if (groundAt(ex + (st.x - ex) * u, ez + (st.z - ez) * u) > ey + (st.top - ey) * u) return false;
    }
    return true;
  };
  /** Maior vão (graus, em torno do centro) entre marcos do anel cujo topo se vê do olho em (ex, ez); 360 se nenhum se vê. */
  const visibleGap = (ex: number, ez: number, marks: { x: number; z: number; top: number }[]): number => {
    const ang = marks.filter((m) => seesTop(ex, ez, m)).map((m) => Math.atan2(m.z - r.cz, m.x - r.cx)).sort((a, b) => a - b);
    if (ang.length === 0) return 360;
    let widest = 0;
    for (let i = 0; i < ang.length; i++) {
      let g = (ang[(i + 1) % ang.length] - ang[i]) * (180 / Math.PI);
      if (g <= 0) g += 360;
      widest = Math.max(widest, g);
    }
    return widest;
  };

  it("com visada: do centro do cume e a 0,7 do raio da arena (8 rumos) nenhum vão passa de 40° entre marcos cujo TOPO se vê acima do chão", () => {
    const marks = ringMarks();
    const eyes: [number, number][] = [[r.cx, r.cz]];
    for (let k = 0; k < 8; k++) eyes.push([r.cx + Math.cos((k * Math.PI) / 4) * 0.7 * T.arenaR, r.cz + Math.sin((k * Math.PI) / 4) * 0.7 * T.arenaR]);
    for (const [ex, ez] of eyes) {
      const hidden = marks.filter((m) => !seesTop(ex, ez, m)).length;
      const gap = visibleGap(ex, ez, marks);
      expect(hidden, `olho em (${(ex - r.cx).toFixed(0)}, ${(ez - r.cz).toFixed(0)}): marcos que somem`).toBe(0);
      expect(gap, `olho em (${(ex - r.cx).toFixed(0)}, ${(ez - r.cz).toFixed(0)}): vão visível`).toBeLessThanOrEqual((RING_MAX_GAP * 180) / Math.PI + 1e-9);
    }
  });

  it("e a régua não é decorativa: com o marco baixo de antes (topo a LOW_H do próprio chão) dois marcos somem do centro e o vão visível passa de 70°", () => {
    const old = ringMarks().map((m) => (m.low ? { x: m.x, z: m.z, top: m.ground + LOW_H } : m));
    const hidden = old.filter((m) => !seesTop(r.cx, r.cz, m)).length;
    expect(hidden, "marcos baixos que sumiam de dentro").toBeGreaterThanOrEqual(2);
    expect(visibleGap(r.cx, r.cz, old), "vão visível de antes (graus)").toBeGreaterThan(70);
  });
});
