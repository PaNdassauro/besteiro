import { describe, expect, it } from "vitest";
import {
  createOverworld,
  hintedFinds,
  hintedMinors,
  interact,
  loadGame,
  saveGame,
  stepOverworld,
  type Overworld,
} from "./overworld";
import { CARNE_HEAL, COLMEIAS_DE_PALHA, MEL_HEAL, tocaOutcome } from "./rpg/minorRewards";
import { NO_INPUT } from "./player";
import { MARCO_XP } from "./rpg/minorRewards";
import { groundAt } from "./world/field";
import { MINOR_LABEL, minors, type Minor } from "./world/minor";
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

  it("os marcos lidos dão o frasco máximo extra uma vez só, que fica no save", () => {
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
    for (const kind of ["aljava", "erva", "alforje", "pedra", "toca", "laco", "marca"] as const) {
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

describe("tocas e bilhetes no mundo", () => {
  const toca = (o: ReturnType<typeof tocaOutcome>, n = 0): Minor => {
    const m = minors().filter((q) => q.kind === "toca" && tocaOutcome(q) === o)[n];
    if (!m) throw new Error(`sem toca ${o}`);
    return m;
  };
  const lobos = (s: Overworld): number => s.combat.actors.filter((a) => a.kind === "lobo" && a.zone === "mundo" && a.state !== "dead").length;

  it("toca de lobo: um ou dois lobos acordam perto, já alertas, e não renascem nem entram no save", () => {
    for (const [n, esperado] of [[0, 1], [1, 2]] as const) {
      const s = createOverworld();
      s.combat.actors = s.combat.actors.filter((a) => a.zone !== "mundo");
      const m = toca("lobos", n);
      s.prompt = { kind: "minor", label: "", id: m.id };
      interact(s);
      const novos = s.combat.actors.filter((a) => a.kind === "lobo");
      expect(novos, `toca ${n}`).toHaveLength(esperado);
      expect(lobos(s)).toBe(esperado);
      for (const w of novos) {
        expect(w.alerted).toBe(true);
        expect(s.origin[w.id]).toBe(-1);
        expect(Math.hypot(w.pos.x - m.x, w.pos.z - m.z)).toBeLessThan(12);
      }
    }
  });

  it("toca com carne: cura o besteiro ferido (sem passar da vida máxima)", () => {
    const s = createOverworld();
    s.player.hp = s.player.maxHp - 5;
    const m = toca("fuga", 1);
    s.prompt = { kind: "minor", label: "", id: m.id };
    interact(s);
    expect(s.player.hp).toBe(s.player.maxHp);
    const t = createOverworld();
    t.player.hp = 10;
    t.prompt = { kind: "minor", label: "", id: m.id };
    interact(t);
    expect(t.player.hp).toBe(10 + CARNE_HEAL);
  });

  it("mel: a colmeia de palha cura um pouco; a árvore oca enche o fôlego e não mexe na vida", () => {
    const hives = minors().filter((m) => m.kind === "colmeia");
    expect(hives.length).toBeGreaterThan(COLMEIAS_DE_PALHA);
    const s = createOverworld();
    s.player.hp = 10;
    s.player.stamina = 1;
    s.prompt = { kind: "minor", label: "", id: hives[0].id };
    interact(s);
    expect(s.player.hp).toBe(10 + MEL_HEAL);
    expect(s.player.stamina).toBe(1);
    for (const tree of hives.slice(COLMEIAS_DE_PALHA)) {
      const t = createOverworld();
      t.player.hp = 10;
      t.player.stamina = 1;
      t.prompt = { kind: "minor", label: "", id: tree.id };
      interact(t);
      expect(t.player.hp).toBe(10);
      expect(t.player.stamina).toBe(t.player.maxStamina);
      expect(t.minorsTaken).toContain(tree.id);
    }
  });

  it("o bilhete da aljava marca no mapa o alvo do texto, arredondado pra grade, e a pista some quando o lugar é resolvido", () => {
    const s = createOverworld();
    const a = minors().filter((q) => q.kind === "aljava")[1]; // aponta o Mirante da Gralha (achado 1)
    s.prompt = { kind: "minor", label: "", id: a.id };
    interact(s);
    expect(hintedFinds(s).map((h) => h.id)).toEqual([1]);
    s.found.push(1);
    expect(hintedFinds(s)).toHaveLength(0);
  });

  it("o bilhete que abre uma cadeia deixa `*` no miúdo seguinte, que some quando ele é pego", () => {
    const s = createOverworld();
    const irma = minors().filter((q) => q.kind === "aljava")[10]; // aponta o alforje da viajante (id 47)
    s.prompt = { kind: "minor", label: "", id: irma.id };
    interact(s);
    expect(hintedMinors(s).map((h) => h.id)).toEqual([47]);
    s.prompt = { kind: "minor", label: "", id: 47 };
    interact(s);
    expect(hintedMinors(s).map((h) => h.id)).toEqual([67]); // a viajante aponta o esconderijo do irmão
  });

  it("recarregar não pula a toca de lobo: ela só é pega quando os lobos acordados morrem, e o save intacto acorda os lobos de novo", () => {
    const s = createOverworld();
    s.combat.actors = s.combat.actors.filter((a) => a.zone !== "mundo");
    const m = toca("lobos", 1); // acorda dois lobos
    stand(s, m.x + 0.8, m.z);
    expect(s.prompt).toMatchObject({ kind: "minor", id: m.id });
    interact(s);
    expect(s.minorsTaken).not.toContain(m.id);
    expect(s.awakeDens[m.id]).toHaveLength(2);
    // enquanto os lobos vivem o aviso não volta (senão acordariam mais lobos)
    stepOverworld(s, { ...NO_INPUT, yaw: s.player.yaw, pitch: s.player.pitch }, DT);
    expect(s.prompt).toBeNull();
    // salvar e recarregar no meio da briga: a toca está intacta e acorda os lobos outra vez
    const back = loadGame(saveGame(s));
    if (!back) throw new Error("save não carregou");
    expect(back.minorsTaken).not.toContain(m.id);
    expect(back.awakeDens).toEqual({});
    back.combat.actors = back.combat.actors.filter((a) => a.zone !== "mundo");
    expect(lobos(back)).toBe(0); // os lobos acordados não foram pro save
    stand(back, m.x + 0.8, m.z);
    expect(back.prompt).toMatchObject({ kind: "minor", id: m.id });
    interact(back);
    expect(lobos(back)).toBe(2);
  });

  it("matar os lobos da toca a deixa pega, e isso fica no save", () => {
    const s = createOverworld();
    s.combat.actors = s.combat.actors.filter((a) => a.zone !== "mundo");
    const m = toca("lobos", 0);
    s.prompt = { kind: "minor", label: "", id: m.id };
    interact(s);
    const [w] = s.awakeDens[m.id];
    put(s, m.x + 30, m.z + 30);
    stepOverworld(s, { ...NO_INPUT, yaw: s.player.yaw, pitch: s.player.pitch }, DT);
    expect(s.minorsTaken).not.toContain(m.id);
    const wolf = s.combat.actors.find((a) => a.id === w);
    if (!wolf) throw new Error("lobo sumiu");
    wolf.state = "dead";
    stepOverworld(s, { ...NO_INPUT, yaw: s.player.yaw, pitch: s.player.pitch }, DT);
    expect(s.minorsTaken).toContain(m.id);
    expect(s.awakeDens[m.id]).toBeUndefined();
    const back = loadGame(saveGame(s));
    expect(back?.minorsTaken).toContain(m.id);
  });

  it("erva guardada vira frasco assim que a bolsa tem lugar (ao beber), sem colher outra", () => {
    const s = createOverworld();
    s.combat.actors = s.combat.actors.filter((a) => a.zone !== "mundo");
    s.story.herbs = 3;
    s.story.items.pocao = s.story.maxFlasks;
    stepOverworld(s, { ...NO_INPUT, yaw: s.player.yaw, pitch: s.player.pitch }, DT);
    expect(s.story.herbs).toBe(3);
    s.player.hp = s.player.maxHp - 20;
    s.story.items.pocao = s.story.maxFlasks - 1; // bebeu um frasco
    stepOverworld(s, { ...NO_INPUT, yaw: s.player.yaw, pitch: s.player.pitch }, DT);
    expect(s.story.herbs).toBe(0);
    expect(s.story.items.pocao).toBe(s.story.maxFlasks);
  });

  it("save com marcos ouvidos e ervas guardadas devolve os dois", () => {
    const s = createOverworld();
    s.story.heardMarks = [3];
    s.story.heardMinors = [47];
    s.story.herbs = 2;
    const back = loadGame(saveGame(s));
    if (!back) throw new Error("save não carregou");
    expect(back.story.heardMarks).toEqual([3]);
    expect(back.story.heardMinors).toEqual([47]);
    expect(back.story.herbs).toBe(2);
  });
});
