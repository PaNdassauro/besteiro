import { describe, expect, it } from "vitest";
import { DAY_SECONDS } from "./daylight";
import { hurtDragon, hurtPlayer } from "./game";
import {
  chooseDialogue,
  choosePerk,
  createOverworld,
  DUEL_TRIGGER,
  HINT_GRID,
  hintedFinds,
  hurtWorld,
  interact,
  loadGame,
  respawn,
  respawnsAt,
  saveGame,
  shrines,
  shrineSpent,
  SHRINE_REFILL_MAX,
  SHRINE_RENEW_SECONDS,
  stepOverworld,
  type WorldEvent,
  summit,
  type Overworld,
} from "./overworld";
import { NO_INPUT, type Input } from "./player";
import { DRAGON_GOLD, dragonGold, dragonXp, MANOPLA_MULT, SCALE_ARMOR_MULT, scalesHeld, scalesOwed, SCALE_ARMOR_TIERS, SCALE_DEBT_MAX, startTalk, npcs, trophies } from "./rpg/story";
import { MARCOS_FLAG, MARCOS_FLASKS, MARCOS_RULE } from "./rpg/minorRewards";
import { baseStats, HEAVY_BONUS, PERK, UPGRADES } from "./upgrades";
import { barrowDoor, crypt, CRYPT_Y } from "./world/crypt";
import { groundAt } from "./world/field";
import { finds, type FindKind } from "./world/finds";
import { place } from "./world/layout";

const DT = 1 / 120;

function run(s: Overworld, n: number): void {
  const inp: Input = { ...NO_INPUT, yaw: s.player.yaw, pitch: s.player.pitch };
  for (let i = 0; i < n; i++) stepOverworld(s, inp, DT);
}

function put(s: Overworld, x: number, z: number): void {
  s.player.pos = { x, y: groundAt(x, z), z };
  s.player.vel = { x: 0, y: 0, z: 0 };
}

const calm = (s: Overworld): void => {
  s.combat.actors = s.combat.actors.filter((a) => a.zone !== "mundo");
};

/** Um mundo calmo com ouro, no mesmo ponto da estrada, pronto pra morrer. */
function rich(gold: number): Overworld {
  const s = createOverworld();
  calm(s);
  s.story.gold = gold;
  put(s, 30, 250);
  return s;
}

function startFirstDuel(s: Overworld): void {
  const c = summit();
  s.story.quests.linhagem.stage = 4;
  put(s, c.x + 1, c.z + 1);
  run(s, 2);
  interact(s);
  run(s, 2);
  if (s.zone !== "duelo") throw new Error("o duelo não começou");
}

const ambushers = (s: Overworld): Overworld["combat"]["actors"] => s.combat.actors.filter((a) => s.origin[a.id] === -1 && a.state !== "dead");

function giveLetter(s: Overworld, warnedFirst = false): void {
  if (warnedFirst) {
    s.talk = startTalk(s.story, "hakon");
    chooseDialogue(s, 0); // "Alguma notícia da estrada?" (a primeira opção que aparece antes da carta)
  }
  s.talk = startTalk(s.story, "ilse");
  chooseDialogue(s, 0); // "Levo a carta."
}

describe("salvar não escapa da morte nem do duelo", () => {
  it("salvar na tela de morte e recarregar dá exatamente o que respawn daria: taxa, saco, vida cheia, longe do corpo", () => {
    const a = rich(100);
    const b = rich(100);
    hurtWorld(a, 9999);
    hurtWorld(b, 9999);
    expect(a.dead).toBe(true);
    const saved = saveGame(a);
    respawn(b);

    const back = loadGame(saved);
    if (!back) throw new Error("o save não carregou");
    expect(back.story.gold).toBe(b.story.gold);
    expect(back.story.gold).toBe(75);
    expect(back.sack).toEqual(b.sack);
    expect(back.sack?.gold).toBe(25);
    expect(back.player.hp).toBe(back.player.maxHp);
    expect(Math.hypot(back.player.pos.x - b.player.pos.x, back.player.pos.z - b.player.pos.z)).toBeLessThan(1);
    // não ficou onde morreu, com o ouro todo
    expect(Math.hypot(back.player.pos.x - 30, back.player.pos.z - 250)).toBeGreaterThan(5);
    expect(back.story.gold + (back.sack?.gold ?? 0)).toBeLessThanOrEqual(100);
  });

  it("morto na cripta: o saco fica onde ele caiu, dentro da cripta (com a zona no save), e quem já conheceu a vila acorda perto de Odila", () => {
    const s = createOverworld();
    calm(s);
    s.discovered.push("vau");
    s.story.gold = 80;
    s.zone = "cripta";
    const c = crypt();
    const spot = { x: c.altar.x, z: c.altar.z + c.altar.r + 2 }; // longe da escada de saída
    s.player.pos = { x: spot.x, y: CRYPT_Y, z: spot.z };
    hurtWorld(s, 9999);
    const back = loadGame(saveGame(s));
    if (!back) throw new Error("o save não carregou");
    expect(back.sack?.gold).toBe(20);
    expect(back.sack?.zone).toBe("cripta");
    expect(Math.hypot((back.sack?.x ?? 0) - spot.x, (back.sack?.z ?? 0) - spot.z)).toBeLessThan(12);
    expect(crypt().colliders.blocked(back.sack?.x ?? 0, back.sack?.z ?? 0, 0.6)).toBe(false);
    const odila = npcs().find((n) => n.id === "odila");
    expect(Math.hypot(back.player.pos.x - (odila?.x ?? 0), back.player.pos.z - (odila?.z ?? 0))).toBeLessThan(8);
  });

  it("o saco da cripta só aparece como prompt lá dentro, e a bolsa o recebe", () => {
    const s = createOverworld();
    calm(s);
    s.story.gold = 80;
    s.zone = "cripta";
    const c = crypt();
    s.player.pos = { x: c.altar.x, y: CRYPT_Y, z: c.altar.z + c.altar.r + 2 };
    s.combat.actors = s.combat.actors.filter((a) => a.zone !== "cripta");
    hurtWorld(s, 9999);
    respawn(s);
    expect(s.zone).toBe("mundo");
    expect(s.sack?.zone).toBe("cripta");
    const sack = s.sack;
    if (!sack) throw new Error("sem saco");
    // no vale, mesmo nas mesmas coordenadas, não há saco pra pegar
    put(s, sack.x, sack.z);
    run(s, 1);
    expect(s.prompt?.kind).not.toBe("sack");
    // dentro da cripta, ao lado dele, há
    s.zone = "cripta";
    s.player.pos = { x: sack.x, y: CRYPT_Y, z: sack.z };
    run(s, 1);
    expect(s.prompt?.kind).toBe("sack");
    const before = s.story.gold;
    interact(s);
    expect(s.story.gold).toBe(before + sack.gold);
    expect(s.sack).toBeNull();
  });

  it("salvar no meio do duelo (fechar a aba) vale como perder: mesma taxa e mesmo saco de uma derrota, longe do cume", () => {
    const a = rich(40);
    const b = rich(40);
    startFirstDuel(a);
    startFirstDuel(b);
    expect(a.zone).toBe("duelo");
    const saved = saveGame(a);

    if (!b.duel) throw new Error("sem duelo");
    hurtPlayer(b.duel, 1e9);
    run(b, 2);
    respawn(b);

    const back = loadGame(saved);
    if (!back) throw new Error("o save não carregou");
    expect(back.story.gold).toBe(b.story.gold);
    expect(back.story.gold).toBe(30);
    expect(back.sack?.gold).toBe(10);
    expect(back.sack).toEqual(b.sack);
    expect(back.dragons).toBe(0);
    const c = summit();
    // fugir do duelo fechando a aba não deixa o besteiro com a vida e o ouro intactos nem junto do dragão
    expect(Math.hypot(back.player.pos.x - c.x, back.player.pos.z - c.z)).toBeGreaterThan(DUEL_TRIGGER);
    expect(back.player.hp).toBe(back.player.maxHp);
  });

  it("regra: a Pedra acordada soma 8 ao virote no duelo, por cima dos reforços de Bram (sem a Pedra, nada muda)", () => {
    const duelDamage = (acordada: boolean, bonus: number): number => {
      const s = rich(40);
      s.story.flags.pedraAcordada = acordada;
      s.story.boltBonus = bonus;
      s.stats.boltDamage = 16;
      startFirstDuel(s);
      if (!s.duel) throw new Error("sem duelo");
      return s.duel.stats.boltDamage;
    };
    expect(duelDamage(true, 0)).toBe(24); // só a missão principal: 16 + 8
    expect(duelDamage(false, 0)).toBe(16); // sem a Pedra entregue, nada muda
    expect(duelDamage(true, 12)).toBe(36); // os 3 reforços continuam valendo: 16 + 12 + 8
  });

  it("duelo vencido (o dragão ainda caindo) não é derrota: sem taxa", () => {
    const s = rich(40);
    startFirstDuel(s);
    if (!s.duel) throw new Error("sem duelo");
    hurtDragon(s.duel, 1e9);
    run(s, 2);
    expect(s.dragons).toBe(1);
    const gold = s.story.gold;
    const back = loadGame(saveGame(s));
    if (!back) throw new Error("o save não carregou");
    expect(back.story.gold).toBe(gold);
    expect(back.sack).toBeNull();
    expect(back.dragons).toBe(1);
  });

  it("vivo no mundo, salvar não muda o ouro nem o saco", () => {
    const s = rich(100);
    s.sack = { x: 1, z: 2, gold: 7, zone: "mundo" };
    const back = loadGame(saveGame(s));
    expect(back?.story.gold).toBe(100);
    expect(back?.sack).toEqual({ x: 1, z: 2, gold: 7, zone: "mundo" });
  });
});

