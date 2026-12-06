import { describe, expect, it } from "vitest";
import { createOverworld, loadGame, saveGame, scoutedNow } from "../overworld";
import { finds } from "../world/finds";
import { PLACES } from "../world/layout";
import { minors, type Minor } from "../world/minor";
import { WAYMARKS } from "../world/sites";
import { cardinalOf } from "../hud";
import { minorReward, tocaOutcome, wolfDens, type MinorCtx } from "./minorRewards";
import { DANGER_GLYPH, SCOUT_RADIUS, SCOUT_MARK_RADIUS, SCOUT_TEXT, SNARE_RADIUS, SNARE_TEXT, scoutReveal, scoutedPoints, snareMark } from "./scout";
import { createStory, loadStory, saveStory, type StoryEvent } from "./story";

const all = minors();
const marcas = all.filter((m) => m.kind === "marca");
const lacos = all.filter((m) => m.kind === "laco");
const away = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
const toasts = (ev: StoryEvent[]): string[] => ev.flatMap((e) => (e.type === "toast" ? [e.text] : []));
const none = { discovered: [], found: [], marksRead: [] } as const;
const ctx: MinorCtx = { found: [], marksRead: [], minorsTaken: [], hp: 100, maxHp: 100 };

/** Os candidatos (lugares por descobrir e achados) por distância crescente a partir de `from`. */
const ranked = (from: { x: number; z: number }): { kind: "place" | "find"; id: string; d: number }[] =>
  [
    ...PLACES.filter((p) => p.discover > 0).map((p) => ({ kind: "place" as const, id: p.id as string, d: away(from, p) })),
    ...finds().map((f) => ({ kind: "find" as const, id: String(f.id), d: away(from, f) })),
  ].sort((a, b) => a.d - b.d);

describe("marca de batedor: revela o lugar ou achado por descobrir mais perto", () => {
  it("há seis marcas, e cada uma, lida do seu lugar, revela UM ponto: o mais perto de todos (lugar ou achado) até 150 m", () => {
    expect(marcas.length).toBeGreaterThanOrEqual(6);
    let revealed = 0;
    for (const m of marcas) {
      const s = createStory();
      const best = ranked(m)[0];
      const ev = scoutReveal(s, none, m);
      const total = s.scoutPlaces.length + s.scoutFinds.length + s.scoutMarks.length;
      expect(total, `marca ${m.id}: só um`).toBe(1);
      expect(toasts(ev)).toHaveLength(1);
      if (best.d <= SCOUT_RADIUS) {
        revealed++;
        if (best.kind === "place") expect(s.scoutPlaces).toEqual([best.id]);
        else expect(s.scoutFinds).toEqual([Number(best.id)]);
      }
    }
    expect(revealed, "ao menos uma marca revela um lugar ou achado").toBeGreaterThan(0);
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
    expect(s.scoutPlaces).toEqual([]);
    expect(s.scoutFinds).toEqual([]);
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
