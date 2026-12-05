import { describe, expect, it } from "vitest";
import { MID, midGame } from "./midgame";
import { createOverworld } from "./overworld";
import { ACTOR } from "./rpg/actors";

describe("jogo pelo meio (?mid)", () => {
  it("passa pelos prêmios de verdade: achado paga ouro, abate dá experiência, e nada fica pendente na tela", () => {
    const s = createOverworld(1);
    const xp0 = s.story.xp;
    midGame(s);
    expect(s.found).toHaveLength(MID.found);
    // ouro: 140 de base mais o baú de cada achado
    expect(s.story.gold).toBeGreaterThan(140);
    expect(s.story.xp - xp0).toBeGreaterThanOrEqual(MID.wolves * ACTOR.lobo.xp);
    expect(s.story.heardHints).toHaveLength(MID.hinted);
    expect(s.story.items.pele).toBe(MID.wolves);
    // não abre com escolha de vantagem nem com fila de avisos por cima do print
    expect(s.story.pendingPerks).toBe(0);
    expect(s.events).toHaveLength(0);
  });

  it("aplicado duas vezes não paga os achados de novo", () => {
    const s = createOverworld(1);
    midGame(s);
    const found = s.found.length;
    midGame(s);
    expect(s.found).toHaveLength(found);
  });
});
