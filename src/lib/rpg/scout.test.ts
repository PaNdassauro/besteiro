import { describe, expect, it } from "vitest";
import { createOverworld, dangersNow, loadGame, saveGame, scoutedNow } from "../overworld";
import { finds } from "../world/finds";
import { PLACES } from "../world/layout";
import { minors, type Minor } from "../world/minor";
import { WAYMARKS } from "../world/sites";
import { cardinalOf } from "../hud";
import { minorReward, tocaOutcome, wolfDens, type MinorCtx } from "./minorRewards";
import { BONE_MAX, BONE_MIN, BONE_TEXT, DANGER_GLYPH, SCOUT_FAR_RADIUS, SCOUT_MARK_RADIUS, SCOUT_MIN_DIST, SCOUT_MIN_EDGE, SCOUT_RADIUS, SCOUT_TEXT, SNARE_RADIUS, SNARE_TEXT, boneReveal, scoutReveal, scoutedPoints, snareMark } from "./scout";
import { PACKS } from "./actors";
import { createStory, journalNotes, loadStory, saveStory, SCOUT_TITLE, type StoryEvent } from "./story";

const all = minors();
const marcas = all.filter((m) => m.kind === "marca");
const lacos = all.filter((m) => m.kind === "laco");
const away = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
const toasts = (ev: StoryEvent[]): string[] => ev.flatMap((e) => (e.type === "toast" ? [e.text] : []));
const none = { discovered: [], found: [], marksRead: [] } as const;
const ctx: MinorCtx = { found: [], marksRead: [], minorsTaken: [], hp: 100, maxHp: 100 };

/** Os candidatos FORA DA VISTA (a mais de 70 m; lugar com a borda de descoberta a mais de 20 m) por distância crescente. */
const ranked = (from: { x: number; z: number }): { kind: "place" | "find"; id: string; d: number }[] =>
  [
    ...PLACES.filter((p) => p.discover > 0 && away(from, p) > SCOUT_MIN_DIST && away(from, p) - p.discover > SCOUT_MIN_EDGE).map((p) => ({ kind: "place" as const, id: p.id as string, d: away(from, p) })),
    ...finds().filter((f) => away(from, f) > SCOUT_MIN_DIST).map((f) => ({ kind: "find" as const, id: String(f.id), d: away(from, f) })),
  ].sort((a, b) => a.d - b.d);
/** O ponto (lugar, achado ou marco) que uma história tem de revelado, na ordem em que entrou. */
const pointOf = (s: ReturnType<typeof createStory>): { x: number; z: number; label: string } => {
  if (s.scoutMarks.length > 0) return { ...WAYMARKS[s.scoutMarks[0]], label: `marco ${s.scoutMarks[0]}` };
  const f = finds().find((q) => q.id === s.scoutFinds[0]);
  if (f) return { x: f.x, z: f.z, label: `achado ${f.id}` };
  const p = PLACES.find((q) => q.id === s.scoutPlaces[0]);
  if (!p) throw new Error("nada revelado");
  return { x: p.x, z: p.z, label: p.id };
};