describe("morrer de novo antes de buscar o saco", () => {
  it("o saco velho se perde: fica só o da última morte", () => {
    const s = rich(100);
    hurtWorld(s, 9999);
    respawn(s);
    expect(s.sack?.gold).toBe(25);
    expect(s.story.gold).toBe(75);
    // morre outra vez longe do saco, sem buscá-lo
    calm(s);
    put(s, -100, 200);
    s.player.iframes = 0;
    hurtWorld(s, 9999);
    respawn(s);
    expect(s.story.gold).toBe(57);
    expect(s.sack?.gold).toBe(18);
    // os 25 do saco velho se foram: 100 no começo, 75 entre bolsa e saco
    expect(s.story.gold + (s.sack?.gold ?? 0)).toBe(100 - 25);
  });

  it("sem ouro a perder, o saco velho some do mesmo jeito (e não vira vantagem)", () => {
    const s = rich(100);
    hurtWorld(s, 9999);
    respawn(s);
    s.story.gold = 3;
    s.player.iframes = 0;
    hurtWorld(s, 9999);
    respawn(s);
    expect(s.sack).toBeNull();
    expect(s.story.gold).toBe(3);
  });
});

describe("a emboscada sobrevive ao recarregar", () => {
  it("salvar com a tocaia armada recria os três; abatidos continuam abatidos", () => {
    const s = createOverworld();
    giveLetter(s);
    expect(s.story.flags.emboscada).toBe(true);
    const mine = ambushers(s);
    expect(mine.map((a) => a.kind).sort()).toEqual(["arqueiro", "bandido", "bandido"]);

    const back = loadGame(saveGame(s));
    if (!back) throw new Error("o save não carregou");
    const again = ambushers(back);
    expect(again.map((a) => a.kind).sort()).toEqual(["arqueiro", "bandido", "bandido"]);
    for (const a of mine) {
      expect(again.some((b) => b.kind === a.kind && Math.hypot(b.home.x - a.home.x, b.home.z - a.home.z) < 0.01)).toBe(true);
    }

    // abate um: salvar de novo recria dois; abate todos: nenhum
    mine[0].state = "dead";
    const two = loadGame(saveGame(s));
    expect(two && ambushers(two)).toHaveLength(2);
    for (const a of mine) a.state = "dead";
    const none = loadGame(saveGame(s));
    expect(none && ambushers(none)).toHaveLength(0);
    expect(none?.story.flags.emboscada).toBe(true);
  });

  it("quem da tocaia renasce com origem -1: nunca volta depois de morto", () => {
    const s = createOverworld();
    giveLetter(s);
    const back = loadGame(saveGame(s));
    if (!back) throw new Error("o save não carregou");
    expect(Object.values(back.origin).filter((o) => o === -1)).toHaveLength(3);
    expect(back.fallen).toHaveLength(0);
  });

  it("save de antes do campo `ambush` carrega, sem tocaia", () => {
    const s = createOverworld();
    giveLetter(s);
    const old = JSON.parse(saveGame(s)) as Record<string, unknown>;
    delete old.ambush;
    const back = loadGame(JSON.stringify(old));
    if (!back) throw new Error("save antigo não carregou");
    expect(ambushers(back)).toHaveLength(0);
  });

  it("se Hakon avisou antes, a tocaia tem um bandido a menos", () => {
    const s = createOverworld();
    giveLetter(s, true);
    expect(s.story.flags.hakonAvisou).toBe(true);
    expect(ambushers(s).map((a) => a.kind).sort()).toEqual(["arqueiro", "bandido"]);
  });

  it("save antigo inteiro (sem nenhum campo novo, nem na história) ainda carrega", () => {
    const s = createOverworld();
    const old = JSON.parse(saveGame(s)) as { story: string } & Record<string, unknown>;
    delete old.ambush;
    const story = JSON.parse(old.story) as Record<string, unknown>;
    delete story.maxFlasks;
    delete story.heardHints;
    delete story.notes;
    delete (story.items as Record<string, unknown>).moeda;
    old.story = JSON.stringify(story);
    const back = loadGame(JSON.stringify(old));
    expect(back?.story.maxFlasks).toBe(3);
    expect(back?.story.heardHints).toEqual([]);
  });
});

