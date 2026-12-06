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
 * Os 31 achados da rodada 16 (ids 212 a 242), postos pelos cegos da régua honesta (SEM o cume: o portal lê a 36 m e as pedras do cume não contam) e do corte
 * "só o que paga ou tem nome" (`density.test.ts`). Como os da 15: nenhum paga ouro, frasco, virote NEM cura de vida (a economia está no teto); o que dão é
 * informação (apontam pra algo), XP pequeno e nota; nenhum pede metro de trilha (o teto é 2.500 m) e nenhum fica a menos de 40 m do centro do cume.
 */
const all = minors();
const novos = all.slice(212, 243);
const ctx: MinorCtx = { found: [], marksRead: [], minorsTaken: [], hp: 50, maxHp: 100 };
const por = (k: string): number => novos.filter((m) => m.kind === k).length;

describe("os 31 achados da rodada 16 (ids 212 a 242)", () => {
  it("são 6 jiraus, 6 árvores ocas, 6 ossadas, 9 tocas de ninho e 4 alforjes, e os ids antigos não mudaram de lugar", () => {
    expect(novos).toHaveLength(31);
    expect(all).toHaveLength(243);
    expect([por("jirau"), por("colmeia"), por("ossada"), por("toca"), por("alforje")]).toEqual([6, 6, 6, 9, 4]);
    expect(all[211]).toMatchObject({ kind: "alforje", x: -95, z: -225 });
    expect(all[212]).toMatchObject({ kind: "toca", x: -140, z: -214 });
  });

  it("toda toca nova dá ninho (só XP e a linha da visita): nada de ouro nem de lobo", () => {
    for (const m of novos.filter((q) => q.kind === "toca")) expect(tocaOutcome(m), `toca#${m.id}`).toBe("ninho");
  });

  it("os jiraus, as árvores ocas e as ossadas ficam de pé e moram a 3,2 a 6,5 m do eixo de uma trilha que já existe, sem trilha nova", () => {
    const fixos = novos.filter((m) => MINOR_PERMANENT.has(m.kind));
    expect(fixos).toHaveLength(18);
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

  it("nenhum fica a menos de 8 m de um ponto com nome (lugar, achado, santuário, marco, cenário, outro miúdo), a menos de 7 m de uma coisa de mata nem a menos de 40 m do centro do cume", () => {
    const nomeados = [...PLACES, ...finds(), ...shrines(), ...WAYMARKS, ...SCENERY, ...all.slice(0, 212)];
    const pico = place("pico");
    for (const m of novos) {
      const at = `${m.kind}#${m.id} ${m.x},${m.z}`;
      for (const t of nomeados) expect(Math.hypot(t.x - m.x, t.z - m.z), `${at} e ponto com nome em ${t.x},${t.z}`).toBeGreaterThanOrEqual(8);
      for (const o of novos) if (o.id > m.id) expect(Math.hypot(o.x - m.x, o.z - m.z), `${at} e #${o.id}`).toBeGreaterThanOrEqual(8);
      for (const t of matas()) expect(Math.hypot(t.x - m.x, t.z - m.z), `${at} e coisa de mata ${t.id}`).toBeGreaterThanOrEqual(7);
      expect(Math.hypot(m.x - pico.x, m.z - pico.z), `${at} e o cume`).toBeGreaterThanOrEqual(40);
    }
  });

  it("cada um tem texto próprio, e nenhum paga ouro, frasco, virote nem cura de vida: só XP, nota, pista e fôlego", () => {
    const textos = novos.map((m) => minorText(m, all));
    expect(textos.filter((t) => t === null)).toHaveLength(0);
    expect(new Set(textos).size).toBe(novos.length);
    // nenhum texto novo repete um dos que já existiam
    const antigos = new Set(all.slice(0, 212).map((m) => minorText(m, all)));
    for (const t of textos) expect(antigos.has(t), "texto repetido").toBe(false);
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
      // vida: nenhum efeito "heal" (a árvore oca nova enche o fôlego, que já volta de graça)
      expect(effect?.type, `${m.kind}#${m.id}`).not.toBe("heal");
      expect(effect?.type, `${m.kind}#${m.id}`).not.toBe("wolves");
      if (m.kind === "colmeia") expect(effect).toEqual({ type: "stamina" });
    }
  });

  it("os jiraus, alforjes e ossadas novos APONTAM: cada um marca no mapa um lugar ou achado que existe", () => {
    for (const m of novos.filter((q) => q.kind === "jirau" || q.kind === "alforje")) {
      const t = minorTarget(m, all);
      expect(t, `${m.kind}#${m.id}`).not.toBeNull();
      if (!t) continue;
      const p = targetPos(t, all);
      if (!p) throw new Error("alvo sumiu");
      const d = Math.hypot(p.x - m.x, p.z - m.z);
      expect(d, `${m.kind}#${m.id}`).toBeGreaterThan(20);
      expect(d, `${m.kind}#${m.id}`).toBeLessThanOrEqual(m.kind === "jirau" ? 220 : 200);
    }
    for (const m of novos.filter((q) => q.kind === "ossada")) {
      const s = createStory();
      minorReward(s, m, all, ctx);
      expect(s.scoutPlaces.length + s.scoutFinds.length, `ossada#${m.id}`).toBe(1);
    }
  });
});
