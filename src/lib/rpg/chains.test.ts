import { describe, expect, it } from "vitest";
import { NO_INPUT } from "../player";
import { createOverworld, interact, loadGame, rewardFind, saveGame, stepOverworld, type Overworld } from "../overworld";
import { finds } from "../world/finds";
import { minors } from "../world/minor";
import { CHAINS, chainEndingAt, chainReady, concludeChains } from "./chains";
import { minorTarget } from "./minorRewards";
import { CHAIN_FLAG, createStory, NOTES_TITLE, startTalk, viewTalk, type Story } from "./story";

const findOf = (id: number) => {
  const f = finds().find((x) => x.id === id);
  if (!f) throw new Error(`achado ${id} não existe`);
  return f;
};

/** Fala do `mais` de um NPC, com as opções que aparecem agora. */
const maisOptions = (story: Story, npc: "ilse" | "saga" | "hakon"): string[] => viewTalk(story, { npc, node: "mais" }).options.map((o) => o.label);

describe("cadeias: os dados batem com os alvos dos miúdos", () => {
  const all = minors();
  for (const c of CHAINS) {
    it(`${c.id}: aljava → alforje → esconderijo → achado ${c.find}`, () => {
      const [a, b, e] = c.elos.map((id) => all.find((m) => m.id === id));
      expect(a?.kind).toBe("aljava");
      expect(b?.kind).toBe("alforje");
      expect(e?.kind).toBe("toca");
      if (!a || !b || !e) return;
      expect(minorTarget(a, all)).toEqual({ type: "miudo", id: b.id });
      expect(minorTarget(b, all)).toEqual({ type: "miudo", id: e.id });
      expect(minorTarget(e, all)).toEqual({ type: "achado", id: c.find });
      expect(chainEndingAt(findOf(c.find))?.id).toBe(c.id);
    });
  }
});