describe("marca de batedor: revela o lugar ou achado fora da vista mais perto", () => {
  it("há seis marcas, e cada uma, lida do seu lugar, revela UM ponto: o mais perto dentre os fora da vista (lugar ou achado), até 150 m ou, se não há, até 320 m", () => {
    expect(marcas.length).toBeGreaterThanOrEqual(6);
    let revealed = 0;
    for (const m of marcas) {
      const s = createStory();
      const best = ranked(m)[0];
      const ev = scoutReveal(s, none, m);
      const total = s.scoutPlaces.length + s.scoutFinds.length + s.scoutMarks.length;
      expect(total, `marca ${m.id}: só um`).toBe(1);
      expect(toasts(ev)).toHaveLength(1);
      if (best.d <= SCOUT_FAR_RADIUS) {
        revealed++;
        if (best.kind === "place") expect(s.scoutPlaces).toEqual([best.id]);
        else expect(s.scoutFinds).toEqual([Number(best.id)]);
      }
    }
    expect(revealed, "as seis marcas revelam um lugar ou achado").toBe(marcas.length);
  });

  it("numa partida nova cada marca revela algo a mais de 70 m dela (e, se é lugar, com a borda a mais de 20 m); nenhuma repete a outra", () => {
    expect(SCOUT_MIN_DIST).toBe(70);
    expect(SCOUT_MIN_EDGE).toBe(20);
    // lidas na mesma partida (uma depois da outra) e cada uma numa partida nova
    const seq = createStory();
    const seen = new Set<string>();
    for (const m of marcas) {
      const before = { pl: seq.scoutPlaces.length, fi: seq.scoutFinds.length, mk: seq.scoutMarks.length };
      scoutReveal(seq, none, m);
      const fresh = createStory();
      scoutReveal(fresh, none, m);
      const alone = pointOf(fresh);
      expect(away(m, alone), `marca ${m.id} (sozinha): ${alone.label}`).toBeGreaterThan(SCOUT_MIN_DIST);
      const place = PLACES.find((p) => p.id === alone.label);
      if (place) expect(away(m, place) - place.discover, `marca ${m.id}: borda de ${place.id}`).toBeGreaterThan(SCOUT_MIN_EDGE);
      const label = seq.scoutPlaces.length > before.pl ? `lugar ${seq.scoutPlaces.at(-1)}` : seq.scoutFinds.length > before.fi ? `achado ${seq.scoutFinds.at(-1)}` : `marco ${seq.scoutMarks.at(-1)}`;
      expect(seen.has(label), `marca ${m.id} repete ${label}`).toBe(false);
      seen.add(label);
    }
    expect(seen.size).toBe(marcas.length);
  });

  it("nada que a marca revela está à vista dela: o que fica a menos de 70 m (ou um lugar que se descobre a menos de 20 m) é pulado", () => {
    const m = marcas[0];
    const s = createStory();
    for (let i = 0; i < 40; i++) scoutReveal(s, none, m);
    for (const id of s.scoutPlaces) {
      const p = PLACES.find((q) => q.id === id);
      if (!p) throw new Error(id);
      expect(away(m, p)).toBeGreaterThan(SCOUT_MIN_DIST);
      expect(away(m, p) - p.discover).toBeGreaterThan(SCOUT_MIN_EDGE);
    }
    for (const id of s.scoutFinds) {
      const f = finds().find((q) => q.id === id);
      if (!f) throw new Error(String(id));
      expect(away(m, f)).toBeGreaterThan(SCOUT_MIN_DIST);
    }
    for (const i of s.scoutMarks) expect(away(m, WAYMARKS[i])).toBeGreaterThan(SCOUT_MIN_DIST);
    // e as que ficaram de fora existem (senão o filtro não teria o que filtrar)
    expect(finds().some((f) => away(m, f) <= SCOUT_MIN_DIST) || PLACES.some((p) => p.discover > 0 && (away(m, p) <= SCOUT_MIN_DIST || away(m, p) - p.discover <= SCOUT_MIN_EDGE))).toBe(true);
  });

  it("sem nada fora da vista até 150 m o raio cresce (até 320 m) em vez de apontar pro que está debaixo do nariz", () => {
    const m = marcas[0];
    const all150 = ranked(m).filter((c) => c.d <= SCOUT_RADIUS);
    const known = {
      discovered: all150.filter((c) => c.kind === "place").map((c) => c.id as (typeof PLACES)[number]["id"]),
      found: all150.filter((c) => c.kind === "find").map((c) => Number(c.id)),
      marksRead: [] as number[],
    };
    const s = createStory();
    scoutReveal(s, known, m);
    const next = ranked(m).find((c) => !all150.some((a) => a.id === c.id && a.kind === c.kind));
    if (!next) throw new Error("sem ponto além de 150 m");
    expect(next.d).toBeGreaterThan(SCOUT_RADIUS);
    if (next.d <= SCOUT_FAR_RADIUS) expect(pointOf(s).label).toBe(next.kind === "place" ? next.id : `achado ${next.id}`);
    expect(away(m, pointOf(s))).toBeGreaterThan(SCOUT_MIN_DIST);
  });

  it("a segunda marca (lida do mesmo lugar) revela o seguinte mais perto, nunca o mesmo", () => {
    const m = marcas[0];
    const s = createStory();
    const order = ranked(m).filter((c) => c.d <= SCOUT_RADIUS);
    expect(order.length).toBeGreaterThan(2);
    scoutReveal(s, none, m);
    scoutReveal(s, none, m);
    scoutReveal(s, none, m);
    const got = [...s.scoutPlaces, ...s.scoutFinds.map(String)];
    // a ordem em que entraram é a da distância, sem repetir
    const asKey = (c: { kind: string; id: string }): string => `${c.kind}:${c.id}`;
    const seq = s.scoutLog.length;
    expect(seq).toBe(3);
    expect(new Set(got).size).toBe(3);
    const want = order.slice(0, 3).map((c) => (c.kind === "place" ? c.id : c.id));
    expect([...got].sort()).toEqual([...want].sort());
    expect(order.slice(0, 3).map(asKey)).toHaveLength(3);
  });

  it("o rumo da nota é o ponto cardeal certo do ponto revelado", () => {
    const m = marcas[0];
    const s = createStory();
    const [first] = ranked(m);
    const to = first.kind === "place" ? PLACES.find((p) => p.id === first.id) : finds().find((f) => f.id === Number(first.id));
    if (!to) throw new Error("sem alvo");
    const text = toasts(scoutReveal(s, none, m))[0];
    expect(text).toContain(`pro ${cardinalOf(to.x - m.x, to.z - m.z)}`);
    expect(text).toBe(SCOUT_TEXT[first.kind](`pro ${cardinalOf(to.x - m.x, to.z - m.z)}`));
  });

  it("o que o besteiro já conhece não entra: lugar descoberto e achado já revirado são pulados", () => {
    const m = marcas[0];
    const near = ranked(m).filter((c) => c.d <= SCOUT_RADIUS);
    const known = {
      discovered: near.filter((c) => c.kind === "place").map((c) => c.id as (typeof PLACES)[number]["id"]),
      found: near.filter((c) => c.kind === "find").map((c) => Number(c.id)),
      marksRead: [] as number[],
    };
    const s = createStory();
    scoutReveal(s, known, m);
    // nada do que já se conhece, e (os de até 150 m são todos conhecidos) o que sobra está além deles
    for (const id of s.scoutPlaces) expect(known.discovered).not.toContain(id);
    for (const id of s.scoutFinds) expect(known.found).not.toContain(id);
    for (const c of near) expect([...s.scoutPlaces, ...s.scoutFinds.map(String)]).not.toContain(c.id);
  });

  it("se tudo por perto já é conhecido, aponta o marco não lido mais perto; se nem isso, só conta que o batedor não deixou mais nada", () => {
    const m = marcas[0];
    const known = {
      discovered: PLACES.map((p) => p.id),
      found: finds().map((f) => f.id),
      marksRead: [] as number[],
    };
    const s = createStory();
    const ev = scoutReveal(s, known, m);
    const wanted = WAYMARKS.map((w, i) => ({ i, d: away(m, w) })).filter((w) => w.d <= SCOUT_MARK_RADIUS).sort((a, b) => a.d - b.d)[0];
    if (!wanted) throw new Error("sem marco por perto");
    expect(s.scoutMarks).toEqual([wanted.i]);
    expect(toasts(ev)[0]).toBe(SCOUT_TEXT.mark(`pro ${cardinalOf(WAYMARKS[wanted.i].x - m.x, WAYMARKS[wanted.i].z - m.z)}`));
    // todos os marcos por perto já lidos: nada a revelar
    const read = WAYMARKS.map((_, i) => i);
    const s2 = createStory();
    const ev2 = scoutReveal(s2, { ...known, marksRead: read }, m);
    expect(toasts(ev2)).toEqual([SCOUT_TEXT.none]);
    expect(s2.scoutLog).toEqual([{ kind: "marca", text: SCOUT_TEXT.none }]);
  });

  it("os pontos revelados saem de `scoutedPoints` até serem descobertos, achados ou lidos", () => {
    const s = createStory();
    s.scoutPlaces.push(PLACES[1].id);
    s.scoutFinds.push(finds()[0].id);
    s.scoutMarks.push(0);
    expect(scoutedPoints(s, none).map((p) => p.kind)).toEqual(["place", "find", "mark"]);
    const known = { discovered: [PLACES[1].id], found: [finds()[0].id], marksRead: [0] };
    expect(scoutedPoints(s, known)).toEqual([]);
  });

  it("ler a marca pelo prêmio do miúdo não mexe em ouro, frasco nem virote: só XP, nota e a linha do diário", () => {
    const s = createStory();
    const before = { gold: s.gold, pocao: s.items.pocao, virote: s.items.virote };
    for (const m of marcas) minorReward(s, m, all, ctx);
    expect({ gold: s.gold, pocao: s.items.pocao, virote: s.items.virote }).toEqual(before);
    expect(s.scoutLog).toHaveLength(marcas.length);
  });
});

