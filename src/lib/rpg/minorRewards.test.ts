import { describe, expect, it } from "vitest";
import { baseStats } from "../upgrades";
import { finds } from "../world/finds";
import { minors, type Minor } from "../world/minor";
import { WAYMARKS } from "../world/sites";
import { ALFORJE_NOTES, ALJAVA_NOTES, ERVA_TEXTS, ESCONDERIJO_NOTES, TOCA_TEXTS, type MinorTarget } from "./minorLore";
import { LACO_NOTES, MARCA_NOTES, MARCO_NOTES, NOTES, PEDRA_NOTES } from "./lore";
import {
  ALFORJE_XP,
  ALJAVA_BOLTS,
  ALJAVA_XP,
  CARNE_HEAL,
  COLMEIA_XP,
  COLMEIAS_DE_PALHA,
  ERVA_XP,
  ERVAS_PER_FLASK,
  ESCONDERIJO_GOLD,
  FUGA_GOLD,
  MARCO_XP,
  MARCOS_CORE,
  MARCOS_FLAG,
  MARCOS_FLASKS,
  MEL_HEAL,
  marcoReward,
  MARCOS_RULE,
  migrateMarcos,
  minorReward,
  minorText,
  NINHO_XP,
  PEDRA_XP,
  LACO_XP,
  MARCA_XP,
  pedraNoteId,
  minorTarget,
  pointTo,
  squeezeHerbs,
  targetPos,
  tocaOutcome,
  type MinorCtx,
} from "./minorRewards";
import { createStory, journalNotes, loadStory, saveStory, type StoryEvent } from "./story";

const all = minors();
const ctx: MinorCtx = { found: [], marksRead: [], minorsTaken: [], hp: 100, maxHp: 100 };
const ofKind = (kind: Minor["kind"]): Minor[] => all.filter((q) => q.kind === kind);
const tocasOf = (o: ReturnType<typeof tocaOutcome>): Minor[] => ofKind("toca").filter((m) => tocaOutcome(m) === o);
const toasts = (ev: StoryEvent[]): string[] => ev.flatMap((e) => (e.type === "toast" ? [e.text] : []));