describe("poções: teto, santuário e frasco extra", () => {
  it("o santuário da encruzilhada enche os frascos até o teto, e some o prompt com a bolsa cheia", () => {
    const s = createOverworld();
    calm(s);
    const sh = shrines().map((k) => ({ k, d: Math.hypot(k.x - place("encruzilhada").x, k.z - place("encruzilhada").z) })).sort((a, b) => a.d - b.d)[0].k;
    put(s, sh.x + 1.2, sh.z + 1.2);
    s.story.items.pocao = 1;
    run(s, 1);
    expect(s.prompt?.kind).toBe("shrine");
    interact(s);
    expect(s.story.items.pocao).toBe(3);
    run(s, 1);
    expect(s.prompt?.kind).not.toBe("shrine");
  });

  it("no santuário da vila quem está mais perto leva a tecla: Odila ou a água", () => {
    const s = createOverworld();
    calm(s);
    s.story.items.pocao = 0;
    const odila = npcs().find((n) => n.id === "odila");
    if (!odila) throw new Error("sem Odila");
    const sh = shrines().sort((a, b) => Math.hypot(a.x - odila.x, a.z - odila.z) - Math.hypot(b.x - odila.x, b.z - odila.z))[0];
    // colado na água, do lado oposto a Odila
    const dx = sh.x - odila.x;
    const dz = sh.z - odila.z;
    const len = Math.hypot(dx, dz);
    put(s, sh.x + (dx / len) * 0.8, sh.z + (dz / len) * 0.8);
    run(s, 1);
    expect(s.prompt?.kind).toBe("shrine");
    // colado em Odila, ela fala
    put(s, odila.x + 0.5, odila.z + 0.5);
    run(s, 1);
    expect(s.prompt?.kind).toBe("npc");
  });

  it("vantagem 'frasco extra' sobe o teto pra 4 e vem com um frasco cheio, em vez de duas poções soltas", () => {
    const s = createOverworld();
    calm(s);
    s.story.items.pocao = 3;
    s.story.pendingPerks = 1;
    s.perkOffers = ["flask"];
    expect(choosePerk(s, 0)).toBe(true);
    expect(s.stats.maxFlasks).toBe(4);
    expect(s.story.maxFlasks).toBe(4);
    expect(s.story.items.pocao).toBe(4);
    // vazio: o santuário dá no máximo SHRINE_REFILL_MAX (3), mesmo com a bolsa de 4; o resto é comprado ou achado
    s.story.items.pocao = 0;
    const sh = shrines()[0];
    put(s, sh.x + 0.8, sh.z + 0.8);
    s.prompt = { kind: "shrine", label: "" };
    interact(s);
    expect(s.story.items.pocao).toBe(SHRINE_REFILL_MAX);
    expect(SHRINE_REFILL_MAX).toBe(3);
  });

  it("o teto maior sobrevive ao salvar e carregar", () => {
    const s = createOverworld();
    s.stats.maxFlasks = 5;
    s.story.maxFlasks = 5;
    s.story.items.pocao = 5;
    const back = loadGame(saveGame(s));
    expect(back?.story.maxFlasks).toBe(5);
    expect(back?.story.items.pocao).toBe(5);
    expect(back?.player.flasks).toBe(5);
  });
});

describe("baú: só sai o que cabe", () => {
  const open = (s: Overworld): void => {
    s.prompt = { kind: "chest", label: "", id: 0 };
    interact(s);
  };

  it("com bolsa e aljava cheias e a besta no máximo, o baú só dá ouro (dois sorteios)", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const s = createOverworld(seed);
      s.story.items.pocao = s.story.maxFlasks;
      s.story.items.virote = s.story.maxBolts;
      s.story.boltBonus = 12;
      const before = { ...s.story.items };
      const gold = s.story.gold;
      open(s);
      expect(s.story.items, `semente ${seed}`).toEqual(before);
      expect(s.story.gold - gold, `semente ${seed}`).toBeGreaterThanOrEqual(12);
      expect(s.story.gold - gold).toBeLessThanOrEqual(36);
    }
  });

  it("aljava com menos de dez de folga nunca recebe virotes do baú, e a poção respeita o teto", () => {
    let potions = 0;
    let ore = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const s = createOverworld(seed);
      s.story.items.virote = 35;
      s.story.items.pocao = 2;
      open(s);
      expect(s.story.items.virote).toBe(35);
      expect(s.story.items.pocao).toBeLessThanOrEqual(3);
      potions += s.story.items.pocao - 2;
      ore += s.story.items.minerio;
    }
    expect(potions).toBeGreaterThan(40);
    expect(ore).toBeGreaterThan(20);
  });

  it("com tudo livre, aparecem os três itens", () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 200; seed++) {
      const s = createOverworld(seed);
      s.story.items.virote = 10;
      s.story.items.pocao = 0;
      open(s);
      if (s.story.items.pocao > 0) seen.add("pocao");
      if (s.story.items.virote > 10) seen.add("virote");
      if (s.story.items.minerio > 0) seen.add("minerio");
    }
    expect([...seen].sort()).toEqual(["minerio", "pocao", "virote"]);
  });
});

describe("renascer: só bando de mata e bandido de estrada voltam", () => {
  it("respawnsAt: matilhas e a tocaia da estrada sim; forte, mina, túmulo e cripta não", () => {
    const s = createOverworld();
    const rows = s.combat.actors.map((a) => ({ kind: a.kind, zone: a.zone, back: respawnsAt(a.kind, a.home.x, a.home.z), a }));
    for (const r of rows.filter((x) => x.kind === "chefe" || x.kind === "morto" || x.kind === "guardiao")) expect(r.back, r.kind).toBe(false);
    for (const r of rows.filter((x) => x.kind === "lobo")) expect(r.back, "lobo").toBe(true);
    const forte = place("forte");
    const mina = place("mina");
    const men = rows.filter((x) => x.kind === "bandido" || x.kind === "arqueiro");
    for (const r of men) {
      const nearGarrison = [forte, mina].some((p) => Math.hypot(p.x - r.a.home.x, p.z - r.a.home.z) < 60);
      expect(r.back, `${r.kind} em ${r.a.home.x.toFixed(0)},${r.a.home.z.toFixed(0)}`).toBe(!nearGarrison);
    }
    // sobra só a tocaia da estrada: 2 bandidos e 1 arqueiro
    expect(men.filter((r) => r.back)).toHaveLength(3);
    expect(men.filter((r) => !r.back)).toHaveLength(5 + 3 + 2);
  });

  it("dois dias depois, longe dali, a guarnição do forte e os bandidos da mina continuam abatidos e a matilha volta", () => {
    const s = createOverworld();
    calm(s);
    const fort = place("forte");
    const mine = place("mina");
    const kinds: [string, number, number, "bandido" | "chefe" | "lobo"][] = [
      ["forte", fort.x + 8, fort.z, "bandido"],
      ["chefe", fort.x, fort.z - 6, "chefe"],
      ["mina", mine.x, mine.z + 25, "bandido"],
      ["estrada", 100, -30, "bandido"],
      ["mata", -150, 20, "lobo"],
    ];
    kinds.forEach(([, x, z, kind], i) => s.fallen.push({ origin: 1000 + i, kind, x, z, t: 0 }));
    s.time = 2 * DAY_SECONDS + 100;
    put(s, -200, 250); // longe de todos
    run(s, 2);
    const alive = s.combat.actors.filter((a) => a.zone === "mundo");
    expect(alive.map((a) => a.kind).sort()).toEqual(["bandido", "lobo"]);
    expect(s.fallen.map((f) => f.origin).sort()).toEqual([1000, 1001, 1002]);
  });
});

