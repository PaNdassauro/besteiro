import { describe, expect, it } from "vitest";
import { baseStats } from "../upgrades";
import { finds } from "../world/finds";
import { minors, type Minor } from "../world/minor";
import { WAYMARKS } from "../world/sites";
import { ALFORJE_NOTES, ALJAVA_NOTES, ERVA_TEXTS, ESCONDERIJO_NOTES, TOCA_TEXTS } from "./minorLore";
import { MARCO_NOTES, NOTES, PEDRA_NOTES } from "./lore";
import {
  ALFORJE_XP,
  ALJAVA_BOLTS,
  ALJAVA_XP,
  CARNE_HEAL,
  ERVA_XP,
  ERVAS_PER_FLASK,
  ESCONDERIJO_GOLD,
  FUGA_GOLD,
  MARCO_XP,
  MARCOS_FLASKS,
  marcoReward,
  minorReward,
  minorText,
  NINHO_XP,
  PEDRA_XP,
  pedraNoteId,
  pointToNearest,
  tocaOutcome,
  type MinorCtx,
} from "./minorRewards";
import { createStory, journalNotes, loadStory, saveStory, type StoryEvent } from "./story";

const all = minors();
const ctx: MinorCtx = { found: [], marksRead: [], hp: 100, maxHp: 100 };
const ofKind = (kind: Minor["kind"]): Minor[] => all.filter((q) => q.kind === kind);
const tocasOf = (o: ReturnType<typeof tocaOutcome>): Minor[] => ofKind("toca").filter((m) => tocaOutcome(m) === o);
const toasts = (ev: StoryEvent[]): string[] => ev.flatMap((e) => (e.type === "toast" ? [e.text] : []));

