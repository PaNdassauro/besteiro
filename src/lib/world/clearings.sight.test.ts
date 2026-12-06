import { describe, expect, it } from "vitest";
import { reachFromRoad } from "../density";
import { CLEARINGS, clearedAt } from "./clearings";
import { field, groundAt, sample, waterLevel } from "./field";
import { SCENERY } from "./scenery";
import { WAYMARKS } from "./sites";
import { FOREST_DENSE } from "./signReach";
import { world } from "./world";
import type { PropKind } from "./types";

/**
 * Totem lido de DENTRO da mata (rodada 14, Ragnar: "91 é só um poste fino"). A trave com chifres sobe a ~20 a 23 m, mais que a copa de 17,5 m, mas
 * de dentro da mata o raio do olho (1,7 m) até o topo ainda está baixo quando passa pelas árvores em volta. Só se lê o topo se o raio passa por
 * dentro de um corredor sem árvore alta (`clearings.ts`). Aqui a árvore é um cilindro (altura do tipo × escala, raio da copa do `tools/vista.ts` ×
 * escala): mais conservador que o cone de verdade, então o que passa aqui passa no desenho.
 */
const HEIGHT: Partial<Record<PropKind, number>> = { pine: 9, pineTall: 14, birch: 8, deadTree: 6, boulder: 3 };
const CROWN: Partial<Record<PropKind, number>> = { pine: 2.6, pineTall: 1.7, birch: 2, deadTree: 1.2, boulder: 1.6 };
const trees = world().props.filter((p) => p.kind in HEIGHT);
const reach = reachFromRoad();
const rad = (deg: number): number => (deg * Math.PI) / 180;

/** Quantas árvores o raio do olho de (vx, vz) ao ponto `top` m acima do chão de (tx, tz) atravessa por baixo da copa. */
function blockers(vx: number, vz: number, tx: number, tz: number, top: number): number {
  const y0 = groundAt(vx, vz) + 1.7;
  const y1 = groundAt(tx, tz) + top;
  const dx = tx - vx;
  const dz = tz - vz;
  const len = Math.hypot(dx, dz);
  let n = 0;
  for (const p of trees) {
    const px = p.x - vx;
    const pz = p.z - vz;
    const t = (px * dx + pz * dz) / (len * len);
    if (t <= 0 || t >= 1) continue;
    const off = Math.abs(px * dz - pz * dx) / len;
    if (off > (CROWN[p.kind] ?? 0) * p.s) continue;
    if (y0 + (y1 - y0) * t < groundAt(p.x, p.z) + (HEIGHT[p.kind] ?? 0) * p.s) n++;
  }
  return n;
}

/** Rumos (graus, de 5 em 5) cujo corredor de 20 a 30 m, com 2 m de folga pra cada lado, é chão seco e alcançável, deixa ver o topo, e passa por mata densa. */
function openBearings(tx: number, tz: number, top: number): number[] {
  const out: number[] = [];
  for (let b = 0; b < 360; b += 5) {
    let ok = true;
    let dense = 0;
    for (let d = 20; d <= 30 && ok; d += 2) {
      for (const off of [-2, 0, 2]) {
        const x = tx + Math.cos(rad(b)) * d - Math.sin(rad(b)) * off;
        const z = tz + Math.sin(rad(b)) * d + Math.cos(rad(b)) * off;
        if (waterLevel(x, z) !== null || !reach(x, z) || blockers(x, z, tx, tz, top) > 0) {
          ok = false;
          break;
        }
        if (off === 0 && sample(field().forest, x, z) > FOREST_DENSE) dense++;
      }
    }
    if (ok && dense >= 3) out.push(b);
  }
  return out;
}