describe("cadeias: concluir", () => {
  for (const c of CHAINS) {
    it(`${c.id}: chegar ao achado com os três elos dá o objeto, a nota e a fala`, () => {
      const s = createOverworld();
      s.minorsTaken = [...c.elos];
      expect(maisOptions(s.story, c.npc).some((l) => l.startsWith("o remo") || l.startsWith("a carta") || l.startsWith("o anzol"))).toBe(false);
      rewardFind(s, findOf(c.find));
      expect(s.story.items[c.item]).toBe(1);
      expect(s.story.notes).toContain(`fim.${c.id}`);
      expect(NOTES_TITLE(`fim.${c.id}`)).toMatch(/^História concluída/);
      expect(s.story.flags[CHAIN_FLAG[c.id]]).toBe(true);
      // a fala nova aparece, e só agora
      const opts = maisOptions(s.story, c.npc);
      expect(opts.length).toBeGreaterThan(maisOptions(createStory(), c.npc).length);
      const idx = viewTalk(s.story, { npc: c.npc, node: "mais" }).options.findIndex((o) => /^(o remo|a carta|o anzol)/.test(o.label));
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(viewTalk(s.story, startTalk(s.story, c.npc)).options.length).toBeGreaterThan(0);
    });

    it(`${c.id}: chegar ao achado sem os elos dá o prêmio normal e não a conclusão`, () => {
      for (const taken of [[], c.elos.slice(0, 2), [c.elos[0], c.elos[2]]]) {
        const s = createOverworld();
        s.minorsTaken = [...taken];
        expect(chainReady(c, s.minorsTaken)).toBe(false);
        const gold = s.story.gold;
        rewardFind(s, findOf(c.find));
        expect(s.story.gold).toBeGreaterThan(gold);
        expect(s.story.items[c.item]).toBe(0);
        expect(s.story.notes).not.toContain(`fim.${c.id}`);
        expect(s.story.flags[CHAIN_FLAG[c.id]]).toBeUndefined();
      }
    });

    it(`${c.id}: o objeto vem uma vez só`, () => {
      const s = createOverworld();
      s.minorsTaken = [...c.elos];
      rewardFind(s, findOf(c.find));
      rewardFind(s, findOf(c.find));
      expect(s.story.items[c.item]).toBe(1);
    });
  }

  const pegar = (s: Overworld, id: number): void => {
    s.prompt = { kind: "minor", label: "", id };
    interact(s);
  };
  const passo = (s: Overworld): void => {
    stepOverworld(s, { ...NO_INPUT, yaw: s.player.yaw, pitch: s.player.pitch }, 1 / 120);
  };

  for (const c of CHAINS) {
    it(`${c.id}: em qualquer ordem conclui, e só uma vez (achado antes dos elos: o aviso lembra o que se viu lá)`, () => {
      const s = createOverworld();
      s.found.push(c.find);
      rewardFind(s, findOf(c.find)); // achado primeiro, sem elos
      expect(s.story.items[c.item]).toBe(0);
      s.minorsTaken = [c.elos[0], c.elos[1]];
      passo(s);
      expect(s.story.items[c.item]).toBe(0);
      pegar(s, c.elos[2]);
      passo(s);
      expect(s.story.items[c.item]).toBe(1);
      expect(s.story.notes).toContain(`fim.${c.id}`);
      expect(s.story.flags[CHAIN_FLAG[c.id]]).toBe(true);
      // de novo: nada muda
      passo(s);
      passo(s);
      rewardFind(s, findOf(c.find));
      expect(s.story.items[c.item]).toBe(1);
    });

    it(`${c.id}: elos primeiro e achado depois conclui; o aviso só lembra o achado quando ele veio antes`, () => {
      const s = createOverworld();
      s.minorsTaken = [...c.elos];
      passo(s);
      expect(s.story.items[c.item]).toBe(0);
      const texto = (ev: ReturnType<typeof concludeChains>): string => ev.flatMap((e) => (e.type === "toast" ? [e.text] : [])).join(" ");
      const depois = createStory();
      expect(texto(concludeChains(depois, [c.find], c.elos))).toContain("estava na bolsa o tempo todo, sem nome");
      const agora = createStory();
      expect(texto(concludeChains(agora, [c.find], c.elos, c.find))).not.toContain("o tempo todo, sem nome");
      s.found.push(c.find);
      rewardFind(s, findOf(c.find));
      expect(s.story.items[c.item]).toBe(1);
    });

    it(`${c.id}: save antigo com o achado final já pego e elos lidos depois conclui`, () => {
      const s = createOverworld();
      s.found.push(c.find);
      s.minorsTaken = [c.elos[0], c.elos[1]];
      const back = loadGame(saveGame(s));
      if (!back) throw new Error("save não carregou");
      expect(back.story.flags[CHAIN_FLAG[c.id]]).toBeUndefined();
      pegar(back, c.elos[2]);
      passo(back);
      expect(back.story.items[c.item]).toBe(1);
      expect(back.story.flags[CHAIN_FLAG[c.id]]).toBe(true);
    });
  }

  it("a conclusão e o objeto ficam no save", () => {
    const c = CHAINS[0];
    const s = createOverworld();
    s.minorsTaken = [...c.elos];
    rewardFind(s, findOf(c.find));
    const back = loadGame(saveGame(s));
    if (!back) throw new Error("save não carregou");
    expect(back.story.items[c.item]).toBe(1);
    expect(back.story.flags[CHAIN_FLAG[c.id]]).toBe(true);
  });

  it("save de antes dos objetos carrega com zero de cada", () => {
    const old = JSON.parse(saveGame(createOverworld())) as { story: string };
    const story = JSON.parse(old.story) as { items: Record<string, number> };
    for (const c of CHAINS) delete story.items[c.item];
    const back = loadGame(JSON.stringify({ ...old, story: JSON.stringify(story) }));
    if (!back) throw new Error("save antigo não carregou");
    for (const c of CHAINS) expect(back.story.items[c.item]).toBe(0);
  });

  it("os achados finais têm nota própria que não mente pra quem chega de fora", () => {
    for (const c of CHAINS) {
      const s = createOverworld();
      rewardFind(s, findOf(c.find));
      expect(s.story.notes.some((n) => n.endsWith(`.${c.find}`))).toBe(true);
    }
  });
});