describe("miúdos: cada um com texto próprio", () => {
  it("os 77 têm texto e nenhuma frase se repete entre eles (nem com as notas de marco)", () => {
    const texts = all.map((m) => minorText(m, all));
    expect(texts.filter((t) => t === null)).toHaveLength(0);
    expect(new Set(texts).size).toBe(all.length);
    const marcos = MARCO_NOTES.map((n) => n.text);
    for (const t of texts) expect(marcos).not.toContain(t);
  });

  it("os pools cobrem cada tipo e cada desfecho de toca, e os títulos das notas também não se repetem", () => {
    expect(ALJAVA_NOTES.length).toBeGreaterThanOrEqual(ofKind("aljava").length);
    expect(ALFORJE_NOTES.length).toBeGreaterThanOrEqual(ofKind("alforje").length);
    expect(PEDRA_NOTES.length).toBeGreaterThanOrEqual(ofKind("pedra").length);
    expect(ERVA_TEXTS.length).toBeGreaterThanOrEqual(ofKind("erva").length);
    expect(ESCONDERIJO_NOTES.length).toBeGreaterThanOrEqual(tocasOf("esconderijo").length);
    for (const o of ["fuga", "lobos", "ninho"] as const) expect(TOCA_TEXTS[o].length, o).toBeGreaterThanOrEqual(tocasOf(o).length);
    const titles = [...ALJAVA_NOTES, ...ALFORJE_NOTES, ...ESCONDERIJO_NOTES, ...PEDRA_NOTES, ...MARCO_NOTES].map((n) => n.title);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it("as notas de bilhete, alforje e esconderijo estão registradas no diário", () => {
    expect(NOTES["aljava.0"]).toBe(ALJAVA_NOTES[0]);
    expect(NOTES["alforje.6"]).toBe(ALFORJE_NOTES[6]);
    expect(NOTES["esconderijo.3"]).toBe(ESCONDERIJO_NOTES[3]);
  });
});

describe("aljava: 2 virotes e um bilhete que aponta", () => {
  it("dá só dois virotes, deixa o bilhete no diário e marca no mapa o achado ou marco mais perto ainda não resolvido", () => {
    const s = createStory();
    s.items.virote = 10;
    const m = ofKind("aljava")[0];
    const ev = minorReward(s, m, all, ctx).events;
    expect(s.items.virote).toBe(10 + ALJAVA_BOLTS);
    expect(ALJAVA_BOLTS).toBe(2);
    expect(journalNotes(s).map((n) => n.title)).toEqual([ALJAVA_NOTES[0].title]);
    // o alvo é o mais perto entre achados e marcos
    const cands = [
      ...finds().map((f) => ({ d: Math.hypot(f.x - m.x, f.z - m.z), find: f.id, mark: -1 })),
      ...WAYMARKS.map((w, i) => ({ d: Math.hypot(w.x - m.x, w.z - m.z), find: -1, mark: i })),
    ].sort((a, b) => a.d - b.d);
    expect(s.heardHints).toEqual(cands[0].find >= 0 ? [cands[0].find] : []);
    expect(s.heardMarks).toEqual(cands[0].mark >= 0 ? [cands[0].mark] : []);
    expect(toasts(ev).join(" ")).toContain("marcado no seu mapa");
  });

  it("não aponta pro que já foi achado, lido ou ouvido: a segunda aljava marca outro lugar", () => {
    const s = createStory();
    const [a, b] = ofKind("aljava");
    minorReward(s, a, all, ctx);
    minorReward(s, b, all, ctx);
    expect(s.heardHints.length + s.heardMarks.length).toBe(2);
    const done = createStory();
    const every = { found: finds().map((f) => f.id), marksRead: WAYMARKS.map((_, i) => i), hp: 100, maxHp: 100 };
    expect(pointToNearest(done, every.found, every.marksRead, a)).toBeNull();
    expect(toasts(minorReward(done, a, all, every).events).join(" ")).toContain("já conhece");
  });

  it("aljava cheia não passa do teto: vira um pouco de XP, e o bilhete continua", () => {
    const s = createStory();
    s.items.virote = s.maxBolts;
    minorReward(s, ofKind("aljava")[1], all, ctx);
    expect(s.items.virote).toBe(s.maxBolts);
    expect(s.xp).toBe(ALJAVA_XP);
    expect(s.gold).toBe(createStory().gold);
  });
});

describe("alforje: o fim da história de um viajante, que aponta", () => {
  it("dá a história no diário, um pouco de XP, nenhum ouro, e marca um lugar no mapa", () => {
    const s = createStory();
    minorReward(s, ofKind("alforje")[2], all, ctx);
    expect(s.gold).toBe(createStory().gold);
    expect(s.xp).toBe(ALFORJE_XP);
    expect(journalNotes(s)[0].text).toBe(ALFORJE_NOTES[2].text);
    expect(s.heardHints.length + s.heardMarks.length).toBe(1);
  });
});

describe("erva: três enchem um frasco e a que sobra espera", () => {
  const ervas = ofKind("erva");
  it("as duas primeiras só contam, a terceira enche um frasco vazio", () => {
    const s = createStory();
    s.items.pocao = 0;
    for (let i = 0; i < ERVAS_PER_FLASK; i++) {
      const xp = s.xp;
      const ev = minorReward(s, ervas[i], all, ctx).events;
      expect(s.xp).toBe(xp + ERVA_XP);
      expect(toasts(ev)[0]).toBe(ERVA_TEXTS[i]);
      expect(s.items.pocao).toBe(i === ERVAS_PER_FLASK - 1 ? 1 : 0);
    }
    expect(s.herbs).toBe(0);
  });

  it("com os frascos cheios a terceira não se perde: fica guardada e a próxima, com lugar na bolsa, a transforma em frasco", () => {
    const s = createStory();
    s.items.pocao = s.maxFlasks;
    for (let i = 0; i < ERVAS_PER_FLASK; i++) minorReward(s, ervas[i], all, ctx);
    expect(s.items.pocao).toBe(s.maxFlasks);
    expect(s.herbs).toBe(ERVAS_PER_FLASK);
    s.items.pocao = 0;
    minorReward(s, ervas[3], all, ctx);
    expect(s.items.pocao).toBe(1);
    expect(s.herbs).toBe(1);
  });
});

describe("toca: quatro desfechos, fixos pelo id", () => {
  it("o sorteio é determinístico e os quatro desfechos aparecem, nenhum com menos de 5 tocas", () => {
    const by = (o: string): number => ofKind("toca").filter((m) => tocaOutcome(m) === o).length;
    expect(ofKind("toca").map(tocaOutcome)).toEqual(ofKind("toca").map(tocaOutcome));
    for (const o of ["fuga", "lobos", "esconderijo", "ninho"]) expect(by(o), o).toBeGreaterThanOrEqual(5);
    expect(by("fuga") + by("lobos") + by("esconderijo") + by("ninho")).toBe(ofKind("toca").length);
  });

  it("fuga: a pele rende ouro; a carne cura quem está ferido (e vira ouro se a vida está cheia)", () => {
    const [pele, carne] = tocasOf("fuga");
    const a = createStory();
    expect(minorReward(a, pele, all, ctx).effect).toBeNull();
    expect(a.gold).toBe(createStory().gold + FUGA_GOLD);
    const b = createStory();
    expect(minorReward(b, carne, all, { ...ctx, hp: 40 }).effect).toEqual({ type: "heal", hp: CARNE_HEAL });
    expect(b.gold).toBe(createStory().gold);
    const c = createStory();
    expect(minorReward(c, carne, all, ctx).effect).toBeNull();
    expect(c.gold).toBe(createStory().gold + FUGA_GOLD);
  });

  it("lobos: acorda um ou dois lobos (ordem ímpar, dois) e não paga nada", () => {
    const [a, b] = tocasOf("lobos");
    const s = createStory();
    expect(minorReward(s, a, all, ctx).effect).toEqual({ type: "wolves", n: 1 });
    expect(minorReward(s, b, all, ctx).effect).toEqual({ type: "wolves", n: 2 });
    expect(s.gold).toBe(createStory().gold);
    expect(s.xp).toBe(0);
  });

  it("esconderijo: um troco, uma nota e uma pista no mapa", () => {
    const s = createStory();
    const m = tocasOf("esconderijo")[0];
    minorReward(s, m, all, ctx);
    expect(s.gold).toBe(createStory().gold + ESCONDERIJO_GOLD);
    expect(journalNotes(s)[0].text).toBe(ESCONDERIJO_NOTES[0].text);
    expect(s.heardHints.length + s.heardMarks.length).toBe(1);
  });

  it("ninho: nada a pegar, só XP e a linha da visita", () => {
    const s = createStory();
    const ev = minorReward(s, tocasOf("ninho")[0], all, ctx).events;
    expect(s.xp).toBe(NINHO_XP);
    expect(s.gold).toBe(createStory().gold);
    expect(toasts(ev)[0]).toBe(TOCA_TEXTS.ninho[0]);
  });
});

describe("pedra riscada e marcos", () => {
  it("pedra: a nota de lore (a ordem da pedra decide qual) e XP", () => {
    const s = createStory();
    const pedras = ofKind("pedra");
    pedras.forEach((p, i) => expect(pedraNoteId(p, all)).toBe(`pedra.${i}`));
    minorReward(s, pedras[0], all, ctx);
    minorReward(s, pedras[1], all, ctx);
    expect(s.xp).toBe(2 * PEDRA_XP);
    expect(journalNotes(s).map((n) => n.title)).toEqual([PEDRA_NOTES[0].title, PEDRA_NOTES[1].title]);
  });

  it("cada marco tem uma nota própria, curta e em português, registrada como `marco.<i>`", () => {
    expect(MARCO_NOTES).toHaveLength(WAYMARKS.length);
    for (const [i, n] of MARCO_NOTES.entries()) {
      expect(NOTES[`marco.${i}`]).toBe(n);
      expect(n.text.length).toBeGreaterThan(40);
      expect(n.text.length).toBeLessThan(260);
    }
  });

  it("ler um marco põe a nota no diário, dá XP e conta o progresso; ler os 12 dá +1 frasco máximo, uma vez", () => {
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
      if (i === 0) expect(toasts(last)[0]).toContain("marco 1 de 12");
    }
    expect(s.xp).toBe(12 * MARCO_XP);
    expect(stats.maxFlasks).toBe(before + MARCOS_FLASKS);
    expect(s.items.pocao).toBe(s.maxFlasks);
    expect(toasts(last).join(" ")).toContain("+1 frasco máximo");
  });
});

describe("save da história com os campos novos", () => {
  it("guarda marcos ouvidos e ervas, e um save de antes dos campos carrega com os padrões", () => {
    const s = createStory();
    s.heardMarks = [2, 5];
    s.herbs = 2;
    const back = loadStory(saveStory(s));
    expect(back?.heardMarks).toEqual([2, 5]);
    expect(back?.herbs).toBe(2);
    const old = JSON.parse(saveStory(createStory())) as Record<string, unknown>;
    delete old.heardMarks;
    delete old.herbs;
    const loaded = loadStory(JSON.stringify(old));
    expect(loaded?.heardMarks).toEqual([]);
    expect(loaded?.herbs).toBe(0);
  });
});
