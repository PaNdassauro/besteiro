import { describe, expect, it } from "vitest";
import { shrines } from "../overworld";
import { minorReward, minorTarget, minorText, targetPos, tocaOutcome, type MinorCtx } from "../rpg/minorRewards";
import { createStory } from "../rpg/story";
import { field, sample } from "./field";
import { finds } from "./finds";
import { PLACES, place } from "./layout";
import { MINOR_BESIDE_TRAIL, MINOR_PERMANENT, minors } from "./minor";
import { matas } from "./matas";
import { SCENERY } from "./scenery";
import { WAYMARKS } from "./sites";
import { FOREST_DENSE } from "./signReach";
import { trailDist } from "./trails";

/**
 * Os 50 achados da rodada 15 (ids 162 a 211), postos pelo corte do crítico "só o que paga ou tem nome" (`density.test.ts`): o que os distingue
 * dos outros é o que NÃO fazem. Nenhum paga ouro, frasco nem virote (`economy.test.ts` está no limite), nenhum pede metro de trilha (o teto é 2.500 m)
 * e nenhum fica a menos de 12 m de um ponto com nome nem a menos de 40 m do centro do cume (o anel de menires).
 */
const all = minors();
const novos = all.slice(162, 212);
const ctx: MinorCtx = { found: [], marksRead: [], minorsTaken: [], hp: 50, maxHp: 100 };

describe("os 50 achados da rodada 15 (ids 162 a 211)", () => {
  it("são 17 árvores ocas, 17 ossadas, 9 tocas de ninho e 7 alforjes, e os ids antigos não mudaram de lugar", () => {
    expect(novos).toHaveLength(50);
    expect(all.length).toBeGreaterThanOrEqual(212); // a rodada 16 acrescentou os ids 212 a 242 (`minor.rodada16.test.ts`)
    const por = (k: string): number => novos.filter((m) => m.kind === k).length;
    expect([por("colmeia"), por("ossada"), por("toca"), por("alforje")]).toEqual([17, 17, 9, 7]);
    expect(all[161]).toMatchObject({ kind: "ossada", x: 240, z: -82 });
    expect(all[162]).toMatchObject({ kind: "colmeia", x: -50, z: 65 });
  });

  it("toda toca nova dá ninho (só XP e a linha da visita): nada de ouro nem de lobo", () => {
    for (const m of novos.filter((q) => q.kind === "toca")) expect(tocaOutcome(m), `toca#${m.id}`).toBe("ninho");
  });

  it("as árvores ocas e as ossadas ficam de pé e moram a 3,2 a 6,5 m do eixo de uma trilha que já existe, sem trilha nova", () => {
    const fixos = novos.filter((m) => MINOR_PERMANENT.has(m.kind));
    expect(fixos).toHaveLength(34);
    for (const m of fixos) {
      expect(MINOR_BESIDE_TRAIL.has(m.kind)).toBe(true);
      const d = trailDist(m.x, m.z);
      expect(d, `${m.kind}#${m.id} ${m.x},${m.z}`).toBeGreaterThanOrEqual(3.2);
      expect(d, `${m.kind}#${m.id} ${m.x},${m.z}`).toBeLessThanOrEqual(6.5);
    }
  });

  it("tocas e alforjes ficam fora de mata densa (senão pediriam trilha de borda) e fora do eixo de qualquer trilha", () => {
    for (const m of novos.filter((q) => !MINOR_PERMANENT.has(q.kind))) {
      expect(sample(field().forest, m.x, m.z), `${m.kind}#${m.id}`).toBeLessThanOrEqual(FOREST_DENSE);
      expect(trailDist(m.x, m.z), `${m.kind}#${m.id}`).toBeGreaterThan(3.2);
    }
  });

  it("nenhum fica a menos de 12 m de um ponto com nome (lugar, achado, santuário, marco, cenário, outro miúdo) nem a menos de 40 m do centro do cume", () => {
    const nomeados = [...PLACES, ...finds(), ...shrines(), ...WAYMARKS, ...SCENERY, ...all.slice(0, 162)];
    const pico = place("pico");
    for (const m of novos) {
      const at = `${m.kind}#${m.id} ${m.x},${m.z}`;
      for (const t of nomeados) expect(Math.hypot(t.x - m.x, t.z - m.z), `${at} e ponto com nome em ${t.x},${t.z}`).toBeGreaterThanOrEqual(12);
      for (const o of novos) if (o.id > m.id) expect(Math.hypot(o.x - m.x, o.z - m.z), `${at} e #${o.id}`).toBeGreaterThanOrEqual(12);
      for (const t of matas()) expect(Math.hypot(t.x - m.x, t.z - m.z), `${at} e coisa de mata ${t.id}`).toBeGreaterThanOrEqual(7);
      expect(Math.hypot(m.x - pico.x, m.z - pico.z), `${at} e o cume`).toBeGreaterThanOrEqual(40);
    }
  });

  it("cada um tem texto próprio, e nenhum paga ouro, frasco nem virote: só XP, nota, pista ou cura pequena", () => {
    const textos = novos.map((m) => minorText(m, all));
    expect(textos.filter((t) => t === null)).toHaveLength(0);
    expect(new Set(textos).size).toBe(novos.length);
    for (const t of textos) expect(t ?? "", "sem travessão").not.toMatch(/[—–]/);
    const base = createStory();
    for (const m of novos) {
      const s = createStory();
      s.items.virote = 5;
      s.items.pocao = 0;
      const { effect } = minorReward(s, m, all, ctx);
      expect(s.gold, `${m.kind}#${m.id} ouro`).toBe(base.gold);
      expect(s.items.virote, `${m.kind}#${m.id} virote`).toBe(5);
      expect(s.items.pocao, `${m.kind}#${m.id} frasco`).toBe(0);
      // a árvore oca (a ordem 6 em diante) enche o fôlego, nunca a vida (`COLMEIAS_DE_PALHA`): "cura de vida" é só das seis de palha
      if (m.kind === "colmeia") expect(effect, `${m.kind}#${m.id}`).toEqual({ type: "stamina" });
      else expect(effect, `${m.kind}#${m.id}`).toBeNull();
    }
  });

  it("os alforjes novos apontam pra achado ou marco (nunca outro miúdo) entre 20 e 200 m", () => {
    for (const m of novos.filter((q) => q.kind === "alforje")) {
      const t = minorTarget(m, all);
      expect(t, `alforje#${m.id}`).not.toBeNull();
      if (!t) continue;
      expect(t.type, `alforje#${m.id}`).not.toBe("miudo");
      const p = targetPos(t, all);
      if (!p) throw new Error("alvo sumiu");
      const d = Math.hypot(p.x - m.x, p.z - m.z);
      expect(d, `alforje#${m.id}`).toBeGreaterThan(20);
      expect(d, `alforje#${m.id}`).toBeLessThanOrEqual(200);
    }
  });
});