describe("pistas no mapa", () => {
  it("só os achados ouvidos e ainda não revirados, com posição arredondada pra grade", () => {
    const s = createOverworld();
    expect(hintedFinds(s)).toEqual([]);
    s.story.heardHints = [1, 2, 3];
    s.found = [2];
    const h = hintedFinds(s);
    expect(h.map((x) => x.id)).toEqual([1, 3]);
    for (const p of h) {
      const f = finds().find((q) => q.id === p.id);
      if (!f) throw new Error("achado sumiu");
      // centro de célula: (k + 0,5) * grade, e dentro da mesma célula do achado
      expect(p.x / HINT_GRID - 0.5).toBeCloseTo(Math.round(p.x / HINT_GRID - 0.5), 9);
      expect(p.z / HINT_GRID - 0.5).toBeCloseTo(Math.round(p.z / HINT_GRID - 0.5), 9);
      expect(Math.abs(p.x - f.x)).toBeLessThanOrEqual(HINT_GRID / 2);
      expect(Math.abs(p.z - f.z)).toBeLessThanOrEqual(HINT_GRID / 2);
      expect(p.x === f.x && p.z === f.z).toBe(false);
    }
  });

  it("o ermitão não indica o que o besteiro já revirou (o mundo passa os achados à conversa)", () => {
    const s = createOverworld();
    const hut = finds().find((f) => f.id === 5);
    if (!hut) throw new Error("sem cabana");
    const order = finds()
      .filter((f) => f.id !== 5)
      .sort((a, b) => Math.hypot(a.x - hut.x, a.z - hut.z) - Math.hypot(b.x - hut.x, b.z - hut.z))
      .map((f) => f.id);
    s.found = [order[0]];
    s.talk = startTalk(s.story, "ermitao");
    chooseDialogue(s, 0);
    expect([...s.story.heardHints].sort((a, b) => a - b)).toEqual([order[1], order[2]].sort((a, b) => a - b));
    expect(hintedFinds(s).map((p) => p.id).sort((a, b) => a - b)).toEqual([order[1], order[2]].sort((a, b) => a - b));
  });
});

describe("cada tipo de achado paga o seu", () => {
  const KINDS: FindKind[] = ["cova", "eremita", "carroca", "mirante", "ruina", "bote", "esconderijo", "altar"];
  const loot = (s: Overworld, kind: FindKind): number => {
    const f = finds().find((q) => q.kind === kind);
    if (!f) throw new Error(`sem achado ${kind}`);
    const gold = s.story.gold;
    s.prompt = { kind: "find", label: "", find: f };
    interact(s);
    const got = s.story.gold - gold;
    expect(got, `${kind}: ouro`).toBeGreaterThanOrEqual(6);
    expect(got, `${kind}: ouro`).toBeLessThanOrEqual(18 + 10); // o bote com a aljava cheia soma um troco
    expect(s.found).toContain(f.id);
    return f.id;
  };

  it("todo tipo tem prêmio próprio (os oito são cobertos)", () => {
    expect(new Set(finds().map((f) => f.kind))).toEqual(new Set(KINDS));
  });

  it("cova: lápide no diário e uma moeda antiga", () => {
    const s = createOverworld();
    const id = loot(s, "cova");
    expect(s.story.notes).toEqual([`cova.${id}`]);
    expect(s.story.items.moeda).toBe(1);
  });

  it("carroça: página de diário; ruína: inscrição", () => {
    const s = createOverworld();
    const c = loot(s, "carroca");
    const r = loot(s, "ruina");
    expect(s.story.notes).toEqual([`diario.${c}`, `ruina.${r}`]);
  });

  it("ermitão: mapa que anota as duas pistas mais perto, fora ele mesmo e fora o já achado", () => {
    const s = createOverworld();
    const id = loot(s, "eremita");
    expect(s.story.heardHints).toHaveLength(2);
    expect(s.story.heardHints).not.toContain(id);
    expect(hintedFinds(s)).toHaveLength(2);
  });

  it("mirante: +5 de fôlego máximo, de verdade no besteiro", () => {
    const s = createOverworld();
    const before = s.stats.maxStamina;
    loot(s, "mirante");
    expect(s.stats.maxStamina).toBe(before + 5);
    expect(s.player.maxStamina).toBe(before + 5);
  });

  it("esconderijo: a faca soma 0,25x ao crítico na cabeça", () => {
    const s = createOverworld();
    const before = s.stats.headMult;
    loot(s, "esconderijo");
    expect(s.stats.headMult).toBeCloseTo(before + 0.25, 9);
  });

  it("altar: enche os frascos; bote: dez virotes, ou ouro se a aljava está cheia", () => {
    const s = createOverworld();
    s.story.items.pocao = 0;
    loot(s, "altar");
    expect(s.story.items.pocao).toBe(3);
    const v = s.story.items.virote;
    loot(s, "bote");
    expect(s.story.items.virote).toBe(v + 10);
    const full = createOverworld();
    full.story.items.virote = full.story.maxBolts;
    const gold = full.story.gold;
    loot(full, "bote");
    expect(full.story.items.virote).toBe(full.story.maxBolts);
    expect(full.story.gold - gold).toBeGreaterThanOrEqual(16);
  });
});

describe("vantagem pesada: soma fixa", () => {
  it("cada virote pesado soma +4 ao dano e dois somam +8, sem multiplicar", () => {
    const heavy = UPGRADES.find((u) => u.id === "heavy");
    if (!heavy) throw new Error("sem virote pesado");
    expect(HEAVY_BONUS).toBe(4);
    const st = baseStats();
    const base = st.boltDamage;
    heavy.apply(st);
    expect(st.boltDamage).toBe(base + 4);
    heavy.apply(st);
    expect(st.boltDamage).toBe(base + 8);
    // com os três reforços de Bram (+12) o dano é 12 + 8 + 12, sem que um multiplique o outro
    expect(st.boltDamage + 12).toBe(base + 20);
  });

  it("a vantagem do frasco extra sobe o teto em 1", () => {
    const flask = UPGRADES.find((u) => u.id === "flask");
    if (!flask) throw new Error("sem frasco extra");
    const st = baseStats();
    flask.apply(st);
    expect(st.maxFlasks).toBe(4);
  });
});

describe("cume: o duelo não começa sozinho", () => {
  it("o besteiro pode andar pelo cume inteiro, mesmo sem frasco e com pouca vida, sem acordar o dragão", () => {
    const s = createOverworld();
    calm(s);
    s.story.quests.linhagem.stage = 4;
    s.story.items.pocao = 0;
    s.player.hp = 20;
    const c = summit();
    for (const dx of [-20, 0, 20, 29]) {
      put(s, c.x + dx, c.z + 5);
      run(s, 120);
      expect(s.zone, `dx ${dx}`).toBe("mundo");
    }
  });
});