const ossadas = all.filter((m) => m.kind === "ossada");

/** Os achados e lugares por descobrir de `BONE_MIN` a `BONE_MAX` m (lugar com a borda a mais de 20 m), do mais perto ao mais longe. */
const boneRanked = (from: { x: number; z: number }): { kind: "place" | "find"; id: string; x: number; z: number; d: number }[] =>
  [
    ...PLACES.filter((p) => p.discover > 0 && away(from, p) > BONE_MIN && away(from, p) - p.discover > SCOUT_MIN_EDGE).map((p) => ({ kind: "place" as const, id: p.id as string, x: p.x, z: p.z, d: away(from, p) })),
    ...finds().filter((f) => away(from, f) > BONE_MIN).map((f) => ({ kind: "find" as const, id: String(f.id), x: f.x, z: f.z, d: away(from, f) })),
  ]
    .filter((c) => c.d <= BONE_MAX)
    .sort((a, b) => a.d - b.d);

describe("ossada de alce: o focinho do crânio aponta o achado ou lugar por descobrir mais perto (40 a 150 m)", () => {
  it("a faixa é 40 a 150 m", () => {
    expect(BONE_MIN).toBe(40);
    expect(BONE_MAX).toBe(150);
  });

  it("cada ossada do mundo aponta pra algo que existe: o mais perto entre 40 e 150 m, com o ponto cardeal certo no texto", () => {
    expect(ossadas.length).toBeGreaterThanOrEqual(29);
    for (const m of ossadas) {
      const at = `ossada#${m.id} ${m.x},${m.z}`;
      const best = boneRanked(m)[0];
      expect(best, `${at}: há algo a revelar entre 40 e 150 m`).toBeDefined();
      const s = createStory();
      const ev = boneReveal(s, none, m);
      expect(s.scoutPlaces.length + s.scoutFinds.length + s.scoutMarks.length, `${at}: só um`).toBe(1);
      expect(s.scoutMarks, at).toEqual([]);
      if (best.kind === "place") expect(s.scoutPlaces, at).toEqual([best.id]);
      else expect(s.scoutFinds, at).toEqual([Number(best.id)]);
      // existe de verdade, e à distância dita
      const real = best.kind === "place" ? PLACES.find((p) => p.id === best.id) : finds().find((f) => f.id === Number(best.id));
      expect(real, `${at}: o alvo existe`).toBeDefined();
      expect(best.d, at).toBeGreaterThan(BONE_MIN);
      expect(best.d, at).toBeLessThanOrEqual(BONE_MAX);
      // o rumo no texto é o ponto cardeal calculado
      const dir = `pro ${cardinalOf(best.x - m.x, best.z - m.z)}`;
      expect(toasts(ev), at).toEqual([BONE_TEXT[best.kind](dir)]);
      expect(toasts(ev)[0], at).toContain(dir);
      expect(s.scoutLog.at(-1)?.text, `${at}: no diário`).toBe(toasts(ev)[0]);
    }
  });

  it("o texto fala do focinho e do rumo (pro norte, pro sudeste…), sem travessão", () => {
    for (const t of [BONE_TEXT.place("pro norte"), BONE_TEXT.find("pro sudeste"), BONE_TEXT.none]) {
      expect(t).not.toMatch(/[—–]/);
      expect(t).toMatch(/focinho/);
    }
    expect(BONE_TEXT.place("pro norte")).toContain("pro norte");
    expect(BONE_TEXT.find("pro sudeste")).toContain("pro sudeste");
  });

  it("o que o besteiro já conhece não entra, e a segunda ossada do mesmo lugar aponta o seguinte, nunca o mesmo", () => {
    const m = ossadas.find((q) => boneRanked(q).length >= 2);
    if (!m) throw new Error("nenhuma ossada com dois candidatos");
    const [a, b] = boneRanked(m);
    const s = createStory();
    boneReveal(s, none, m);
    boneReveal(s, none, m);
    const got = [...s.scoutPlaces, ...s.scoutFinds.map(String)];
    expect(got).toEqual([a.id, b.id]);
    const known = { discovered: a.kind === "place" ? [a.id as (typeof PLACES)[number]["id"]] : [], found: a.kind === "find" ? [Number(a.id)] : [], marksRead: [] };
    const s2 = createStory();
    boneReveal(s2, known, m);
    expect([...s2.scoutPlaces, ...s2.scoutFinds.map(String)]).toEqual([b.id]);
  });

  it("não aponta o que está a menos de 40 m (já se vê dali): o achado debaixo do nariz é pulado; e sem nada por descobrir, só diz que não sobrou", () => {
    const f = finds()[0];
    const near = { x: f.x + 10, z: f.z };
    const s = createStory();
    boneReveal(s, none, near);
    expect(s.scoutFinds).not.toContain(f.id);
    // tudo já conhecido: nada a revelar, o texto diz isso e o diário o guarda
    const todos = { discovered: PLACES.map((p) => p.id), found: finds().map((q) => q.id), marksRead: [] };
    const s2 = createStory();
    const ev = boneReveal(s2, todos, ossadas[0]);
    expect(toasts(ev)).toEqual([BONE_TEXT.none]);
    expect(s2.scoutPlaces.length + s2.scoutFinds.length).toBe(0);
    expect(s2.scoutLog.at(-1)?.text).toBe(BONE_TEXT.none);
  });

  it("a linha da ossada entra no diário com título próprio (não como rastro do batedor) e sobrevive ao save; tipo de fora é recusado", () => {
    const s = createStory();
    boneReveal(s, none, ossadas[0]);
    expect(s.scoutLog.at(-1)?.kind).toBe("ossada");
    expect(journalNotes(s).at(-1)?.title).toBe(SCOUT_TITLE.ossada);
    expect(new Set(Object.values(SCOUT_TITLE)).size).toBe(3);
    const back = loadStory(saveStory(s));
    expect(back?.scoutLog).toEqual(s.scoutLog);
    const raw = JSON.parse(saveStory(s)) as { scoutLog: { kind: string; text: string }[] };
    raw.scoutLog = [{ kind: "feitico", text: "x" }];
    expect(loadStory(JSON.stringify(raw))).toBeNull();
  });

  it("ler a ossada pelo prêmio do miúdo dá nota, XP e o rumo, e nenhum ouro, frasco nem virote", () => {
    for (const m of ossadas) {
      const s = createStory();
      const base = createStory();
      s.items.virote = 3;
      s.items.pocao = 0;
      const ev = minorReward(s, m, all, ctx).events;
      expect(s.gold, `ossada#${m.id}`).toBe(base.gold);
      expect(s.items.virote, `ossada#${m.id}`).toBe(3);
      expect(s.items.pocao, `ossada#${m.id}`).toBe(0);
      expect(s.xp, `ossada#${m.id}`).toBeGreaterThan(0);
      expect(toasts(ev).some((t) => /focinho do crânio aponta pro /.test(t)), `ossada#${m.id}`).toBe(true);
    }
  });
});

