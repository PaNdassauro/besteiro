import { describe, expect, it } from "vitest";
import { MID, midGame } from "./midgame";
import { createOverworld, rewardFind } from "./overworld";
import { ACTOR } from "./rpg/actors";
import { T } from "./tuning";
import { finds } from "./world/finds";

describe("jogo pelo meio (?mid)", () => {
  it("passa pelos prêmios de verdade: achado paga ouro, abate dá experiência, e nada fica pendente na tela", () => {
    const s = createOverworld(1);
    const xp0 = s.story.xp;
    const g0 = s.story.gold;
    midGame(s);
    expect(s.found).toHaveLength(MID.found);
    // ouro: o inicial, mais os 140 do meio de jogo, mais o baú de cada achado
    expect(s.story.gold).toBeGreaterThan(g0 + MID.gold);
    expect(s.story.xp - xp0).toBeGreaterThanOrEqual(MID.wolves * ACTOR.lobo.xp);
    expect(s.story.heardHints).toHaveLength(MID.hinted);
    expect(s.story.items.pele).toBe(MID.wolves);
    // não abre com escolha de vantagem nem com fila de avisos por cima do print
    expect(s.story.pendingPerks).toBe(0);
    expect(s.events).toHaveLength(0);
  });

  it("o mirante sobe o fôlego máximo e o fôlego atual acompanha: a barra abre cheia", () => {
    const s = createOverworld(1);
    const mirante = finds().find((f) => f.kind === "mirante");
    if (!mirante) throw new Error("sem mirante");
    s.player.stamina = s.player.maxStamina - 10; // meio cansado: ganha o mesmo tanto do máximo
    rewardFind(s, mirante);
    expect(s.player.maxStamina).toBeGreaterThan(T.stamina);
    expect(s.player.stamina).toBe(s.player.maxStamina - 10);
    const cheio = createOverworld(1);
    rewardFind(cheio, mirante);
    expect(cheio.player.stamina).toBe(cheio.player.maxStamina);
    // e no ?mid, o que quer que o meio de jogo tenha dado, a barra abre cheia
    const m = createOverworld(1);
    midGame(m);
    expect(m.player.stamina).toBe(m.player.maxStamina);
  });

  it("aplicado duas vezes não paga os achados de novo", () => {
    const s = createOverworld(1);
    midGame(s);
    const found = s.found.length;
    midGame(s);
    expect(s.found).toHaveLength(found);
  });
});