describe("subir de nível não cura tudo", () => {
  // (rodada 17: toda vantagem soma `PERK.levelHp` de vida máxima e o couro soma `PERK.hideHp` por cima; a regra é a
  // mesma de antes, com os números novos: a cura é exatamente o que a vida máxima cresceu, nunca a vida cheia)
  it("a vantagem só cura o que soma de vida máxima: a vida de nível em todas, e no couro reforçado também o que ele acrescenta", () => {
    const s = createOverworld();
    s.player.hp = 40;
    s.story.pendingPerks = 1;
    s.perkOffers = ["heavy"];
    const max0 = s.player.maxHp;
    expect(choosePerk(s, 0)).toBe(true);
    expect(s.player.maxHp).toBe(max0 + PERK.levelHp);
    expect(s.player.hp).toBe(40 + PERK.levelHp);
    s.story.pendingPerks = 1;
    s.perkOffers = ["hide"];
    const maxBefore = s.player.maxHp;
    expect(choosePerk(s, 0)).toBe(true);
    expect(s.player.maxHp).toBe(maxBefore + PERK.hideHp + PERK.levelHp);
    expect(s.player.hp).toBe(40 + 2 * PERK.levelHp + PERK.hideHp);
    expect(s.player.hp).toBeLessThan(s.player.maxHp); // longe da vida cheia
    // vida cheia + couro reforçado: fica cheia (a cura nunca passa do novo máximo)
    s.player.hp = s.player.maxHp;
    s.story.pendingPerks = 1;
    s.perkOffers = ["hide"];
    choosePerk(s, 0);
    expect(s.player.hp).toBe(s.player.maxHp);
  });
});

describe("santuário: uma vez por dia vivido, por santuário", () => {
  const near = (s: Overworld, i: number): void => {
    const sh = shrines()[i];
    put(s, sh.x + 1.2, sh.z + 1.2);
  };

  it("o segundo gole não enche nada e o prompt avisa; um dia vivido depois, volta", () => {
    const s = createOverworld();
    calm(s);
    near(s, 0);
    s.story.items.pocao = 0;
    run(s, 1);
    expect(s.prompt).toMatchObject({ kind: "shrine", used: false });
    interact(s);
    expect(s.story.items.pocao).toBe(3);
    expect(shrineSpent(s)).toBe(true);
    // bebe tudo e volta: a água não se deu de novo
    s.story.items.pocao = 0;
    run(s, 1);
    expect(s.prompt).toMatchObject({ kind: "shrine", used: true });
    expect(s.prompt?.label).toContain("um dia de estrada");
    interact(s);
    expect(s.story.items.pocao).toBe(0);
    // falta meio segundo pro dia vivido fechar: ainda não; um segundo de passos depois, sim
    s.time = (s.shrineAt ?? 0) + SHRINE_RENEW_SECONDS - 0.5;
    run(s, 1);
    expect(shrineSpent(s)).toBe(true);
    run(s, 120);
    expect(shrineSpent(s)).toBe(false);
    expect(s.prompt).toMatchObject({ kind: "shrine", used: false });
    interact(s);
    expect(s.story.items.pocao).toBe(3);
  });

  it("esperar com T não renova o santuário; um dia vivido renova", () => {
    const s = createOverworld();
    calm(s);
    near(s, 0);
    s.story.items.pocao = 0;
    run(s, 1);
    interact(s);
    expect(s.story.items.pocao).toBe(3);
    const day0 = s.day;
    // 24 toques de T (+1 h cada, com a meia-noite no meio): o relógio vira o dia, a água continua gasta
    for (let i = 0; i < 24; i++) {
      s.hours = (s.hours + 1) % 24; // o que a tecla T faz
      run(s, 1);
    }
    expect(s.day).toBeGreaterThan(day0);
    expect(shrineSpent(s)).toBe(true);
    s.story.items.pocao = 0;
    run(s, 1);
    interact(s);
    expect(s.story.items.pocao).toBe(0);
    // o dia vivido (segundos de jogo, não hora do relógio) renova
    expect(SHRINE_RENEW_SECONDS).toBe(DAY_SECONDS);
    s.time += SHRINE_RENEW_SECONDS;
    run(s, 1);
    expect(shrineSpent(s)).toBe(false);
    interact(s);
    expect(s.story.items.pocao).toBe(3);
  });

  it("o dia do relógio ainda vira na meia-noite (só calendário), esperando ou não", () => {
    const s = createOverworld();
    calm(s);
    s.hours = 10;
    run(s, 1);
    s.hours = (s.hours + 1) % 24;
    run(s, 1);
    expect(s.day).toBe(0);
    s.hours = 23.4;
    run(s, 1);
    s.hours = (s.hours + 1) % 24;
    run(s, 1);
    expect(s.day).toBe(1);
  });

  it("um relógio só pra todos os santuários: beber num e correr pro outro não dá nada", () => {
    expect(shrines().length).toBeGreaterThanOrEqual(3);
    const s = createOverworld();
    calm(s);
    near(s, 0);
    s.story.items.pocao = 0;
    run(s, 1);
    interact(s);
    expect(s.story.items.pocao).toBe(3);
    // os outros dois, em seguida: a água de Brumafria já se deu
    for (const i of [1, 2]) {
      s.story.items.pocao = 0;
      near(s, i);
      run(s, 30 * 120); // 30 s de estrada
      expect(s.prompt, `santuário ${i}`).toMatchObject({ kind: "shrine", used: true });
      expect(s.prompt?.label).toContain("Brumafria");
      interact(s);
      expect(s.story.items.pocao, `santuário ${i}`).toBe(0);
    }
    // um dia vivido depois, qualquer um deles dá de novo (e só um dá)
    s.time += SHRINE_RENEW_SECONDS;
    near(s, 2);
    run(s, 1);
    interact(s);
    expect(s.story.items.pocao).toBe(3);
    s.story.items.pocao = 0;
    near(s, 0);
    run(s, 1);
    interact(s);
    expect(s.story.items.pocao).toBe(0);
  });

  it("a hora da água usada sobrevive ao salvar e carregar; save antigo (um relógio por santuário) usa o mais recente; sem marca, todos prontos", () => {
    const s = createOverworld();
    calm(s);
    s.day = 4;
    s.time = 5000;
    near(s, 0);
    s.story.items.pocao = 0;
    run(s, 1);
    interact(s);
    const back = loadGame(saveGame(s));
    expect(back?.day).toBe(4);
    expect(back?.shrineAt).toBeCloseTo(s.shrineAt ?? -1, 6);
    if (!back) throw new Error("save não carregou");
    expect(shrineSpent(back)).toBe(true);
    // save da versão anterior: um tempo por santuário; vale o mais recente
    const prev = JSON.parse(saveGame(s)) as Record<string, unknown>;
    prev.shrineAt = { "0": 100, "1": 5000.5, "2": 40 };
    const loadedPrev = loadGame(JSON.stringify(prev));
    expect(loadedPrev?.shrineAt).toBe(5000.5);
    // save mais antigo ainda (sem o campo, com `shrineDay` em dia do relógio): ignora e deixa tudo pronto
    const old = JSON.parse(saveGame(createOverworld())) as Record<string, unknown>;
    delete old.day;
    delete old.shrineAt;
    old.shrineDay = { "0": 4, "1": 4 };
    const loaded = loadGame(JSON.stringify(old));
    expect(loaded?.day).toBe(0);
    expect(loaded?.shrineAt).toBeNull();
    if (!loaded) throw new Error("save antigo não carregou");
    expect(shrineSpent(loaded)).toBe(false);
    // registro vazio também não trava
    prev.shrineAt = {};
    expect(loadGame(JSON.stringify(prev))?.shrineAt).toBeNull();
  });

  it("marca de água no futuro (save estragado) não trava os santuários pra sempre", () => {
    const s = createOverworld();
    s.time = 100;
    s.shrineAt = 1e9;
    expect(shrineSpent(s)).toBe(false);
  });
});