describe("laço de caçador: marca a matilha ou toca de lobo mais perto", () => {
  const dens = wolfDens(all);

  it("as matilhas e as tocas de lobo são as moradas que o laço conhece", () => {
    expect(dens.length).toBeGreaterThan(7);
    expect(dens.length).toBe(7 + all.filter((m) => m.kind === "toca" && tocaOutcome(m) === "lobos").length);
  });

  it("cada laço marca a morada de lobo mais perto (até 200 m) e só ela, com o rumo certo; o sinal é `%`", () => {
    expect(DANGER_GLYPH).toBe("%");
    let marked = 0;
    for (const m of lacos) {
      const s = createStory();
      const nearest = [...dens].sort((a, b) => away(m, a) - away(m, b))[0];
      const ev = snareMark(s, m, dens);
      if (away(m, nearest) <= SNARE_RADIUS) {
        marked++;
        expect(s.dangers, `laço ${m.id}`).toEqual([{ x: nearest.x, z: nearest.z }]);
        expect(toasts(ev)[0]).toBe(SNARE_TEXT.marked(`pro ${cardinalOf(nearest.x - m.x, nearest.z - m.z)}`));
      } else {
        expect(s.dangers).toEqual([]);
        expect(toasts(ev)).toEqual([SNARE_TEXT.empty]);
      }
    }
    expect(marked).toBeGreaterThan(0);
  });

  it("segundo laço perto da mesma matilha marca a seguinte; sem repetir, e se todas já estão marcadas só repete a notícia", () => {
    const m = lacos[0];
    const s = createStory();
    const near = dens.filter((d) => away(m, d) <= SNARE_RADIUS).sort((a, b) => away(m, a) - away(m, b));
    snareMark(s, m, dens);
    snareMark(s, m, dens);
    expect(s.dangers.length).toBe(Math.min(2, near.length));
    for (let i = 0; i < near.length + 1; i++) snareMark(s, m, dens);
    expect(s.dangers).toHaveLength(near.length);
    expect(toasts(snareMark(s, m, dens))).toEqual([SNARE_TEXT.known]);
  });

  it("sem matilha a menos de 200 m o laço está vazio há muito tempo", () => {
    const s = createStory();
    const ev = snareMark(s, { x: 0, z: 0 }, [{ x: 1000, z: 1000 }]);
    expect(toasts(ev)).toEqual([SNARE_TEXT.empty]);
    expect(s.dangers).toEqual([]);
  });

  it("não mexe em ouro, frasco nem virote", () => {
    const s = createStory();
    const before = { gold: s.gold, pocao: s.items.pocao, virote: s.items.virote };
    for (const m of lacos) minorReward(s, m, all, ctx);
    expect({ gold: s.gold, pocao: s.items.pocao, virote: s.items.virote }).toEqual(before);
  });
});

