import { describe, expect, it } from "vitest";
import { baseStats } from "../upgrades";
import { minors, type Minor } from "../world/minor";
import { WAYMARKS } from "../world/sites";
import { MARCO_NOTES, NOTES, PEDRA_NOTES } from "./lore";
import {
  ALFORJE_GOLD,
  ALJAVA_BOLTS,
  ALJAVA_XP,
  ERVA_XP,
  ERVAS_PER_FLASK,
  MARCO_XP,
  MARCOS_FLASKS,
  marcoReward,
  minorReward,
  PEDRA_XP,
  pedraNoteId,
  TOCA_XP,
} from "./minorRewards";
import { createStory, journalNotes, type StoryEvent } from "./story";

const all = minors();
const first = (kind: Minor["kind"]): Minor => {
  const m = all.find((q) => q.kind === kind);
  if (!m) throw new Error(`sem miúdo ${kind}`);
  return m;
};
const toasts = (ev: StoryEvent[]): string[] => ev.flatMap((e) => (e.type === "toast" ? [e.text] : []));

describe("miúdos: o que cada tipo paga", () => {
  it("aljava: virotes até o que cabe; aljava cheia vira um pouco de XP, nunca ouro", () => {
    const s = createStory();
    s.items.virote = 10;
    minorReward(s, first("aljava"), all);
    expect(s.items.virote).toBe(10 + ALJAVA_BOLTS);
    s.items.virote = s.maxBolts - 2;
    minorReward(s, first("aljava"), all);
    expect(s.items.virote).toBe(s.maxBolts);
    const gold = s.gold;
    const xp = s.xp;
    minorReward(s, first("aljava"), all);
    expect(s.gold).toBe(gold);
    expect(s.xp).toBe(xp + ALJAVA_XP);
  });

  it("erva: três ervas colhidas enchem um frasco (as duas primeiras só dão XP e contam quantas faltam); frascos cheios não passam do teto", () => {
    const s = createStory();
    s.items.pocao = 0;
    const ervas = all.filter((m) => m.kind === "erva");
    const taken: number[] = [];
    for (let i = 0; i < ERVAS_PER_FLASK; i++) {
      taken.push(ervas[i].id);
      const xp = s.xp;
      const ev = minorReward(s, ervas[i], all, taken);
      expect(s.xp, `erva ${i + 1}`).toBe(xp + ERVA_XP);
      expect(s.items.pocao, `erva ${i + 1}`).toBe(i === ERVAS_PER_FLASK - 1 ? 1 : 0);
      if (i === 0) expect(toasts(ev)[0]).toContain("mais 2");
      if (i === 1) expect(toasts(ev)[0]).toContain("mais uma");
    }
    s.items.pocao = s.maxFlasks;
    for (let i = ERVAS_PER_FLASK; i < 2 * ERVAS_PER_FLASK && i < ervas.length; i++) {
      taken.push(ervas[i].id);
      minorReward(s, ervas[i], all, taken);
    }
    expect(s.items.pocao).toBe(s.maxFlasks);
  });

  it("alforje: um pouco de ouro. Toca: XP", () => {
    const s = createStory();
    const gold = s.gold;
    minorReward(s, first("alforje"), all);
    expect(s.gold).toBe(gold + ALFORJE_GOLD);
    const xp = s.xp;
    minorReward(s, first("toca"), all);
    expect(s.xp).toBe(xp + TOCA_XP);
  });

  it("pedra riscada: uma nota de lore no diário (a ordem da pedra decide qual) e XP", () => {
    const s = createStory();
    const pedras = all.filter((m) => m.kind === "pedra");
    pedras.forEach((p, i) => expect(pedraNoteId(p, all)).toBe(`pedra.${i}`));
    const xp = s.xp;
    minorReward(s, pedras[0], all);
    minorReward(s, pedras[1], all);
    expect(s.xp).toBe(xp + 2 * PEDRA_XP);
    expect(journalNotes(s).map((n) => n.title)).toEqual([PEDRA_NOTES[0].title, PEDRA_NOTES[1].title]);
  });

  it("os valores são pequenos: nenhum miúdo paga mais que um baú (6 de ouro, 8 de XP)", () => {
    expect(ALFORJE_GOLD).toBeLessThanOrEqual(6);
    expect(Math.max(ERVA_XP, PEDRA_XP, TOCA_XP)).toBeLessThanOrEqual(MARCO_XP);
  });
});

describe("marcos de beira de vale: a inscrição", () => {
  it("cada marco tem uma nota própria, curta e em português, registrada como `marco.<i>`", () => {
    expect(MARCO_NOTES).toHaveLength(WAYMARKS.length);
    for (const [i, n] of MARCO_NOTES.entries()) {
      expect(NOTES[`marco.${i}`]).toBe(n);
      expect(n.title.length).toBeGreaterThan(3);
      expect(n.text.length).toBeGreaterThan(40);
      expect(n.text.length).toBeLessThan(260);
    }
  });

  it("ler um marco põe a nota no diário, dá XP e conta o progresso", () => {
    const s = createStory();
    const stats = baseStats();
    const ev = marcoReward(s, stats, 4, [4], 12);
    expect(s.notes).toEqual(["marco.4"]);
    expect(s.xp).toBe(MARCO_XP);
    expect(toasts(ev)[0]).toContain("marco 1 de 12");
    expect(stats.maxFlasks).toBe(baseStats().maxFlasks);
  });

  it("ler os 12 dá +1 frasco máximo, uma vez, e o frasco novo já vem cheio", () => {
    const s = createStory();
    const stats = baseStats();
    const before = stats.maxFlasks;
    s.items.pocao = s.maxFlasks;
    const read: number[] = [];
    let last: StoryEvent[] = [];
    for (let i = 0; i < 12; i++) {
      read.push(i);
      expect(stats.maxFlasks, `antes do ${i + 1}º`).toBe(before);
      last = marcoReward(s, stats, i, read, 12);
    }
    expect(stats.maxFlasks).toBe(before + MARCOS_FLASKS);
    expect(s.maxFlasks).toBe(stats.maxFlasks);
    expect(s.items.pocao).toBe(s.maxFlasks);
    expect(toasts(last).join(" ")).toContain("marco 12 de 12");
    expect(toasts(last).join(" ")).toContain("+1 frasco máximo");
    expect(s.notes).toHaveLength(12);
  });
});