describe("miúdos: cada um com texto próprio", () => {
  it("todos têm texto e nenhuma frase se repete entre eles (nem com as notas de marco)", () => {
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
    expect(LACO_NOTES.length).toBeGreaterThanOrEqual(ofKind("laco").length);
    expect(MARCA_NOTES.length).toBeGreaterThanOrEqual(ofKind("marca").length);
    expect(ERVA_TEXTS.length).toBeGreaterThanOrEqual(ofKind("erva").length);
    expect(ESCONDERIJO_NOTES.length).toBeGreaterThanOrEqual(tocasOf("esconderijo").length);
    for (const o of ["fuga", "lobos", "ninho"] as const) expect(TOCA_TEXTS[o].length, o).toBeGreaterThanOrEqual(tocasOf(o).length);
    const titles = [...ALJAVA_NOTES, ...ALFORJE_NOTES, ...ESCONDERIJO_NOTES, ...PEDRA_NOTES, ...LACO_NOTES, ...MARCA_NOTES, ...MARCO_NOTES].map((n) => n.title);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it("as notas de bilhete, alforje e esconderijo estão registradas no diário", () => {
    expect(NOTES["aljava.0"]).toBe(ALJAVA_NOTES[0]);
    expect(NOTES["alforje.6"]).toBe(ALFORJE_NOTES[6]);
    expect(NOTES["esconderijo.3"]).toBe(ESCONDERIJO_NOTES[3]);
  });
});

describe("aljava: 2 virotes e um bilhete que aponta", () => {
  it("dá só dois virotes, deixa o bilhete no diário e marca no mapa o alvo fixo do texto", () => {
    const s = createStory();
    s.items.virote = 10;
    const m = ofKind("aljava")[1]; // o caçador de corvos: aponta o Mirante da Gralha (achado 1)
    const ev = minorReward(s, m, all, ctx).events;
    expect(s.items.virote).toBe(10 + ALJAVA_BOLTS);
    expect(ALJAVA_BOLTS).toBe(2);
    expect(journalNotes(s).map((n) => n.title)).toEqual([ALJAVA_NOTES[1].title]);
    expect(s.heardHints).toEqual([1]);
    expect(toasts(ev).join(" ")).toContain("lugar novo marcado");
  });

  it("o alvo é sempre o mesmo, onde quer que o besteiro esteja, e não é o achado mais perto de ninguém por acaso", () => {
    const a = createStory();
    const b = createStory();
    minorReward(a, ofKind("aljava")[2], all, ctx); // aponta o marco 4
    minorReward(b, ofKind("aljava")[2], all, { ...ctx, found: [1, 2, 3] });
    expect(a.heardMarks).toEqual([4]);
    expect(b.heardMarks).toEqual([4]);
  });

  it("se o alvo já foi encontrado, o texto continua valendo e o aviso diz que você já esteve lá, sem pista nova", () => {
    const s = createStory();
    const m = ofKind("aljava")[1];
    const ev = minorReward(s, m, all, { ...ctx, found: [1] }).events;
    expect(s.heardHints).toEqual([]);
    expect(journalNotes(s)).toHaveLength(1);
    expect(toasts(ev).join(" ")).toContain("já esteve");
  });

  it("ler duas vezes o mesmo rabisco (por outro caminho) avisa que o lugar já está marcado", () => {
    const s = createStory();
    expect(pointTo(s, { type: "achado", id: 7 }, ctx)).toBe("novo");
    expect(pointTo(s, { type: "achado", id: 7 }, ctx)).toBe("marcado");
    expect(pointTo(s, { type: "marco", index: 3 }, { ...ctx, marksRead: [3] })).toBe("visitado");
    expect(pointTo(s, { type: "miudo", id: 5 }, ctx)).toBe("novo");
    expect(s.heardMinors).toEqual([5]);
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

/** Quem aponta pra onde (só os que apontam: aljava, alforje e esconderijo). */
const pointers = all.flatMap((m) => {
  const t = minorTarget(m, all);
  return t ? [{ m, t }] : [];
});

describe("pistas dos miúdos: o alvo é fixo, existe e bate com o texto", () => {
  /** Até onde um alvo pode ficar do miúdo que aponta: 200 m, um terço da largura do vale (640 m), uns três minutos a pé. */
  const MAX_TARGET_M = 200;

  it("são 77 os que apontam: 21 aljavas, 34 alforjes (7 da rodada 15, 4 da 16), 10 esconderijos de toca e 12 jiraus (6 da 16), e os outros miúdos não apontam (as ossadas apontam, mas pelo rumo: `boneReveal`, não por alvo fixo)", () => {
    expect(pointers).toHaveLength(77);
    expect(pointers.filter((p) => p.m.kind === "jirau")).toHaveLength(12);
    expect(pointers.filter((p) => p.m.kind === "aljava")).toHaveLength(21);
    expect(pointers.filter((p) => p.m.kind === "alforje")).toHaveLength(34);
    expect(pointers.filter((p) => p.m.kind === "toca")).toHaveLength(10);
  });

  it("todo texto de pista tem alvo que existe (achado de finds, marco de WAYMARKS ou miúdo de minors)", () => {
    for (const { m, t } of pointers) {
      const at = `${m.kind}#${m.id}`;
      expect(targetPos(t, all), at).not.toBeNull();
      if (t.type === "achado") expect(finds().some((f) => f.id === t.id), at).toBe(true);
      if (t.type === "marco") expect(t.index, at).toBeLessThan(WAYMARKS.length);
      if (t.type === "miudo") expect(all[t.id], at).toBeDefined();
    }
  });

  it("nenhum alvo é o próprio miúdo", () => {
    for (const { m, t } of pointers) expect(t.type === "miudo" && t.id === m.id, `${m.kind}#${m.id}`).toBe(false);
  });

  it("o alvo fica a no máximo 200 m do miúdo (e de um outro lugar, nunca em cima dele)", () => {
    for (const { m, t } of pointers) {
      const p = targetPos(t, all);
      if (!p) throw new Error("alvo sumiu");
      const d = Math.hypot(p.x - m.x, p.z - m.z);
      expect(d, `${m.kind}#${m.id} -> ${JSON.stringify(t)}`).toBeLessThanOrEqual(MAX_TARGET_M);
      expect(d, `${m.kind}#${m.id}`).toBeGreaterThan(20);
    }
  });

  // Rodada 16 (Ragnar): três dos sete alforjes da 15 repetiam o alvo de outro (medidor de passos e aprendiz de mapas no marco 6; contador de aves e cego de
  // feira no achado 17; bordadeira e vendedor de agulhas no marco 5), e dois mais antigos também (pastor de cabras e atravessador, no achado 10; cantador e
  // contador de ninhos, no marco 7). Cada alforje tem agora o seu alvo, e este teste falha se dois apontarem pro mesmo.
  it("nenhum alforje aponta pro mesmo alvo de outro alforje: cada viajante deixou um rabisco diferente", () => {
    const alforjes = pointers.filter((p) => p.m.kind === "alforje");
    const porAlvo = new Map<string, string[]>();
    for (const { m, t } of alforjes) {
      const k = JSON.stringify(t);
      porAlvo.set(k, [...(porAlvo.get(k) ?? []), `alforje#${m.id} (${ALFORJE_NOTES.find((n) => n.text === minorText(m, all))?.title ?? "?"})`]);
    }
    const repetidos = [...porAlvo.entries()].filter(([, l]) => l.length > 1).map(([k, l]) => `${k}: ${l.join(" e ")}`);
    expect(repetidos).toEqual([]);
    expect(porAlvo.size).toBe(alforjes.length);
  });

  it("os cinco alforjes que repetiam alvo (rodadas 15 e antes) agora apontam pro que o texto descreve", () => {
    const alvoDe = (titulo: string): MinorTarget => {
      const n = ALFORJE_NOTES.find((q) => q.title === titulo);
      if (!n) throw new Error(`sem ${titulo}`);
      return n.target;
    };
    expect(alvoDe("Alforje do medidor de passos")).toEqual({ type: "achado", id: 5 }); // a cabana do ermitão mudo
    expect(alvoDe("Alforje da bordadeira de bandeiras")).toEqual({ type: "achado", id: 4 }); // a pedra que brilha de noite
    expect(alvoDe("Alforje do contador de aves")).toEqual({ type: "achado", id: 19 }); // a carroça do sal tombada
    expect(alvoDe("Alforje do pastor de cabras")).toEqual({ type: "marco", index: 18 }); // o fogo do caçador de mata fechada
    expect(alvoDe("Alforje do cantador de feira")).toEqual({ type: "marco", index: 20 }); // o totem de caveiras
    // e os que ficaram com o alvo original seguem nele
    expect(alvoDe("Alforje do aprendiz de mapas")).toEqual({ type: "marco", index: 6 });
    expect(alvoDe("Alforje do vendedor de agulhas")).toEqual({ type: "marco", index: 5 });
    expect(alvoDe("Alforje do cego de feira")).toEqual({ type: "achado", id: 17 });
    expect(alvoDe("Alforje do atravessador")).toEqual({ type: "achado", id: 10 });
    expect(alvoDe("Alforje do contador de ninhos")).toEqual({ type: "marco", index: 7 });
  });

  it("os achados e marcos apontados são variados: pelo menos 25 alvos diferentes", () => {
    const keys = new Set(pointers.map((p) => JSON.stringify(p.t)));
    expect(keys.size).toBeGreaterThanOrEqual(25);
  });

  it("o texto que cita um achado cita o lugar certo: aljavas do mirante, da cova e do bote apontam achados do tipo", () => {
    const kindOf = (t: MinorTarget): string | null => (t.type === "achado" ? (finds().find((f) => f.id === t.id)?.kind ?? null) : null);
    const bySubstr = (needle: string, kind: string): void => {
      for (const { m, t } of pointers) {
        const text = minorText(m, all) ?? "";
        if (text.toLowerCase().includes(needle)) expect(kindOf(t), `${needle}: ${text}`).toBe(kind);
      }
    };
    bySubstr("cova do", "cova");
    bySubstr("mirante da gralha", "mirante");
    bySubstr("mirante do falcão", "mirante");
    bySubstr("ruína da sentinela", "ruina");
  });
});

describe("três cadeias de três: aljava, alforje e esconderijo que se continuam e terminam num achado", () => {
  const targeted = new Set(pointers.flatMap((p) => (p.t.type === "miudo" ? [p.t.id] : [])));
  const heads = pointers.filter((p) => p.t.type === "miudo" && !targeted.has(p.m.id));
  const chain = (head: Minor): Minor[] => {
    const out = [head];
    for (;;) {
      const t = minorTarget(out[out.length - 1], all);
      if (!t || t.type !== "miudo") return out;
      out.push(all[t.id]);
      if (out.length > 6) throw new Error("cadeia em laço");
    }
  };

  it("há exatamente três cadeias, cada uma com 3 elos (aljava, alforje, esconderijo) apontando em ordem", () => {
    expect(heads).toHaveLength(3);
    for (const h of heads) {
      const c = chain(h.m);
      expect(c.map((q) => q.kind)).toEqual(["aljava", "alforje", "toca"]);
      expect(tocaOutcome(c[2])).toBe("esconderijo");
    }
  });

  it("cada cadeia termina num achado de verdade, e dois elos não se repetem entre cadeias", () => {
    const ends = heads.map((h) => {
      const last = chain(h.m).at(-1) as Minor;
      return minorTarget(last, all);
    });
    for (const e of ends) {
      expect(e?.type).toBe("achado");
      if (e?.type === "achado") expect(finds().some((f) => f.id === e.id)).toBe(true);
    }
    const ids = heads.flatMap((h) => chain(h.m).map((q) => q.id));
    expect(new Set(ids).size).toBe(9);
  });

  it("cada elo aponta pro seguinte e o texto do elo cita o que o segue (irmã, viajante e irmão; pescador, pescadora; desertor, soldado, guarda)", () => {
    const titles = heads.map((h) => chain(h.m).map((q) => (q.kind === "toca" ? ESCONDERIJO_NOTES[ordIn(q)] : q.kind === "alforje" ? ALFORJE_NOTES[ordIn(q)] : ALJAVA_NOTES[ordIn(q)]).title));
    expect(titles.map((t) => t.join(" > ")).sort()).toEqual(
      [
        "Bilhete da irmã > Alforje da viajante > Esconderijo do irmão",
        "Bilhete do desertor > Alforje do soldado > Esconderijo do guarda",
        "Bilhete do pescador > Alforje da pescadora > Esconderijo da pescadora",
      ].sort(),
    );
  });

  it("ler a cadeia na ordem leva o besteiro de elo em elo: cada nota deixa uma pista `*` pro próximo miúdo e a última pro achado", () => {
    for (const h of heads) {
      const s = createStory();
      const c = chain(h.m);
      const taken: number[] = [];
      c.forEach((q, i) => {
        minorReward(s, q, all, { ...ctx, minorsTaken: taken });
        taken.push(q.id);
        if (i < 2) expect(s.heardMinors).toContain(c[i + 1].id);
      });
      const last = minorTarget(c[2], all);
      expect(last?.type === "achado" && s.heardHints.includes(last.id)).toBe(true);
    }
  });
});

/** Ordem do miúdo entre os do mesmo tipo (e desfecho). */
function ordIn(m: Minor): number {
  const same = all.filter((q) => q.kind === m.kind && (m.kind !== "toca" || tocaOutcome(q) === tocaOutcome(m)));
  return same.findIndex((q) => q.id === m.id);
}

describe("alforje: o fim da história de um viajante, que aponta", () => {
  it("dá a história no diário, um pouco de XP, nenhum ouro, e marca um lugar no mapa", () => {
    const s = createStory();
    minorReward(s, ofKind("alforje")[2], all, ctx);
    expect(s.gold).toBe(createStory().gold);
    expect(s.xp).toBe(ALFORJE_XP);
    expect(journalNotes(s)[0].text).toBe(ALFORJE_NOTES[2].text);
    expect(s.heardMinors).toEqual([34]); // a pescadora aponta o esconderijo da pescadora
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

  it("erva guardada nunca fica presa: com 3 ou mais guardadas, o frasco sai assim que houver lugar na bolsa, sem colher outra", () => {
    const s = createStory();
    s.herbs = 4;
    s.items.pocao = s.maxFlasks;
    expect(squeezeHerbs(s)).toEqual([]);
    expect(s.herbs).toBe(4);
    s.items.pocao = s.maxFlasks - 1;
    squeezeHerbs(s);
    expect(s.items.pocao).toBe(s.maxFlasks);
    expect(s.herbs).toBe(1);
    // com dois frascos vazios e seis ervas guardadas saem dois frascos de uma vez
    const t = createStory();
    t.herbs = 6;
    t.items.pocao = t.maxFlasks - 2;
    squeezeHerbs(t);
    expect(t.items.pocao).toBe(t.maxFlasks);
    expect(t.herbs).toBe(0);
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
    expect(s.heardHints).toEqual([19]); // o ladrão de galinhas aponta a Carroça do Sal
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

  it("laço de caçador e marca de batedor: a nota (`laco.<n>` e `marca.<n>`), XP e uma linha de informação no diário, nada de ouro, frasco ou virote", () => {
    expect(ofKind("laco").length).toBeGreaterThan(0);
    expect(ofKind("marca").length).toBeGreaterThan(0);
    for (const [kind, notes, xp] of [["laco", LACO_NOTES, LACO_XP], ["marca", MARCA_NOTES, MARCA_XP]] as const) {
      const s = createStory();
      const gold = s.gold;
      const flasks = s.items.pocao;
      const bolts = s.items.virote;
      const lista = ofKind(kind);
      lista.forEach((m, i) => {
        expect(NOTES[`${kind}.${i}`], `${kind}.${i}`).toBe(notes[i]);
        expect(minorText(m, all), `${kind}#${m.id}`).toBe(notes[i].text);
        expect(minorTarget(m, all)).toBeNull();
        const { effect } = minorReward(s, m, all, ctx);
        expect(effect).toBeNull();
      });
      expect(s.xp, kind).toBe(lista.length * xp);
      expect(s.gold, kind).toBe(gold);
      expect(s.items.pocao, kind).toBe(flasks);
      expect(s.items.virote, kind).toBe(bolts);
      // as notas lidas e, depois delas, a linha que cada marca ou laço contou (rodada 13)
      expect(journalNotes(s).map((n) => n.title)).toEqual([...lista.map((_, i) => notes[i].title), ...lista.map(() => (kind === "marca" ? "Rastro do batedor" : "Aviso do laço"))]);
      expect(s.scoutLog, kind).toHaveLength(lista.length);
    }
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
      last = marcoReward(s, stats, i, read, WAYMARKS.length);
      if (i === 0) expect(toasts(last)[0]).toContain(`marco 1 de ${WAYMARKS.length}`);
    }
    expect(s.xp).toBe(12 * MARCO_XP);
    expect(stats.maxFlasks).toBe(before + MARCOS_FLASKS);
    expect(s.items.pocao).toBe(s.maxFlasks);
    expect(toasts(last).join(" ")).toContain("+1 frasco máximo");
  });

  it("os marcos de 12 em diante (postos depois) dão nota e XP, mas nunca frasco: o prêmio não infla nem repete num save que já leu os 12", () => {
    expect(WAYMARKS.length).toBeGreaterThan(MARCOS_CORE);
    const s = createStory();
    const stats = baseStats();
    const before = stats.maxFlasks;
    const read: number[] = Array.from({ length: MARCOS_CORE }, (_, i) => i); // save antigo: os 12 já lidos
    expect(migrateMarcos(s, stats, read, 0)).toEqual([]); // ao carregar: já tinha o prêmio, só ganha a marca
    for (let i = MARCOS_CORE; i < WAYMARKS.length; i++) {
      read.push(i);
      marcoReward(s, stats, i, read, WAYMARKS.length);
      expect(s.notes).toContain(`marco.${i}`);
    }
    expect(stats.maxFlasks).toBe(before);
    expect(s.xp).toBe((WAYMARKS.length - MARCOS_CORE) * MARCO_XP);
  });

  it("QUAISQUER 12 marcos lidos dão o frasco (não só os 12 primeiros), uma vez, e o texto diz que 12 de 18 bastam", () => {
    const s = createStory();
    const stats = baseStats();
    const before = stats.maxFlasks;
    const read: number[] = [];
    const picked = [...Array.from({ length: WAYMARKS.length }, (_, i) => i)].filter((i) => i % 3 !== 0).slice(0, MARCOS_CORE + 1); // pula alguns dos 12 primeiros
    expect(picked.some((i) => i >= MARCOS_CORE)).toBe(true);
    let first: StoryEvent[] = [];
    for (const [n, i] of picked.entries()) {
      read.push(i);
      const ev = marcoReward(s, stats, i, read, WAYMARKS.length);
      if (n === 0) first = ev;
      if (n < MARCOS_CORE - 1) expect(stats.maxFlasks, `antes do ${n + 1}º`).toBe(before);
    }
    expect(stats.maxFlasks).toBe(before + MARCOS_FLASKS); // no 12º, e o 13º não repete
    expect(toasts(first).join(" ")).toContain(`${MARCOS_CORE} de ${WAYMARKS.length} bastam`);
  });

  it("migração ao CARREGAR (`migrateMarcos`): save sem versão e sem prêmio com 12 ou mais lidos ganha o frasco na hora, uma vez; quem já tinha os 12 primeiros só ganha a marca", () => {
    // sem os índices 0 e 1: passou de 12 sem o prêmio da regra antiga
    const noPrize = Array.from({ length: 14 }, (_, i) => i + 2); // 2..15, 14 marcos, a marca nunca foi posta
    const s = createStory();
    const stats = baseStats();
    const before = stats.maxFlasks;
    expect(s.flags[MARCOS_FLAG]).toBeUndefined();
    const ev = migrateMarcos(s, stats, noPrize, 0); // sem nenhuma leitura nova
    expect(stats.maxFlasks).toBe(before + MARCOS_FLASKS);
    expect(s.flags[MARCOS_FLAG]).toBe(true);
    expect(toasts(ev).join(" ")).toContain("+1 frasco máximo");
    expect(migrateMarcos(s, stats, noPrize, 0)).toEqual([]); // carregar de novo não repete (a marca)
    marcoReward(s, stats, 15, [...noPrize, 0], WAYMARKS.length); // nem a leitura seguinte
    expect(stats.maxFlasks).toBe(before + MARCOS_FLASKS);

    // com os 12 primeiros lidos antes (o prêmio veio naquele dia): ganha só a marca, o total de frascos não muda
    const had = Array.from({ length: 13 }, (_, i) => i); // 0..12
    const s2 = createStory();
    const stats2 = baseStats();
    expect(migrateMarcos(s2, stats2, had, 0)).toEqual([]);
    expect(stats2.maxFlasks).toBe(before);
    expect(s2.flags[MARCOS_FLAG]).toBe(true);
    marcoReward(s2, stats2, 13, [...had, 13], WAYMARKS.length);
    expect(stats2.maxFlasks, "e a leitura seguinte não dá outro").toBe(before);

    // menos de 12 lidos: nada a migrar (o prêmio vem na leitura do 12º, pela regra nova)
    const s3 = createStory();
    const stats3 = baseStats();
    expect(migrateMarcos(s3, stats3, [2, 3, 4], 0)).toEqual([]);
    expect(s3.flags[MARCOS_FLAG]).toBeUndefined();
  });

  it("save da versão atual (`MARCOS_RULE`) nunca migra: o prêmio só vem da leitura", () => {
    const s = createStory();
    const stats = baseStats();
    const before = stats.maxFlasks;
    const read = Array.from({ length: 14 }, (_, i) => i + 2);
    expect(migrateMarcos(s, stats, read, MARCOS_RULE)).toEqual([]);
    expect(stats.maxFlasks).toBe(before);
    expect(s.flags[MARCOS_FLAG]).toBeUndefined();
  });

  it("os 12 primeiros dão o frasco em qualquer ordem, mesmo com os novos lidos antes, e uma vez só", () => {
    const s = createStory();
    const stats = baseStats();
    const before = stats.maxFlasks;
    const order = [...Array.from({ length: WAYMARKS.length }, (_, i) => i)].reverse();
    const read: number[] = [];
    for (const i of order) {
      read.push(i);
      marcoReward(s, stats, i, read, WAYMARKS.length);
    }
    expect(stats.maxFlasks).toBe(before + MARCOS_FLASKS);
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

describe("o mel das árvores ocas: só as colmeias de palha curam vida, as novas enchem o fôlego", () => {
  const colmeias = ofKind("colmeia");
  const palha = colmeias.slice(0, COLMEIAS_DE_PALHA);
  const novas = colmeias.slice(COLMEIAS_DE_PALHA);
  const ferido: MinorCtx = { ...ctx, hp: 20 };

  it("as de palha são as seis originais (anteriores à rodada 15) e há ao menos 17 novas", () => {
    expect(palha).toHaveLength(COLMEIAS_DE_PALHA);
    for (const m of palha) expect(m.id, `colmeia#${m.id}`).toBeLessThan(162);
    expect(novas.length).toBeGreaterThanOrEqual(17);
  });

  it("a de palha cura MEL_HEAL (5) de quem está ferido, com o aviso dizendo quanto, e vira XP com a vida cheia", () => {
    expect(MEL_HEAL).toBe(5);
    for (const m of palha) {
      const hurt = minorReward(createStory(), m, all, ferido);
      expect(hurt.effect, `colmeia#${m.id}`).toEqual({ type: "heal", hp: MEL_HEAL });
      expect(toasts(hurt.events).join(" "), `colmeia#${m.id}`).toContain(`+${MEL_HEAL} de vida`);
      const s = createStory();
      const full = minorReward(s, m, all, ctx);
      expect(full.effect, `colmeia#${m.id} com a vida cheia`).toBeNull();
      expect(s.xp, `colmeia#${m.id} XP`).toBeGreaterThanOrEqual(COLMEIA_XP);
    }
  });

  it("a árvore oca nova enche o fôlego e dá XP, ferido ou não, e o aviso não promete vida", () => {
    for (const m of novas) {
      for (const c of [ferido, ctx]) {
        const s = createStory();
        const r = minorReward(s, m, all, c);
        expect(r.effect, `colmeia#${m.id} vida ${c.hp}`).toEqual({ type: "stamina" });
        expect(s.xp, `colmeia#${m.id} XP`).toBeGreaterThanOrEqual(COLMEIA_XP);
        const text = toasts(r.events).join(" ");
        expect(text, `colmeia#${m.id}`).not.toMatch(/de vida/);
        expect(text, `colmeia#${m.id}`).toContain("fôlego");
      }
    }
  });
});