describe("a cripta: sair cura quem ficou, e o Guardião deixa a Manopla", () => {
  const enterCrypt = (s: Overworld): void => {
    const door = barrowDoor();
    put(s, door.x, door.z);
    run(s, 1);
    interact(s);
    if (s.zone !== "cripta") throw new Error("não desceu");
    run(s, 1); // o combate troca de zona (e apaga os virotes no ar) neste passo
  };

  it("sair da cripta devolve a vida cheia a todo inimigo vivo de lá (o Guardião também); quem morreu fica morto", () => {
    const s = createOverworld();
    calm(s);
    enterCrypt(s);
    const inside = s.combat.actors.filter((a) => a.zone === "cripta");
    expect(inside.some((a) => a.kind === "guardiao")).toBe(true);
    const dead = inside.find((a) => a.kind !== "guardiao");
    if (!dead) throw new Error("cripta sem mortos");
    dead.state = "dead";
    dead.hp = 0;
    for (const a of inside) {
      if (a === dead) continue;
      a.hp = Math.max(1, Math.floor(a.maxHp * 0.1));
      a.alerted = true;
      a.state = "chase";
    }
    const c = crypt();
    s.player.pos = { x: c.exit.x, y: CRYPT_Y, z: c.exit.z };
    run(s, 1);
    expect(s.prompt?.kind).toBe("exit");
    interact(s);
    expect(s.zone).toBe("mundo");
    for (const a of inside) {
      if (a === dead) {
        expect(a.state).toBe("dead");
        continue;
      }
      expect(a.hp).toBe(a.maxHp);
      expect(a.alerted).toBe(false);
      expect(a.state).toBe("idle");
    }
  });

  it("matar o Guardião dá a Manopla uma vez: -15% de dano no mundo e no duelo, salva, com texto na bolsa", () => {
    const s = createOverworld();
    calm(s);
    enterCrypt(s);
    const g = s.combat.actors.find((a) => a.kind === "guardiao");
    if (!g) throw new Error("sem Guardião");
    for (const a of s.combat.actors) if (a.zone === "cripta" && a !== g) a.state = "dead";
    expect(s.story.flags.manopla).toBeUndefined();
    expect(trophies(s.story)).toEqual([]);
    g.hp = 1;
    g.pos = { x: g.pos.x, y: CRYPT_Y, z: g.pos.z };
    s.player.pos = { x: g.pos.x, y: CRYPT_Y, z: g.pos.z + 8 };
    s.combat.shots.push({ pos: { x: g.pos.x, y: CRYPT_Y + 1.5, z: g.pos.z + 3 }, vel: { x: 0, y: 0, z: -80 }, ttl: 4, stuck: false, dmg: 50, focus: false });
    const ev: WorldEvent[] = [];
    for (let i = 0; i < 6; i++) {
      stepOverworld(s, { ...NO_INPUT, yaw: s.player.yaw }, DT);
      ev.push(...s.events);
    }
    expect(g.state).toBe("dead");
    expect(s.story.flags.manopla).toBe(true);
    const prize = ev.find((e) => e.type === "prize");
    expect(prize).toMatchObject({ type: "prize", id: "manopla", name: "Manopla do Guardião" });
    expect(ev.filter((e) => e.type === "prize")).toHaveLength(1);
    const t = trophies(s.story);
    expect(t).toHaveLength(1);
    expect(t[0].name).toBe("Manopla do Guardião");
    expect(t[0].desc).toContain("15%");

    // no mundo: um golpe de 20 vira 17
    s.player.iframes = 0;
    s.player.hp = 100;
    expect(hurtWorld(s, 20)).toBe(true);
    expect(s.player.hp).toBe(100 - Math.round(20 * MANOPLA_MULT));
    expect(s.events.find((e) => e.type === "hurt")).toMatchObject({ dmg: 17 });
    // nunca menos de 1
    s.player.iframes = 0;
    const before = s.player.hp;
    hurtWorld(s, 1);
    expect(s.player.hp).toBe(before - 1);

    // sobrevive ao save
    const back = loadGame(saveGame(s));
    expect(back?.story.flags.manopla).toBe(true);
    expect(trophies(back?.story ?? s.story)).toHaveLength(1);

    // e vale no duelo com o dragão
    if (!back) throw new Error("sem save");
    calm(back);
    startFirstDuel(back);
    expect(back.duel?.dmgTaken).toBe(MANOPLA_MULT);
    if (!back.duel) throw new Error("sem duelo");
    back.duel.player.iframes = 0;
    const hp0 = back.duel.player.hp;
    hurtPlayer(back.duel, 20);
    expect(hp0 - back.duel.player.hp).toBe(17);
  });

  it("sem a Manopla o dano é inteiro (e o duelo também)", () => {
    const s = createOverworld();
    calm(s);
    hurtWorld(s, 20);
    expect(s.player.hp).toBe(80);
    startFirstDuel(createOverworld());
    const d = createOverworld();
    calm(d);
    startFirstDuel(d);
    expect(d.duel?.dmgTaken).toBe(1);
  });
});

describe("dragão: 120 de ouro só no primeiro e uma escama por dragão", () => {
  const winDuel = (s: Overworld): void => {
    startFirstDuel(s);
    if (!s.duel) throw new Error("sem duelo");
    hurtDragon(s.duel, 1e9);
    run(s, 2);
    run(s, Math.ceil(6.2 / DT));
    if (s.zone !== "mundo") throw new Error("o duelo não acabou");
  };

  it("só o primeiro dragão paga ouro (120); do segundo em diante o prêmio é escama e XP, sem ouro; cada um deixa uma escama que a bolsa lista", () => {
    const s = createOverworld();
    calm(s);
    s.story.gold = 0;
    expect(s.story.scales).toBe(0);
    winDuel(s);
    expect(s.dragons).toBe(1);
    expect(s.story.gold).toBe(DRAGON_GOLD);
    expect(s.story.scales).toBe(1);
    winDuel(s);
    expect(s.dragons).toBe(2);
    expect(s.story.gold).toBe(DRAGON_GOLD); // o segundo não paga ouro (era 120 + 120 antes da rodada 12; ver `dragonGold`)
    expect(s.story.scales).toBe(2);
    expect(DRAGON_GOLD).toBe(120);
    expect([1, 2, 3, 9].map(dragonGold)).toEqual([120, 0, 0, 0]);
    const t = trophies(s.story).find((x) => x.id === "escama");
    expect(t).toMatchObject({ name: "Escama de dragão", n: 2 });
    // o aviso da escama vem como evento
    s.story.gold = 0;
    startFirstDuel(s);
    if (!s.duel) throw new Error("sem duelo");
    hurtDragon(s.duel, 1e9);
    const ev: WorldEvent[] = [];
    for (let i = 0; i < 4; i++) {
      stepOverworld(s, { ...NO_INPUT }, DT);
      ev.push(...s.events);
    }
    expect(ev.find((e) => e.type === "prize")).toMatchObject({ id: "escama", n: 3 });
  });

  it("as escamas sobrevivem ao save; save antigo com dragões abatidos ganha uma escama por dragão", () => {
    const s = createOverworld();
    calm(s);
    winDuel(s);
    const back = loadGame(saveGame(s));
    expect(back?.story.scales).toBe(1);
    const old = JSON.parse(saveGame(s)) as { story: string } & Record<string, unknown>;
    const story = JSON.parse(old.story) as Record<string, unknown>;
    delete story.scales;
    old.story = JSON.stringify(story);
    old.dragons = 3;
    const loaded = loadGame(JSON.stringify(old));
    expect(loaded?.story.scales).toBe(3);
  });
});