/** Junta rumos vizinhos (até 10° de vão) num só e devolve o centro de cada grupo. */
function groups(bs: readonly number[]): number[] {
  const out: number[][] = [];
  for (const b of bs) {
    const last = out[out.length - 1];
    if (last && b - last[last.length - 1] <= 10) last.push(b);
    else out.push([b]);
  }
  // o último pode encostar no primeiro dando a volta em 0°
  if (out.length > 1 && out[0][0] + 360 - out[out.length - 1][out[out.length - 1].length - 1] <= 10) out[0].unshift(...(out.pop() ?? []).map((b) => b - 360));
  return out.map((g) => (g[0] + g[g.length - 1]) / 2);
}

const totens = WAYMARKS.filter((m) => m.beacon === "totem");

describe("totem lido de dentro da mata (a 20 m ou mais, em pelo menos 3 rumos)", () => {
  it("há dois totens", () => {
    expect(totens).toHaveLength(2);
  });

  for (const t of totens) {
    for (const top of [20, 23]) {
      it(`totem ${t.x},${t.z}: o topo (a ${top} m do chão) se vê de dentro da mata densa, a 20 a 30 m, por corredores de 4 m de largura, em 3 rumos a 40° ou mais um do outro`, () => {
        const centros = groups(openBearings(t.x, t.z, top));
        expect(centros.length, `rumos ${centros.join(", ")}`).toBeGreaterThanOrEqual(3);
        // quaisquer três a 40° ou mais: o menor vão circular entre os centros ordenados
        const ord = [...centros].map((c) => ((c % 360) + 360) % 360).sort((a, b) => a - b);
        const vaos = ord.map((c, i) => (i === ord.length - 1 ? ord[0] + 360 - c : ord[i + 1] - c));
        expect(Math.min(...vaos), `vãos ${vaos.join(", ")}`).toBeGreaterThanOrEqual(40);
      });
    }
  }

  it("os corredores abrem de verdade: nenhuma árvore alta nasce no eixo de uma faixa de totem entre 8 e 34 m do pé", () => {
    const faixas = CLEARINGS.filter((c) => c.name.startsWith("totem"));
    expect(faixas.length).toBeGreaterThanOrEqual(5);
    for (const f of faixas) {
      for (let d = 8; d <= 34; d += 2) {
        const x = f.x + Math.cos(f.bearing) * d;
        const z = f.z + Math.sin(f.bearing) * d;
        expect(clearedAt("pine", x, z), `${f.name} a ${d} m`).toBe(true);
        expect(world().props.some((p) => p.kind in HEIGHT && Math.hypot(p.x - x, p.z - z) < f.half - 0.5), `${f.name} a ${d} m: árvore no eixo`).toBe(false);
      }
    }
  });

  it("o teste não é vacuoso: fora dos corredores a mata segue tapando o totem (menos de 1/4 dos 72 rumos de 5° abre, e antes dos corredores novos eram 1 e 0)", () => {
    for (const t of totens) expect(openBearings(t.x, t.z, 20).length, `totem ${t.x},${t.z}`).toBeLessThan(18);
    expect(CLEARINGS.filter((c) => c.name.startsWith("totem"))).toHaveLength(7); // as 2 da beira (rodada 14) e as 5 de dentro da mata
  });

  // print 58 (rodada 14): "moinho a 60 m" não mostra o moinho. O alcance de leitura da peça é 60 m e ela só se lê de frente (as quatro pás em X): a faixa
  // `moinho ..., de frente` deixa de 45 a 66 m na frente da peça sem árvore alta no raio do olho até a base, o meio e o topo (4, 8 e 12,8 m).
  it("os dois moinhos se veem de frente, de 45 a 66 m: nenhuma árvore tapa a base, o meio nem o topo", () => {
    const moinhos = SCENERY.filter((c) => c.kind === "moinho");
    expect(moinhos).toHaveLength(2);
    for (const m of moinhos) {
      for (let d = 45; d <= 66; d += 3) {
        const x = m.x + Math.sin(m.yaw) * d;
        const z = m.z + Math.cos(m.yaw) * d;
        for (const top of [4, 8, 12.8]) expect(blockers(x, z, m.x, m.z, top), `${m.name} a ${d} m, altura ${top}`).toBe(0);
      }
    }
  });
});