describe("salvar: o que marcas e laços revelaram entra no save (zod, padrão vazio pro save antigo)", () => {
  it("a história guarda e devolve os pontos revelados, os perigos e o diário", () => {
    const s = createStory();
    scoutReveal(s, none, marcas[0]);
    snareMark(s, lacos[0], wolfDens(all));
    const back = loadStory(saveStory(s));
    expect(back?.scoutLog).toEqual(s.scoutLog);
    expect(back?.scoutFinds).toEqual(s.scoutFinds);
    expect(back?.scoutPlaces).toEqual(s.scoutPlaces);
    expect(back?.dangers).toEqual(s.dangers);
  });

  it("save antigo (sem os campos) carrega com tudo vazio; campo torto vira save inválido", () => {
    const old = JSON.parse(saveStory(createStory())) as Record<string, unknown>;
    for (const k of ["scoutPlaces", "scoutFinds", "scoutMarks", "dangers", "scoutLog"]) delete old[k];
    const back = loadStory(JSON.stringify(old));
    expect(back).not.toBeNull();
    expect(back?.scoutLog).toEqual([]);
    expect(back?.dangers).toEqual([]);
    expect(back?.scoutMarks).toEqual([]);
    expect(loadStory(JSON.stringify({ ...old, dangers: [{ x: "a", z: 1 }] }))).toBeNull();
    expect(loadStory(JSON.stringify({ ...old, scoutLog: [{ kind: "outro", text: "x" }] }))).toBeNull();
  });

  it("o jogo todo: salvar e carregar mantém o que foi revelado; um save sem os campos carrega", () => {
    const w = createOverworld();
    scoutReveal(w.story, none, marcas[0]);
    snareMark(w.story, lacos[0], wolfDens(all));
    const back = loadGame(saveGame(w));
    expect(back?.story.scoutLog).toEqual(w.story.scoutLog);
    expect(back?.story.dangers).toEqual(w.story.dangers);
    expect(scoutedNow(back ?? w)).toEqual(scoutedNow(w));
    // save antigo: tira os campos da história
    const raw = JSON.parse(saveGame(w)) as { story: string };
    const story = JSON.parse(raw.story) as Record<string, unknown>;
    for (const k of ["scoutPlaces", "scoutFinds", "scoutMarks", "dangers", "scoutLog"]) delete story[k];
    raw.story = JSON.stringify(story);
    const old = loadGame(JSON.stringify(raw));
    expect(old?.story.scoutLog).toEqual([]);
    expect(old?.story.dangers).toEqual([]);
  });
});