describe("dragão: escama gasta no Bram não volta ao carregar, e o XP segue a rodada", () => {
  const winDuel = (s: Overworld): void => {
    startFirstDuel(s);
    if (!s.duel) throw new Error("sem duelo");
    hurtDragon(s.duel, 1e9);
    run(s, 2);
    run(s, Math.ceil(6.2 / DT));
    if (s.zone !== "mundo") throw new Error("o duelo não acabou");
  };

  it("a couraça forjada gasta escamas e o save não as devolve (as ganhas = dragões abatidos)", () => {
    const s = createOverworld();
    calm(s);
    winDuel(s);
    winDuel(s);
    expect(scalesHeld(s.story)).toBe(2);
    s.story.scaleArmor = 1; // Bram forjou a primeira camada (2 escamas)
    expect(scalesHeld(s.story)).toBe(0);
    const back = loadGame(saveGame(s));
    expect(back?.story.scales).toBe(2);
    expect(back?.story.scaleArmor).toBe(1);
    expect(back ? scalesHeld(back.story) : -1).toBe(0);
    expect(back?.story.items).toBeDefined();
  });

  it("perder o duelo do dragão custa uma escama não gasta (com aviso); morrer fora do duelo não custa escama; recarregar não devolve", () => {
    const lose = (s: Overworld): void => {
      startFirstDuel(s);
      if (!s.duel) throw new Error("sem duelo");
      s.duel.player.iframes = 0; // acordou há pouco: ainda com a invulnerabilidade do respawn
      hurtPlayer(s.duel, 1e9);
      run(s, 2);
    };
    const s = createOverworld();
    calm(s);
    winDuel(s);
    winDuel(s);
    winDuel(s);
    expect(scalesHeld(s.story)).toBe(3);
    // salvar no meio do duelo vale como perder: a escama já sai do save (não dá pra escapar fechando a aba)
    startFirstDuel(s);
    const saved = loadGame(saveGame(s));
    expect(saved ? scalesHeld(saved.story) : -1).toBe(2);
    expect(saved?.story.scales).toBe(3); // as ganhas não mudam: só a conta das perdidas
    s.duel = null;
    s.zone = "mundo";
    lose(s);
    const ev: WorldEvent[] = [];
    const g = s.story.gold;
    respawn(s);
    ev.push(...s.events);
    expect(scalesHeld(s.story)).toBe(2);
    expect(s.story.scalesLost).toBe(1);
    expect(s.story.gold).toBeLessThanOrEqual(g);
    expect(ev.some((e) => e.type === "toast" && e.text.includes("escama"))).toBe(true);
    const back = loadGame(saveGame(s));
    expect(back ? scalesHeld(back.story) : -1).toBe(2);
    // e morrer fora do duelo (no mundo) nunca custa escama
    const w = createOverworld();
    calm(w);
    w.story.scales = 2;
    hurtWorld(w, 1e9);
    respawn(w);
    expect(scalesHeld(w.story)).toBe(2);
  });

  it("perder o duelo sem escama sobrando vira dívida: a couraça só vem depois de paga, a dívida tem teto e sobrevive ao save", () => {
    const s = createOverworld();
    calm(s);
    s.story.gold = 0;
    expect(scalesHeld(s.story)).toBe(0);
    const lose = (): void => {
      startFirstDuel(s);
      if (!s.duel) throw new Error("sem duelo");
      s.duel.player.iframes = 0; // acordou há pouco: ainda com a invulnerabilidade do respawn
      hurtPlayer(s.duel, 1e9);
      run(s, 2);
      respawn(s);
    };
    lose();
    expect(scalesOwed(s.story)).toBe(1);
    expect(s.events.some((e) => e.type === "toast" && e.text.includes("devendo"))).toBe(true);
    // o dragão que cai a seguir paga a dívida: a escama dele não sobra
    winDuel(s);
    expect(s.story.scales).toBe(1);
    expect(scalesHeld(s.story)).toBe(0);
    expect(scalesOwed(s.story)).toBe(0);
    // com 2 escamas ganhas e 1 devida, não dá pra forjar a primeira camada (2) até pagar a dívida
    winDuel(s); // 2 ganhas, 0 perdidas além da dívida paga: a conta é 2 - 1
    expect(scalesHeld(s.story)).toBe(1);
    expect(s.story.scalesLost).toBe(1);
    // teto: morrer sem parar não passa de SCALE_DEBT_MAX
    for (let i = 0; i < SCALE_DEBT_MAX + 3; i++) lose();
    expect(scalesOwed(s.story)).toBe(SCALE_DEBT_MAX);
    // a dívida é do save: recarregar não a perdoa
    const owed = scalesOwed(s.story);
    const back = loadGame(saveGame(s));
    expect(back ? scalesOwed(back.story) : -1).toBe(owed);
  });

  it("dívida de escama no teto: a derrota no duelo cobra o ouro de vez (sem saco pra buscar), e abaixo do teto o saco fica", () => {
    const lose = (s: Overworld): void => {
      startFirstDuel(s);
      if (!s.duel) throw new Error("sem duelo");
      s.duel.player.iframes = 0;
      hurtPlayer(s.duel, 1e9);
      run(s, 2);
    };
    const full = createOverworld();
    calm(full);
    full.story.scales = 0;
    full.story.scalesLost = SCALE_DEBT_MAX; // deve o teto
    expect(scalesOwed(full.story)).toBe(SCALE_DEBT_MAX);
    full.story.gold = 200;
    lose(full);
    respawn(full);
    expect(full.story.scalesLost).toBe(SCALE_DEBT_MAX); // a dívida não cresce além do teto
    expect(full.story.gold).toBe(150);
    expect(full.sack).toBeNull();
    // salvar no meio do duelo vale o mesmo
    const mid = createOverworld();
    calm(mid);
    mid.story.scalesLost = SCALE_DEBT_MAX;
    mid.story.gold = 200;
    startFirstDuel(mid);
    const back = loadGame(saveGame(mid));
    expect(back?.story.gold).toBe(150);
    expect(back?.sack).toBeNull();
    // um abaixo do teto: ainda se cobra escama, e o saco fica
    const below = createOverworld();
    calm(below);
    below.story.scalesLost = SCALE_DEBT_MAX - 1;
    below.story.gold = 200;
    lose(below);
    respawn(below);
    expect(below.story.scalesLost).toBe(SCALE_DEBT_MAX);
    expect(below.sack?.gold).toBe(50);
  });

  it("com a couraça completa a derrota no duelo não cobra escama: cobra o ouro de vez (sem saco pra buscar); sem a couraça completa o saco fica", () => {
    const lose = (s: Overworld): void => {
      startFirstDuel(s);
      if (!s.duel) throw new Error("sem duelo");
      s.duel.player.iframes = 0; // acordou há pouco: ainda com a invulnerabilidade do respawn
      hurtPlayer(s.duel, 1e9);
      run(s, 2);
    };
    const full = createOverworld();
    calm(full);
    full.story.scales = 9;
    full.story.scaleArmor = SCALE_ARMOR_TIERS;
    full.story.gold = 200;
    lose(full);
    respawn(full);
    expect(full.story.scalesLost).toBe(0);
    expect(full.story.gold).toBe(150);
    expect(full.sack).toBeNull();
    expect(full.events.some((e) => e.type === "toast" && e.text.includes("se perderam"))).toBe(true);
    // salvar no meio do duelo vale o mesmo
    const mid = createOverworld();
    calm(mid);
    mid.story.scaleArmor = SCALE_ARMOR_TIERS;
    mid.story.scales = 9;
    mid.story.gold = 200;
    startFirstDuel(mid);
    const back = loadGame(saveGame(mid));
    expect(back?.story.gold).toBe(150);
    expect(back?.sack).toBeNull();
    // couraça incompleta: o ouro vai pro saco (recuperável) e a escama é cobrada
    const part = createOverworld();
    calm(part);
    part.story.scales = 2;
    part.story.gold = 200;
    lose(part);
    respawn(part);
    expect(part.sack?.gold).toBe(50);
    expect(scalesHeld(part.story)).toBe(1);
  });

  it("cada dragão da linhagem dá o XP da sua rodada (o segundo vale mais que o primeiro) e a couraça diminui o dano do duelo", () => {
    const s = createOverworld();
    calm(s);
    s.story.quests.linhagem.done = true;
    const xp0 = s.story.xp;
    winDuel(s);
    const first = s.story.xp - xp0;
    const xp1 = s.story.xp;
    winDuel(s);
    const second = s.story.xp - xp1;
    expect(first).toBe(dragonXp(1));
    expect(second).toBe(dragonXp(2));
    expect(second).toBeGreaterThan(first);
    // a couraça entra no duelo pelo mesmo multiplicador da Manopla
    s.story.scaleArmor = 2;
    startFirstDuel(s);
    expect(s.duel?.dmgTaken).toBeCloseTo(SCALE_ARMOR_MULT ** 2, 10);
  });
});

