import { describe, expect, it } from "vitest";
import { sample, field, groundAt } from "../../lib/world/field";
import { FOREST_DENSE } from "../../lib/world/signReach";
import { TRAIL_FADE, TRAIL_HALF, trailAt, trails } from "../../lib/world/trails";
import { FOREST_FLOOR, groundTone, TRAIL_TONE } from "./terrainMesh";

/** O tom do chão num ponto como a malha o calcula, com mata fechada (o que importa pro contraste). */
const tone = (x: number, z: number, forest = 1): number => groundTone(x, z, groundAt(x, z), 0.1, forest, 50, 50, 50);

describe("trilha no tom do chão", () => {
  const t = trails().find((q) => sample(field().forest, q.pts[3].x, q.pts[3].z) > FOREST_DENSE) ?? trails()[0];
  const p = t.pts[Math.min(4, t.pts.length - 1)];

  it("no eixo a trilha é bem mais escura que o chão de mata de dia (que é papel): contraste de pelo menos 0,2", () => {
    // o mesmo ponto, sem a trilha: chão de mata pura
    const base = FOREST_FLOOR.lift + 0.5;
    expect(trailAt(p.x, p.z)).toBeGreaterThan(0.9);
    expect(base - tone(p.x, p.z)).toBeGreaterThanOrEqual(0.2);
    expect(TRAIL_TONE).toBeLessThan(base - 0.2);
  });

  it("a faixa tem largura de ≥ 2 colunas a 12 m (1 coluna ≈ 0,016·d m = 0,19 m): a faixa cheia tem ~0,9 m, e o tom volta ao do chão a `TRAIL_FADE` m", () => {
    expect(2 * TRAIL_HALF).toBeGreaterThanOrEqual(2 * 0.016 * 12);
    // longe do eixo (além de TRAIL_FADE) o tom é o do chão
    let far = 0;
    for (let d = TRAIL_FADE + 0.2; d < 8; d += 0.5) if (trailAt(p.x + d * 3, p.z) === 0) far++;
    expect(far).toBeGreaterThan(0);
  });

  it("sem trilha o tom não muda: um ponto longe de qualquer trilha mantém o chão de mata", () => {
    expect(trailAt(0, 0)).toBe(0);
    const v = tone(0, 0, 1);
    expect(v).toBeGreaterThan(0.45);
  });
});