describe("no jogo: ler a marca e examinar o laço pela tecla de interagir", () => {
  const minorOf = (kind: Minor["kind"]): Minor => {
    const m = all.find((q) => q.kind === kind);
    if (!m) throw new Error(kind);
    return m;
  };
  it("a marca lida entra em `scoutedNow` (mapa e bússola) e no diário", () => {
    const w = createOverworld();
    const m = minorOf("marca");
    // o mesmo prêmio que a tecla aplica
    const ev = minorReward(w.story, m, all, { found: w.found, marksRead: w.marksRead, minorsTaken: w.minorsTaken, hp: 100, maxHp: 100, discovered: w.discovered });
    expect(toasts(ev.events).length).toBeGreaterThan(1);
    expect(scoutedNow(w).length).toBe(1);
  });
});

describe("o sinal do laço no mapa", () => {
  it("`%` não existe em nenhum outro lugar do mapa (relevo, estradas, lugares): quem o vê sabe que é perigo", async () => {
    const { renderMap } = await import("./map");
    const rows = renderMap({ cols: 110, rows: 40, discovered: [], player: { x: 0, z: 0, yaw: 0 } });
    expect(rows.join("")).not.toContain(DANGER_GLYPH);
    const marked = renderMap({ cols: 110, rows: 40, discovered: [], player: { x: 0, z: 0, yaw: 0 }, markers: [{ x: 120, z: 120, glyph: DANGER_GLYPH }] });
    expect(marked.join("")).toContain(DANGER_GLYPH);
  });
});