describe("andar no mundo: ré e recarga custam velocidade (a arena não)", () => {
  /** Como `run`, mas com uma entrada (o olhar fica onde está). */
  const runIn = (s: Overworld, n: number, input: Partial<Input>): void => {
    const inp: Input = { ...NO_INPUT, yaw: s.player.yaw, pitch: s.player.pitch, ...input };
    for (let i = 0; i < n; i++) stepOverworld(s, inp, DT);
  };

  /** Velocidade horizontal depois de 1 s com a entrada dada, no mesmo trecho aberto da estrada. */
  const speedAfter = (input: Partial<Input>, reloading = false): number => {
    const s = createOverworld();
    calm(s);
    put(s, 30, 250);
    s.player.yaw = 0;
    if (reloading) s.combat.bow = { loaded: false, reloadT: 10, kick: 0 };
    runIn(s, 120, input);
    return Math.hypot(s.player.vel.x, s.player.vel.z);
  };

  it("de ré, 0,6x; de frente e de lado, inteiro", () => {
    const front = speedAfter({ moveZ: 1 });
    expect(front).toBeCloseTo(7.5, 1);
    expect(speedAfter({ moveX: 1 })).toBeCloseTo(7.5, 1);
    expect(speedAfter({ moveZ: -1 })).toBeCloseTo(7.5 * 0.6, 1);
  });

  it("enquanto a besta rearma, anda na velocidade de mira (de ré, 0,6x dela); com a besta armada volta a correr", () => {
    expect(speedAfter({ moveZ: 1 }, true)).toBeCloseTo(3.6, 1);
    expect(speedAfter({ moveZ: -1 }, true)).toBeCloseTo(3.6 * 0.6, 1);
    expect(speedAfter({ moveZ: 1 }, false)).toBeCloseTo(7.5, 1);
  });

  it("atirando de verdade no mundo, a besta rearma e o besteiro desacelera sozinho", () => {
    const s = createOverworld();
    calm(s);
    put(s, 30, 250);
    s.story.items.virote = 30;
    runIn(s, 60, { moveZ: 1 }); // correndo
    expect(Math.hypot(s.player.vel.x, s.player.vel.z)).toBeCloseTo(7.5, 1);
    runIn(s, 2, { moveZ: 1, fire: true });
    expect(s.combat.bow.loaded).toBe(false);
    runIn(s, 40, { moveZ: 1 });
    expect(Math.hypot(s.player.vel.x, s.player.vel.z)).toBeCloseTo(3.6, 1);
    runIn(s, 120, { moveZ: 1 }); // recarregou: volta a correr
    expect(s.combat.bow.loaded).toBe(true);
    expect(Math.hypot(s.player.vel.x, s.player.vel.z)).toBeCloseTo(7.5, 1);
  });
});

describe("o frasco dos marcos e a versão do save (`MARCOS_RULE`)", () => {
  /** Um save de um mundo com `read` marcos lidos, com a versão do prêmio dos marcos dada (`null` = save de antes do número). */
  const saveWith = (read: number[], version: number | null, flag: boolean): string => {
    const s = createOverworld();
    s.marksRead = read;
    if (flag) s.story.flags[MARCOS_FLAG] = true;
    const raw = JSON.parse(saveGame(s)) as Record<string, unknown>;
    if (version === null) delete raw.marcos;
    else raw.marcos = version;
    return JSON.stringify(raw);
  };
  const maxFlasks = (json: string): number | undefined => loadGame(json)?.stats.maxFlasks;
  const base = baseStats().maxFlasks;
  const noPrize = Array.from({ length: 14 }, (_, i) => i + 2); // 14 lidos, sem os índices 0 e 1: a regra antiga nunca deu
  const hadFirst12 = Array.from({ length: 14 }, (_, i) => i); // os 12 primeiros: o frasco veio no dia

  it("save antigo (sem versão) sem prêmio com 12 ou mais lidos: ganha o frasco AO CARREGAR (sem ler nada) e a marca; carregar de novo o save salvo não repete", () => {
    const loaded = loadGame(saveWith(noPrize, null, false));
    expect(loaded?.stats.maxFlasks).toBe(base + MARCOS_FLASKS);
    expect(loaded?.story.flags[MARCOS_FLAG]).toBe(true);
    expect(loaded?.story.maxFlasks).toBe(base + MARCOS_FLASKS);
    if (!loaded) throw new Error("não carregou");
    const again = loadGame(saveGame(loaded)); // o save já sai na versão nova
    expect(again?.stats.maxFlasks).toBe(base + MARCOS_FLASKS);
    expect(JSON.parse(saveGame(loaded)).marcos).toBe(MARCOS_RULE);
  });

  it("save antigo que já ganhou o frasco (leu os 12 primeiros, ou já tem a marca) e passou de 12: não ganha de novo", () => {
    const first = loadGame(saveWith(hadFirst12, null, false));
    expect(first?.stats.maxFlasks).toBe(base);
    expect(first?.story.flags[MARCOS_FLAG]).toBe(true);
    expect(maxFlasks(saveWith(noPrize, null, true))).toBe(base);
  });

  it("save novo (versão atual): nunca migra, nem com 14 lidos; e sem ler 12 não há frasco", () => {
    expect(maxFlasks(saveWith(noPrize, MARCOS_RULE, false))).toBe(base);
    expect(maxFlasks(saveWith([2, 3, 4], null, false))).toBe(base);
  });
});
