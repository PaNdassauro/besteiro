import { describe, expect, it } from "vitest";
import {
  createOverworld,
  interact,
  loadGame,
  saveGame,
  stepOverworld,
  type Overworld,
} from "./overworld";
import { NO_INPUT } from "./player";
import { MARCO_XP } from "./rpg/minorRewards";
import { groundAt } from "./world/field";
import { MINOR_LABEL, minors } from "./world/minor";
import { WAYMARKS } from "./world/sites";

const DT = 1 / 120;

function put(s: Overworld, x: number, z: number): void {
  s.player.pos = { x, y: groundAt(x, z), z };
  s.player.vel = { x: 0, y: 0, z: 0 };
}

/** Ninguém por perto atrapalha: afasta os bichos do mundo e dá um passo pro aviso se atualizar. */
function stand(s: Overworld, x: number, z: number): void {
  s.combat.actors = s.combat.actors.filter((a) => a.zone !== "mundo");
  put(s, x, z);
  stepOverworld(s, { ...NO_INPUT, yaw: s.player.yaw, pitch: s.player.pitch }, DT);
}

describe("marcos: ler a inscrição (E)", () => {
  it("de pé junto ao marco o aviso é ler a inscrição; ler dá nota, XP e some o aviso", () => {
    const s = createOverworld();
    const m = WAYMARKS[0];
    stand(s, m.x, m.z + 1.5);
    expect(s.prompt).toMatchObject({ kind: "waymark", id: 0 });
    interact(s);
    expect(s.marksRead).toEqual([0]);
    expect(s.story.notes).toContain("marco.0");
    expect(s.story.xp).toBe(MARCO_XP);
    stepOverworld(s, { ...NO_INPUT, yaw: s.player.yaw, pitch: s.player.pitch }, DT);
    expect(s.prompt).toBeNull();
  });

  it("ler de novo não rende de novo", () => {
    const s = createOverworld();
    s.prompt = { kind: "waymark", label: "", id: 3 };
    interact(s);
    interact(s);
    expect(s.marksRead).toEqual([3]);
    expect(s.story.xp).toBe(MARCO_XP);
  });

  it("os 12 lidos dão o frasco máximo extra, que fica no save", () => {
    const s = createOverworld();
    const before = s.stats.maxFlasks;
    for (let i = 0; i < WAYMARKS.length; i++) {
      s.prompt = { kind: "waymark", label: "", id: i };
      interact(s);
    }
    expect(s.stats.maxFlasks).toBe(before + 1);
    expect(s.story.maxFlasks).toBe(before + 1);
    const back = loadGame(saveGame(s));
    if (!back) throw new Error("save não carregou");
    expect(back.marksRead).toEqual(s.marksRead);
    expect(back.story.maxFlasks).toBe(before + 1);
  });
});

describe("miúdos: pegar (E)", () => {
  it("de pé junto a cada um, o aviso é o do tipo dele; pegar rende e some o aviso", () => {
    for (const kind of ["aljava", "erva", "alforje", "pedra", "toca"] as const) {
      const s = createOverworld();
      const m = minors().find((q) => q.kind === kind);
      if (!m) throw new Error(`sem ${kind}`);
      stand(s, m.x + 0.8, m.z);
      expect(s.prompt, kind).toMatchObject({ kind: "minor", id: m.id, label: MINOR_LABEL[kind] });
      s.story.items.virote = 5;
      s.story.items.pocao = 0;
      const gold = s.story.gold;
      const xp = s.story.xp;
      const bolts = s.story.items.virote;
      interact(s);
      expect(s.minorsTaken).toEqual([m.id]);
      const paid = s.story.gold > gold || s.story.xp > xp || s.story.items.virote > bolts || s.story.items.pocao > 0 || s.story.notes.length > 0;
      expect(paid, `${kind} pagou`).toBe(true);
      stepOverworld(s, { ...NO_INPUT, yaw: s.player.yaw, pitch: s.player.pitch }, DT);
      expect(s.prompt, `${kind}: some o aviso`).toBeNull();
    }
  });

  it("pegar de novo não rende de novo", () => {
    const s = createOverworld();
    const m = minors().find((q) => q.kind === "alforje");
    if (!m) throw new Error("sem alforje");
    s.prompt = { kind: "minor", label: "", id: m.id };
    interact(s);
    const gold = s.story.gold;
    interact(s);
    expect(s.story.gold).toBe(gold);
    expect(s.minorsTaken).toEqual([m.id]);
  });
});

describe("save com marcos lidos e miúdos pegos", () => {
  it("guarda e devolve os dois", () => {
    const s = createOverworld();
    s.marksRead = [1, 5];
    s.minorsTaken = [0, 7, 30];
    const back = loadGame(saveGame(s));
    if (!back) throw new Error("save não carregou");
    expect(back.marksRead).toEqual([1, 5]);
    expect(back.minorsTaken).toEqual([0, 7, 30]);
  });

  it("save de antes dos campos carrega, sem marco lido nem miúdo pego", () => {
    const old = JSON.parse(saveGame(createOverworld())) as Record<string, unknown>;
    delete old.marksRead;
    delete old.minorsTaken;
    const back = loadGame(JSON.stringify(old));
    if (!back) throw new Error("save antigo não carregou");
    expect(back.marksRead).toEqual([]);
    expect(back.minorsTaken).toEqual([]);
  });

  it("índice negativo no save é recusado (entrada de fora passa pelo zod)", () => {
    const bad = JSON.parse(saveGame(createOverworld())) as Record<string, unknown>;
    bad.minorsTaken = [-1];
    expect(loadGame(JSON.stringify(bad))).toBeNull();
  });
});