describe("o `%` do mapa some quando o perigo acabou", () => {
  const dens = wolfDens(all);
  const markAll = (s: ReturnType<typeof createOverworld>): void => {
    for (const d of dens) s.story.dangers.push({ x: d.x, z: d.z });
  };

  it("com tudo vivo, todas as moradas marcadas continuam no mapa (cada matilha tem lobo de pé em casa)", () => {
    const s = createOverworld();
    markAll(s);
    for (const [x, z] of PACKS) {
      expect(
        s.combat.actors.some((a) => a.kind === "lobo" && a.zone === "mundo" && a.state !== "dead" && a.home.x === x && a.home.z === z),
        `matilha ${x},${z} sem lobo`,
      ).toBe(true);
    }
    expect(dangersNow(s)).toHaveLength(dens.length);
  });

  it("matilha com todos os lobos caídos sai do mapa; basta um de pé pra ela ficar, e quando eles voltam o `%` volta", () => {
    const s = createOverworld();
    markAll(s);
    const [x, z] = PACKS[0];
    const pack = s.combat.actors.filter((a) => a.kind === "lobo" && a.home.x === x && a.home.z === z);
    expect(pack.length).toBeGreaterThan(1);
    for (const w of pack.slice(1)) w.state = "dead";
    expect(dangersNow(s)).toHaveLength(dens.length);
    pack[0].state = "dead";
    const left = dangersNow(s);
    expect(left).toHaveLength(dens.length - 1);
    expect(left.some((d) => d.x === x && d.z === z)).toBe(false);
    for (const w of pack) w.state = "idle";
    expect(dangersNow(s)).toHaveLength(dens.length);
  });

  it("toca de lobo esvaziada (pega) sai do mapa; a que acordou lobos só sai quando eles morrem", () => {
    const s = createOverworld();
    markAll(s);
    const toca = all.find((m) => m.kind === "toca" && tocaOutcome(m) === "lobos");
    if (!toca) throw new Error("sem toca de lobo");
    s.awakeDens[toca.id] = [s.combat.actors.find((a) => a.kind === "lobo" && a.state !== "dead")?.id ?? -1];
    expect(dangersNow(s).some((d) => d.x === toca.x && d.z === toca.z)).toBe(true);
    delete s.awakeDens[toca.id];
    s.minorsTaken.push(toca.id);
    expect(dangersNow(s).some((d) => d.x === toca.x && d.z === toca.z)).toBe(false);
    expect(dangersNow(s)).toHaveLength(dens.length - 1);
  });

  it("só filtra o que já estava marcado: sem marca nenhuma o mapa não ganha `%`, e o save/registro das marcas não muda", () => {
    const s = createOverworld();
    expect(dangersNow(s)).toEqual([]);
    s.story.dangers.push({ x: 1234, z: 5678 }); // ponto desconhecido: fica como está
    expect(dangersNow(s)).toEqual([{ x: 1234, z: 5678 }]);
    const before = s.story.dangers.length;
    dangersNow(s);
    expect(s.story.dangers).toHaveLength(before);
  });
});
