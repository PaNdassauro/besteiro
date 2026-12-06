import { describe, expect, it } from "vitest";
import { rand } from "../vec";
import { finds } from "../world/finds";
import { place, type PlaceId } from "../world/layout";
import { world } from "../world/world";
import { ACTOR } from "./actors";
import {
  COIN_VALUE,
  ITEMS,
  NPC_HINTS,
  damageTakenMult,
  MANOPLA_MULT,
  ORE_PRICE,
  DRAGON_XP_BASE,
  dragonXp,
  MAX_LEVEL,
  SCALE_ARMOR_MULT,
  SCALE_ARMOR_PRICES,
  SCALE_ARMOR_TIERS,
  scalesHeld,
  scalesOwed,
  SCALE_DEBT_MAX,
  POTION_PRICE,
  POTION_PRICE_ANGRY,
  POTION_PRICE_FRIEND,
  QUEST_GOLD,
  trophies,
  TREES,
  addItem,
  addNote,
  canFightDragon,
  chooseTalk,
  createStory,
  journal,
  journalNotes,
  loadStory,
  lootFor,
  notify,
  npcs,
  revealNearest,
  saveStory,
  startTalk,
  viewTalk,
  xpForLevel,
  type ItemId,
  type NpcId,
  type Story,
  type StoryEvent,
  type Talk,
} from "./story";

const ALL_NPCS = npcs().map((n) => n.id);

/** Fala com `npc` e escolhe a primeira opção cujo rótulo começa com `label`. Devolve os eventos. */
function say(s: Story, npc: NpcId, ...labels: string[]): StoryEvent[] {
  let talk: Talk | null = startTalk(s, npc);
  const events: StoryEvent[] = [];
  for (const label of labels) {
    if (!talk) throw new Error(`conversa acabou antes de "${label}"`);
    const v = viewTalk(s, talk);
    const i = v.options.findIndex((o) => o.label.startsWith(label));
    if (i < 0) throw new Error(`sem opção "${label}" em ${talk.node}: ${v.options.map((o) => o.label).join(" | ")}`);
    const r = chooseTalk(s, talk, i);
    events.push(...r.events);
    talk = r.talk;
  }
  return events;
}

const optionIndex = (s: Story, talk: Talk, label: string): number => viewTalk(s, talk).options.findIndex((o) => o.label.startsWith(label));

describe("onde cada um fica", () => {
  const PLACE_OF: Record<Exclude<NpcId, "ermitao">, PlaceId> = {
    odila: "vau",
    bram: "vau",
    saga: "vau",
    aldea: "vau",
    aldeao: "vau",
    guarda: "vau",
    torvo: "acampamento",
    ilse: "lago",
    hakon: "torre",
    dago: "mina",
  };

  it("todos existem uma vez só", () => {
    expect([...ALL_NPCS].sort()).toEqual([...Object.keys(PLACE_OF), "ermitao"].sort());
  });

  it("ninguém está dentro de parede, e cada um fica perto do seu lugar", () => {
    const c = world().colliders;
    for (const n of npcs()) {
      expect(c.blocked(n.x, n.z, 0.4), `${n.id} dentro de parede`).toBe(false);
      // o ermitão mora na cabana do achado 5; o resto, num lugar de PLACES
      const home = n.id === "ermitao" ? finds().find((f) => f.id === 5) : place(PLACE_OF[n.id]);
      if (!home) throw new Error(`sem casa pra ${n.id}`);
      expect(Math.hypot(n.x - home.x, n.z - home.z), `${n.id} longe de casa`).toBeLessThan(n.id === "ermitao" ? 12 : 60);
      expect(Number.isFinite(n.yaw)).toBe(true);
    }
  });

  it("ninguém fica colado em ninguém", () => {
    const list = npcs();
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        expect(Math.hypot(list[i].x - list[j].x, list[i].z - list[j].z), `${list[i].id}/${list[j].id}`).toBeGreaterThanOrEqual(1.2);
      }
    }
  });

  it("é calculado uma vez", () => {
    expect(npcs()).toBe(npcs());
  });
});

/** Estados de missão pra abrir as conversas em vários momentos. */
function states(): Story[] {
  const list: Story[] = [createStory()];
  for (const stage of [1, 2, 3, 4, 5]) {
    const s = createStory();
    s.quests.linhagem.stage = stage;
    list.push(s);
  }
  const done = createStory();
  for (const id of ["linhagem", "peles", "selo", "besta", "carta"] as const) done.quests[id] = { stage: 5, done: true };
  list.push(done);
  const mid = createStory();
  mid.quests.peles.stage = 1;
  mid.quests.selo.stage = 1;
  mid.quests.besta.stage = 2;
  mid.quests.carta.stage = 1;
  mid.items.carta = 1;
  mid.items.selo = 1;
  mid.items.pele = 5;
  mid.items.minerio = 3;
  mid.gold = 500;
  mid.scales = 6; // escamas pra Bram forjar
  list.push(mid);
  return list;
}

describe("diálogos", () => {
  it("todo destino existe e toda fala é curta", () => {
    for (const id of ALL_NPCS) {
      const tree = TREES[id];
      for (const [name, node] of Object.entries(tree.nodes)) {
        for (const o of node.opts) {
          // destino em função (a pista da vez) é conferido no teste das pistas
          if (typeof o.next === "string" && o.next !== "@entry") expect(tree.nodes[o.next], `${id}.${name} -> ${o.next}`).toBeDefined();
        }
        expect(node.opts.length, `${id}.${name} sem opções`).toBeGreaterThan(0);
      }
      for (const s of states()) {
        expect(tree.nodes[tree.entry(s)], `${id} abertura`).toBeDefined();
        for (const node of Object.values(tree.nodes)) {
          const text = typeof node.say === "function" ? node.say(s) : node.say;
          expect(text.length).toBeLessThanOrEqual(260);
        }
      }
    }
  });

  it("de qualquer abertura, tudo o que dá pra alcançar leva a nó existente e tem saída", () => {
    for (const s0 of states()) {
      for (const id of ALL_NPCS) {
        const s = structuredClone(s0);
        const seen = new Set<string>();
        const queue: Talk[] = [startTalk(s, id)];
        while (queue.length > 0) {
          const t = queue.pop() as Talk;
          const key = `${t.npc}.${t.node}`;
          if (seen.has(key)) continue;
          seen.add(key);
          expect(TREES[id].nodes[t.node], key).toBeDefined();
          const v = viewTalk(s, t);
          expect(v.options.some((o) => o.enabled), key).toBe(true);
          v.options.forEach((o, i) => {
            if (!o.enabled) return;
            const probe = structuredClone(s);
            const r = chooseTalk(probe, t, i);
            if (r.talk) queue.push(r.talk);
          });
        }
        expect(seen.size).toBeGreaterThan(0);
      }
    }
  });

  it("passeio aleatório de 2000 escolhas não quebra nem deixa saldo negativo", () => {
    const s = createStory();
    let seed = 12345;
    const next = (): number => {
      const [v, n] = rand(seed);
      seed = n;
      return v;
    };
    const items = Object.keys(ITEMS) as ItemId[];
    let talk: Talk | null = null;
    for (let step = 0; step < 2000; step++) {
      // de vez em quando o mundo mexe no estado
      const r = next();
      if (r < 0.08) addItem(s, items[Math.floor(next() * items.length)], 1 + Math.floor(next() * 6));
      else if (r < 0.12) s.gold += Math.floor(next() * 80);
      else if (r < 0.15) notify(s, { type: "pickup", item: "pedraBrasa", n: 1 });
      else if (r < 0.17) notify(s, { type: "duelWon", round: 1 });
      else if (r < 0.2) notify(s, { type: "enter", place: "vau" });
      else if (r < 0.22) notify(s, { type: "kill", kind: "chefe" });
      else if (r < 0.24) s.scales += 1;

      if (!talk) talk = startTalk(s, ALL_NPCS[Math.floor(next() * ALL_NPCS.length)]);
      const v = viewTalk(s, talk);
      expect(v.options.length).toBeGreaterThan(0);
      expect(v.options.some((o) => o.enabled)).toBe(true);
      talk = chooseTalk(s, talk, Math.floor(next() * v.options.length)).talk;
      const forjadas = SCALE_ARMOR_PRICES.slice(0, s.scaleArmor).reduce((a, b) => a + b, 0);
      if (s.gold < 0 || Object.values(s.items).some((n) => n < 0) || s.items.virote > s.maxBolts || s.scaleArmor > SCALE_ARMOR_TIERS || scalesHeld(s) < 0 || forjadas > s.scales) {
        throw new Error(`saldo inválido no passo ${step}`);
      }
    }
    expect(s.gold).toBeGreaterThanOrEqual(0);
  });

  it("opção apagada ou fora da lista não faz nada", () => {
    const s = createStory();
    s.gold = 0;
    const t = startTalk(s, "bram");
    const i = optionIndex(s, t, "comprar 10 virotes");
    expect(viewTalk(s, t).options[i].enabled).toBe(false);
    const r = chooseTalk(s, t, i);
    expect(r.talk).toEqual(t);
    expect(r.events).toEqual([]);
    expect(chooseTalk(s, t, 99).events).toEqual([]);
    expect(chooseTalk(s, t, -1).talk).toEqual(t);
  });

  it("aldeões revezam as falas", () => {
    const s = createStory();
    const lines: string[] = [];
    for (let i = 0; i < 4; i++) {
      const t = startTalk(s, "aldea");
      lines.push(viewTalk(s, t).text);
      chooseTalk(s, t, 0);
    }
    expect(new Set(lines.slice(0, 2)).size).toBe(2);
    expect(lines[2]).toBe(lines[0]);
  });
});

describe("missão principal", () => {
  it("do primeiro papo ao fim", () => {
    const s = createStory();
    expect(canFightDragon(s)).toBe(false);
    expect(journal(s)).toEqual([]);

    // chegar à vila começa a missão; falar com Odila manda ao túmulo
    notify(s, { type: "enter", place: "vau" });
    expect(s.quests.linhagem.stage).toBe(1);
    const ev1 = say(s, "odila", "Eu busco");
    expect(s.quests.linhagem.stage).toBe(2);
    expect(ev1.some((e) => e.type === "quest" && !e.done)).toBe(true);
    expect(journal(s)[0].target).toEqual({ x: place("tumulo").x, z: place("tumulo").z });

    // a pedra
    addItem(s, "pedraBrasa", 1);
    notify(s, { type: "pickup", item: "pedraBrasa", n: 1 });
    expect(s.quests.linhagem.stage).toBe(3);
    expect(canFightDragon(s)).toBe(false);

    // entrega: acorda a pedra e tira do inventário
    say(s, "odila", "Entregar a Pedra");
    expect(s.quests.linhagem.stage).toBe(4);
    expect(s.items.pedraBrasa).toBe(0);
    expect(canFightDragon(s)).toBe(true);
    expect(journal(s)[0].target).toEqual({ x: place("pico").x, z: place("pico").z });

    // o duelo
    const duel = notify(s, { type: "duelWon", round: 1 });
    expect(s.quests.linhagem.stage).toBe(5);
    expect(duel.some((e) => e.type === "xp")).toBe(true);

    // o fim
    const gold = s.gold;
    const end = say(s, "odila", "O Dragão Rubro está morto");
    expect(s.quests.linhagem.done).toBe(true);
    expect(s.gold).toBeGreaterThan(gold);
    expect(end.some((e) => e.type === "quest" && e.done)).toBe(true);
    expect(canFightDragon(s)).toBe(true);
    expect(journal(s)[0].done).toBe(true);

    // depois, Odila fala do cume e a história não recomeça
    const again = startTalk(s, "odila");
    expect(again.node).toBe("depois");
    notify(s, { type: "duelWon", round: 1 });
    expect(s.quests.linhagem.done).toBe(true);
  });

  it("pegar a pedra sem ter falado com Odila também adianta", () => {
    const s = createStory();
    notify(s, { type: "pickup", item: "pedraBrasa", n: 1 });
    expect(s.quests.linhagem.stage).toBe(3);
  });

  it("o duelo só conta como missão no estágio certo", () => {
    const s = createStory();
    notify(s, { type: "duelWon", round: 1 });
    expect(s.quests.linhagem.stage).toBe(0);
  });
});

describe("missões paralelas", () => {
  it("peles pro inverno: cinco peles, ouro e aljava maior", () => {
    const s = createStory();
    say(s, "torvo", "Precisa de alguma", "Eu trago");
    expect(s.quests.peles.stage).toBe(1);
    addItem(s, "pele", 4);
    const t = startTalk(s, "torvo");
    const i = optionIndex(s, t, "Entregar");
    expect(viewTalk(s, t).options[i].enabled).toBe(false);
    expect(viewTalk(s, t).options[i].label).toContain("faltam 1");
    addItem(s, "pele", 1);
    const gold = s.gold;
    say(s, "torvo", "Entregar");
    expect(s.items.pele).toBe(0);
    expect(s.maxBolts).toBe(60);
    expect(s.gold).toBeGreaterThan(gold);
    expect(s.quests.peles.done).toBe(true);
    expect(s.xp).toBeGreaterThan(0);
  });

  it("o selo roubado: o chefe sempre solta o selo e Sága paga 80 de ouro e duas poções (o que não cabe na bolsa vira ouro)", () => {
    const s = createStory();
    s.items.pocao = 0;
    say(s, "saga", "Algo te incomoda", "Eu trago");
    expect(s.quests.selo.stage).toBe(1);
    expect(journal(s)[0].target).toEqual({ x: place("forte").x, z: place("forte").z });
    notify(s, { type: "kill", kind: "chefe" });
    const drop = lootFor("chefe", 7);
    for (const l of drop.loot) addItem(s, l.item, l.n);
    expect(s.items.selo).toBe(1);
    const { gold, items } = { gold: s.gold, items: { ...s.items } };
    say(s, "saga", "Entregar o selo");
    expect(s.items.selo).toBe(0);
    expect(s.gold).toBe(gold + QUEST_GOLD.selo);
    expect(s.items.pocao).toBe(items.pocao + 2);
    expect(s.quests.selo.done).toBe(true);
  });

  it("o selo também vale se o jogador já o tinha antes de aceitar", () => {
    const s = createStory();
    addItem(s, "selo", 1);
    say(s, "saga", "Entregar o selo");
    expect(s.quests.selo.done).toBe(true);
  });

  it("besta nova: três melhorias (100, 220 e 350 de ouro), preço sobe, depois não tem mais", () => {
    const s = createStory();
    s.gold = 1000;
    say(s, "bram", "falar da besta");
    expect(s.quests.besta.stage).toBe(1);
    const prices: number[] = [];
    for (let n = 0; n < 3; n++) {
      addItem(s, "minerio", 3);
      const before = s.gold;
      say(s, "bram", "falar da besta", "reforçar");
      prices.push(before - s.gold);
      expect(s.boltBonus).toBe(4 * (n + 1));
    }
    expect(prices).toEqual([100, 220, 350]);
    expect(s.quests.besta.done).toBe(true);
    expect(s.items.minerio).toBe(0);
    const t: Talk = { npc: "bram", node: "besta" };
    expect(optionIndex(s, t, "reforçar")).toBe(-1);
  });

  it("besta nova: sem minério ou ouro a opção fica apagada e diz o que falta", () => {
    const s = createStory();
    const t: Talk = { npc: "bram", node: "besta" };
    let v = viewTalk(s, t).options[0];
    expect(v.enabled).toBe(false);
    expect(v.label).toContain("falta minério e ouro");
    s.items.minerio = 3;
    v = viewTalk(s, t).options[0];
    expect(v.label).toContain("falta ouro");
    s.gold = 40;
    s.items.minerio = 0;
    expect(viewTalk(s, t).options[0].label).toContain("falta minério");
    expect(chooseTalk(s, t, 0).events).toEqual([]);
    expect(s.boltBonus).toBe(0);
  });

  it("carta pra torre: Ilse dá, Hakon recebe, paga e conta do pico", () => {
    const s = createStory();
    const hakon = startTalk(s, "hakon");
    expect(optionIndex(s, hakon, "O que o senhor viu")).toBe(-1);
    say(s, "ilse", "Levo a carta");
    expect(s.items.carta).toBe(1);
    expect(s.quests.carta.stage).toBe(1);
    expect(journal(s)[0].target).toEqual({ x: npcs().find((n) => n.id === "hakon")?.x, z: npcs().find((n) => n.id === "hakon")?.z });
    const gold = s.gold;
    say(s, "hakon", "Entregar a carta");
    expect(s.items.carta).toBe(0);
    expect(s.gold).toBeGreaterThan(gold);
    expect(s.quests.carta.done).toBe(true);
    const h2 = startTalk(s, "hakon");
    expect(optionIndex(s, h2, "O que o senhor viu")).toBeGreaterThanOrEqual(0);
    const r = chooseTalk(s, h2, optionIndex(s, h2, "O que o senhor viu"));
    expect(viewTalk(s, r.talk as Talk).text).toContain("Dragão Rubro");
  });

  it("carta: sem a carta no bolso Hakon não recebe", () => {
    const s = createStory();
    s.quests.carta.stage = 1;
    const t = startTalk(s, "hakon");
    expect(t.node).toBe("carta");
    expect(viewTalk(s, t).options[0].enabled).toBe(false);
  });

  it("o diário põe as ativas antes das feitas", () => {
    const s = createStory();
    s.quests.carta = { stage: 2, done: true };
    s.quests.peles.stage = 1;
    const j = journal(s);
    expect(j.map((e) => e.id)).toEqual(["peles", "carta"]);
    expect(j[1].target).toBeNull();
  });
});

describe("lojas", () => {
  it("Bram: dez virotes por doze moedas", () => {
    const s = createStory();
    s.items.virote = 10;
    s.gold = 30;
    const ev = say(s, "bram", "comprar 10 virotes");
    expect(s.items.virote).toBe(20);
    expect(s.gold).toBe(18);
    expect(ev).toContainEqual({ type: "gold", n: -12 });
    expect(ev).toContainEqual({ type: "item", item: "virote", n: 10 });
  });

  it("Bram: sem ouro ou com aljava cheia a compra fica apagada e explica", () => {
    const s = createStory();
    s.items.virote = 10;
    s.gold = 11;
    const t = startTalk(s, "bram");
    const poor = viewTalk(s, t).options[0];
    expect(poor.enabled).toBe(false);
    expect(poor.label).toContain("falta ouro");
    expect(chooseTalk(s, t, 0).events).toEqual([]);
    expect(s.gold).toBe(11);

    s.gold = 100;
    s.items.virote = s.maxBolts;
    const full = viewTalk(s, t).options[0];
    expect(full.enabled).toBe(false);
    expect(full.label).toContain("aljava cheia");
    expect(s.gold).toBe(100);
  });

  it("Sága vende poção por 25 e Dago minério pelo mesmo preço (ORE_PRICE)", () => {
    const s = createStory();
    s.gold = 50;
    say(s, "saga", "comprar uma poção");
    expect(s.items.pocao).toBe(3);
    expect(s.gold).toBe(25);
    s.gold = ORE_PRICE;
    say(s, "dago", "comprar um minério");
    expect(s.items.minerio).toBe(1);
    expect(s.gold).toBe(0);
    const t = startTalk(s, "dago");
    expect(viewTalk(s, t).options[0].enabled).toBe(false);
    expect(viewTalk(s, t).options[0].label).toContain("falta ouro");
  });
});

describe("experiência e saque", () => {
  it("curva de níveis", () => {
    expect(xpForLevel(1)).toBe(0);
    expect(xpForLevel(2)).toBe(100);
    for (let l = 3; l < 12; l++) {
      const prev = xpForLevel(l - 1) - xpForLevel(l - 2);
      const cur = xpForLevel(l) - xpForLevel(l - 1);
      expect(cur / prev).toBeGreaterThan(1.2);
      expect(cur / prev).toBeLessThan(1.3);
    }
  });

  it("abates sobem de nível e dão vantagem pendente", () => {
    const s = createStory();
    const levels: number[] = [];
    for (let i = 0; i < 20; i++) {
      for (const e of notify(s, { type: "kill", kind: i % 2 ? "lobo" : "morto" })) if (e.type === "level") levels.push(e.level);
    }
    expect(s.xp).toBe(10 * 12 + 10 * 28);
    expect(s.level).toBeGreaterThanOrEqual(3);
    expect(levels).toEqual(Array.from({ length: s.level - 1 }, (_, i) => i + 2));
    expect(s.pendingPerks).toBe(s.level - 1);
  });

  it("uma morte grande pode subir vários níveis de uma vez", () => {
    const s = createStory();
    s.xp = 0;
    const ev: StoryEvent[] = [];
    for (let i = 0; i < 10; i++) ev.push(...notify(s, { type: "kill", kind: "guardiao" }));
    expect(ev.filter((e) => e.type === "level").length).toBe(s.level - 1);
    expect(s.pendingPerks).toBe(s.level - 1);
  });

  it("valores de abate e abate desconhecido", () => {
    const s = createStory();
    const xp = (kind: string): number => {
      const before = s.xp;
      notify(s, { type: "kill", kind });
      return s.xp - before;
    };
    expect([xp("lobo"), xp("bandido"), xp("arqueiro"), xp("chefe"), xp("morto"), xp("guardiao")]).toEqual([12, 20, 22, 80, 28, 120]);
    expect(xp("ovelha")).toBe(0);
  });

  it("saque é determinístico pela semente e respeita as tabelas", () => {
    expect(lootFor("bandido", 99)).toEqual(lootFor("bandido", 99));
    expect(lootFor("lobo", 1).seed).toBe(lootFor("lobo", 1).seed);
    let peles = 0;
    for (let i = 0; i < 400; i++) {
      const chefe = lootFor("chefe", i * 7919);
      expect(chefe.loot).toContainEqual({ item: "selo", n: 1 });
      expect(chefe.gold).toBeGreaterThanOrEqual(40);
      expect(chefe.gold).toBeLessThanOrEqual(60);
      const b = lootFor("bandido", i);
      expect(b.gold).toBeGreaterThanOrEqual(4);
      expect(b.gold).toBeLessThanOrEqual(14);
      const m = lootFor("morto", i);
      expect(m.gold).toBeGreaterThanOrEqual(2);
      expect(m.gold).toBeLessThanOrEqual(10);
      expect(lootFor("guardiao", i).gold).toBe(60);
      peles += lootFor("lobo", i).loot.length;
    }
    expect(peles / 400).toBeGreaterThan(0.6);
    expect(peles / 400).toBeLessThan(0.8);
    expect(lootFor("ovelha", 3)).toEqual({ loot: [], gold: 0, seed: 3 });
  });

  it("a semente devolvida encadeia saques diferentes", () => {
    const a = lootFor("bandido", 5);
    const b = lootFor("bandido", a.seed);
    expect(b.seed).not.toBe(a.seed);
  });

  it("addItem respeita a aljava e nunca fica negativo", () => {
    const s = createStory();
    addItem(s, "virote", 100);
    expect(s.items.virote).toBe(40);
    addItem(s, "virote", -100);
    expect(s.items.virote).toBe(0);
    addItem(s, "pele", -3);
    expect(s.items.pele).toBe(0);
    addItem(s, "pele", 3);
    expect(s.items.pele).toBe(3);
  });
});

describe("salvar e carregar", () => {
  it("ida e volta", () => {
    const s = createStory();
    notify(s, { type: "enter", place: "vau" });
    say(s, "torvo", "Precisa de alguma", "Eu trago");
    for (let i = 0; i < 6; i++) notify(s, { type: "kill", kind: "chefe" });
    addItem(s, "pele", 2);
    s.flags.teste = true;
    expect(loadStory(saveStory(s))).toEqual(s);
  });

  it("lixo, tipo errado e campo faltando viram null", () => {
    const good = JSON.parse(saveStory(createStory())) as Record<string, unknown>;
    expect(loadStory("")).toBeNull();
    expect(loadStory("{")).toBeNull();
    expect(loadStory("null")).toBeNull();
    expect(loadStory("42")).toBeNull();
    expect(loadStory("[]")).toBeNull();
    expect(loadStory('{"gold":1}')).toBeNull();
    expect(loadStory(JSON.stringify({ ...good, gold: "10" }))).toBeNull();
    expect(loadStory(JSON.stringify({ ...good, gold: -5 }))).toBeNull();
    expect(loadStory(JSON.stringify({ ...good, level: 0 }))).toBeNull();
    expect(loadStory(JSON.stringify({ ...good, flags: { a: 1 } }))).toBeNull();
    expect(loadStory(JSON.stringify({ ...good, items: { virote: 1 } }))).toBeNull();
    expect(loadStory(JSON.stringify({ ...good, items: { ...(good.items as object), virote: 99 } }))).toBeNull();
    const { xp: _xp, ...semXp } = good;
    void _xp;
    expect(loadStory(JSON.stringify(semXp))).toBeNull();
    const { pendingPerks: _pp, ...semPerks } = good;
    void _pp;
    expect(loadStory(JSON.stringify(semPerks))).toBeNull();
  });
});

describe("bolsa de poções", () => {
  it("leva no máximo maxFlasks (3): addItem corta o resto", () => {
    const s = createStory();
    expect(s.maxFlasks).toBe(3);
    addItem(s, "pocao", 50);
    expect(s.items.pocao).toBe(3);
    s.maxFlasks = 4;
    addItem(s, "pocao", 50);
    expect(s.items.pocao).toBe(4);
  });

  it("Sága não vende com a bolsa cheia, e diz por quê", () => {
    const s = createStory();
    s.items.pocao = 3;
    s.gold = 200;
    const o = viewTalk(s, startTalk(s, "saga")).options[0];
    expect(o.enabled).toBe(false);
    expect(o.label).toContain("bolsa cheia");
    expect(o.label).toContain(`${POTION_PRICE} ouro`);
  });

  it("o selo devolvido com a bolsa cheia paga as poções em ouro, ao preço base", () => {
    const s = createStory();
    s.items.pocao = 3;
    s.items.selo = 1;
    const gold = s.gold;
    say(s, "saga", "Entregar o selo");
    expect(s.items.pocao).toBe(3);
    expect(s.gold).toBe(gold + QUEST_GOLD.selo + 2 * POTION_PRICE);
  });

  it("save antigo sem o contador de escamas carrega com 0, e as escamas salvas voltam", () => {
    const old = JSON.parse(saveStory(createStory())) as Record<string, unknown>;
    delete old.scales;
    expect(loadStory(JSON.stringify(old))?.scales).toBe(0);
    const s = createStory();
    s.scales = 4;
    expect(loadStory(saveStory(s))?.scales).toBe(4);
  });

  it("o XP do dragão cresce com a rodada da linhagem (60 × rodada^1,5), com 60 na primeira e sem virar torneira de nível", () => {
    expect(dragonXp(1)).toBe(DRAGON_XP_BASE);
    expect([1, 2, 4, 9, 16].map(dragonXp)).toEqual([60, 170, 480, 1620, 3840]);
    for (let r = 1; r < 40; r++) expect(dragonXp(r + 1), `rodada ${r + 1}`).toBeGreaterThan(dragonXp(r));
    // rodada inválida não rende menos que a primeira
    expect(dragonXp(0)).toBe(DRAGON_XP_BASE);
    // só com dragões, o nível 30 não chega antes da rodada 30 (a linhagem não substitui o resto do jogo)
    let total = 0;
    for (let r = 1; r < 30; r++) total += dragonXp(r);
    expect(total).toBeLessThan(xpForLevel(MAX_LEVEL));
    // uma rodada alta vale um degrau de nível de verdade: a 9ª paga quase o degrau do nível 14
    expect(dragonXp(9)).toBeGreaterThan((xpForLevel(14) - xpForLevel(13)) * 0.8);
  });

  it("o dragão da linhagem rende o XP da rodada (a vitória que fecha a missão continua valendo 200)", () => {
    const s = createStory();
    s.quests.linhagem.done = true; // missão já fechada: cada dragão é só da linhagem
    const xp = (round: number): number => {
      const before = s.xp;
      notify(s, { type: "duelWon", round });
      return s.xp - before;
    };
    expect(xp(1)).toBe(60);
    expect(xp(5)).toBe(dragonXp(5));
    expect(xp(5)).toBeGreaterThan(xp(1));
    const fresh = createStory();
    fresh.quests.linhagem.stage = 4;
    notify(fresh, { type: "duelWon", round: 1 });
    expect(fresh.xp).toBe(200);
  });

  it("escama é moeda no Bram: duas escamas compram a primeira camada de couraça (−8% de dano), e o ouro não compra", () => {
    const s = createStory();
    s.gold = 5000;
    s.scales = 1;
    // sem escama suficiente a opção está apagada e diz por quê; ouro não resolve
    const t = chooseTalk(s, startTalk(s, "bram"), optionIndex(s, startTalk(s, "bram"), "mostrar as escamas")).talk;
    if (!t) throw new Error("sem conversa");
    expect(t.node).toBe("escama");
    const i = optionIndex(s, t, "forjar");
    expect(viewTalk(s, t).options[i].label).toContain("falta escama");
    expect(viewTalk(s, t).options[i].enabled).toBe(false);
    chooseTalk(s, t, i);
    expect(s.scaleArmor).toBe(0);
    expect(s.gold).toBe(5000);
    // com 2 escamas compra: gasta as escamas, não o ouro, e o dano recebido cai
    s.scales = SCALE_ARMOR_PRICES[0];
    expect(damageTakenMult(s)).toBe(1);
    const ev = chooseTalk(s, t, i).events;
    expect(s.scaleArmor).toBe(1);
    expect(scalesHeld(s)).toBe(0);
    expect(s.gold).toBe(5000);
    expect(damageTakenMult(s)).toBeCloseTo(SCALE_ARMOR_MULT, 10);
    expect(ev.some((e) => e.type === "toast")).toBe(true);
  });

  it("a couraça de escama tem três camadas a 2, 3 e 4 escamas, multiplica com a Manopla e esgota", () => {
    expect([...SCALE_ARMOR_PRICES]).toEqual([2, 3, 4]);
    const s = createStory();
    s.scales = 20;
    s.flags.manopla = true;
    for (let n = 1; n <= SCALE_ARMOR_TIERS; n++) {
      const before = scalesHeld(s);
      const t = startTalk(s, "bram");
      const go = chooseTalk(s, t, optionIndex(s, t, "mostrar as escamas"));
      if (!go.talk) throw new Error("sem conversa");
      chooseTalk(s, go.talk, optionIndex(s, go.talk, "forjar"));
      expect(s.scaleArmor).toBe(n);
      expect(scalesHeld(s)).toBe(before - SCALE_ARMOR_PRICES[n - 1]);
      expect(damageTakenMult(s)).toBeCloseTo(MANOPLA_MULT * SCALE_ARMOR_MULT ** n, 10);
    }
    expect(scalesHeld(s)).toBe(20 - 9);
    // acabou: a opção de forjar some e o troféu da couraça aparece na bolsa
    const t = startTalk(s, "bram");
    const go = chooseTalk(s, t, optionIndex(s, t, "mostrar as escamas"));
    if (!go.talk) throw new Error("sem conversa");
    expect(optionIndex(s, go.talk, "forjar")).toBe(-1);
    expect(trophies(s).map((x) => x.id)).toEqual(["manopla", "couraEscama", "escama"]);
    expect(trophies(s).find((x) => x.id === "escama")?.n).toBe(11);
  });

  it("quem nunca ganhou escama não vê a oferta no Bram; save antigo carrega sem couraça, e a couraça salva volta", () => {
    const s = createStory();
    expect(optionIndex(s, startTalk(s, "bram"), "mostrar as escamas")).toBe(-1);
    s.scales = 3;
    expect(optionIndex(s, startTalk(s, "bram"), "mostrar as escamas")).toBeGreaterThanOrEqual(0);
    const old = JSON.parse(saveStory(createStory())) as Record<string, unknown>;
    delete old.scaleArmor;
    expect(loadStory(JSON.stringify(old))?.scaleArmor).toBe(0);
    s.scaleArmor = 1;
    const back = loadStory(saveStory(s));
    expect(back?.scaleArmor).toBe(1);
    expect(back ? scalesHeld(back) : -1).toBe(1);
    // camada que não existe não passa pelo esquema
    const bad = JSON.parse(saveStory(s)) as Record<string, unknown>;
    bad.scaleArmor = SCALE_ARMOR_TIERS + 1;
    expect(loadStory(JSON.stringify(bad))).toBeNull();
  });

  it("dívida de escama: quem deve não tem escama na mão, e a próxima camada de couraça só vem depois de paga", () => {
    const s = createStory();
    s.scales = 2;
    s.scalesLost = 3; // perdeu o duelo três vezes: deve 1
    expect(scalesHeld(s)).toBe(0);
    expect(scalesOwed(s)).toBe(1);
    // com 2 escamas ganhas e 1 devida, a camada de 2 escamas não se forja
    const t = startTalk(s, "bram");
    const go = chooseTalk(s, t, optionIndex(s, t, "mostrar as escamas"));
    if (!go.talk) throw new Error("sem conversa");
    expect(viewTalk(s, go.talk).options[optionIndex(s, go.talk, "forjar")].enabled).toBe(false);
    chooseTalk(s, go.talk, optionIndex(s, go.talk, "forjar"));
    expect(s.scaleArmor).toBe(0);
    // paga a dívida e sobra o bastante: forja
    s.scales = 5; // 5 − 3 perdidas = 2
    expect(scalesOwed(s)).toBe(0);
    chooseTalk(s, go.talk, optionIndex(s, go.talk, "forjar"));
    expect(s.scaleArmor).toBe(1);
    expect(SCALE_DEBT_MAX).toBe(3);
  });

  it("troféus da bolsa: nada no começo; a Manopla e as escamas aparecem com nome e texto em português", () => {
    const s = createStory();
    expect(trophies(s)).toEqual([]);
    expect(damageTakenMult(s)).toBe(1);
    s.flags.manopla = true;
    s.scales = 2;
    expect(damageTakenMult(s)).toBe(MANOPLA_MULT);
    expect(MANOPLA_MULT).toBe(0.85);
    const t = trophies(s);
    expect(t.map((x) => x.id)).toEqual(["manopla", "escama"]);
    expect(t[0].name).toBe("Manopla do Guardião");
    expect(t[1]).toMatchObject({ name: "Escama de dragão", n: 2 });
    for (const x of t) expect(x.desc.length).toBeGreaterThan(20);
  });

  it("save antigo (sem os campos novos) carrega com bolsa de 3, sem pistas, sem notas, e corta poção demais", () => {
    const old = JSON.parse(saveStory(createStory())) as Record<string, unknown>;
    delete old.maxFlasks;
    delete old.heardHints;
    delete old.notes;
    const items = { ...(old.items as Record<string, number>), pocao: 9 };
    delete (items as Record<string, number | undefined>).moeda;
    old.items = items;
    const back = loadStory(JSON.stringify(old));
    if (!back) throw new Error("save antigo não carregou");
    expect(back.maxFlasks).toBe(3);
    expect(back.heardHints).toEqual([]);
    expect(back.notes).toEqual([]);
    expect(back.items.moeda).toBe(0);
    expect(back.items.pocao).toBe(3);
  });

  it("ida e volta guarda pistas, notas e a bolsa maior", () => {
    const s = createStory();
    s.maxFlasks = 4;
    s.heardHints = [3, 9];
    s.notes = ["cova.2"];
    s.items.moeda = 2;
    expect(loadStory(saveStory(s))).toEqual(s);
  });
});

describe("Sága: preço da poção depende do que você fez com o selo", () => {
  const price = (s: Story): number => {
    const label = viewTalk(s, startTalk(s, "saga")).options[0].label;
    return Number(/\((\d+) ouro\)/.exec(label)?.[1]);
  };

  it("25 de início, 20 pra quem devolveu o selo, 30 pra quem o vendeu ao Dago", () => {
    const base = createStory();
    expect(price(base)).toBe(POTION_PRICE);

    const friend = createStory();
    friend.items.selo = 1;
    say(friend, "saga", "Entregar o selo");
    expect(price(friend)).toBe(POTION_PRICE_FRIEND);
    friend.gold = 100;
    friend.items.pocao = 0;
    const before = friend.gold;
    say(friend, "saga", "comprar uma poção");
    expect(before - friend.gold).toBe(POTION_PRICE_FRIEND);

    const foe = createStory();
    foe.items.selo = 1;
    say(foe, "dago", "o selo da guilda", "vender o selo");
    expect(price(foe)).toBe(POTION_PRICE_ANGRY);
    foe.gold = 100;
    foe.items.pocao = 0;
    const before2 = foe.gold;
    say(foe, "saga", "comprar uma poção");
    expect(before2 - foe.gold).toBe(POTION_PRICE_ANGRY);
  });

  it("o texto não promete mais que o preço: sem 'meia dúzia' e sem 'desconto se for ao túmulo'", () => {
    const s = createStory();
    for (const node of Object.values(TREES.saga.nodes)) {
      const text = typeof node.say === "function" ? node.say(s) : node.say;
      expect(text).not.toMatch(/meia d[uú]zia/i);
    }
    expect(viewTalk(s, { npc: "saga", node: "fim" }).text).toContain("duas poções");
  });
});

describe("a escolha do selo: devolver a Sága ou vender ao Dago", () => {
  it("vender rende mais ouro e menos poção, fecha a missão e muda a fala de Sága", () => {
    const s = createStory();
    s.items.selo = 1;
    s.items.pocao = 0;
    const gold = s.gold;
    const ev = say(s, "dago", "o selo da guilda", "vender o selo");
    expect(s.items.selo).toBe(0);
    expect(s.items.pocao).toBe(0);
    expect(s.gold).toBe(gold + QUEST_GOLD.selovendido);
    expect(QUEST_GOLD.selovendido).toBeGreaterThan(QUEST_GOLD.selo);
    expect(s.quests.selo).toEqual({ stage: 3, done: true });
    expect(s.flags.seloVendido).toBe(true);
    expect(ev.some((e) => e.type === "quest" && e.done)).toBe(true);
    expect(journal(s)[0].objective).toContain("Dago");
    expect(viewTalk(s, startTalk(s, "saga")).text).toContain("Dago");
    // e Sága não tem mais o que pedir
    const t = startTalk(s, "saga");
    expect(optionIndex(s, t, "Entregar o selo")).toBe(-1);
    expect(optionIndex(s, t, "Algo te incomoda")).toBe(-1);
  });

  it("a opção de vender só aparece com o selo e a missão aberta; 'ficar com ele' não muda nada", () => {
    const s = createStory();
    expect(optionIndex(s, startTalk(s, "dago"), "o selo da guilda")).toBe(-1);
    s.items.selo = 1;
    const gold = s.gold;
    say(s, "dago", "o selo da guilda", "[ficar com ele]");
    expect(s.items.selo).toBe(1);
    expect(s.gold).toBe(gold);
    expect(s.quests.selo.done).toBe(false);
    say(s, "saga", "Entregar o selo");
    expect(optionIndex(s, startTalk(s, "dago"), "o selo da guilda")).toBe(-1);
  });
});

describe("a escolha da carta: abrir o lacre ou entregar fechada", () => {
  it("fechada: Hakon paga 40 e ouve de Ilse; aberta: paga 15, comenta o lacre e a carta vira nota e pista", () => {
    const closed = createStory();
    say(closed, "ilse", "Levo a carta.");
    expect(closed.flags.cartaLida).toBeUndefined();
    expect(closed.notes).toEqual([]);
    expect(viewTalk(closed, startTalk(closed, "hakon")).text).not.toContain("lacre está quebrado");
    const g1 = closed.gold;
    say(closed, "hakon", "Entregar a carta");
    expect(closed.gold - g1).toBe(QUEST_GOLD.carta);

    const opened = createStory();
    say(opened, "ilse", "Levo a carta (e abro");
    expect(opened.flags.cartaLida).toBe(true);
    expect(opened.items.carta).toBe(1);
    expect(opened.notes).toEqual(["carta.ilse"]);
    expect(journalNotes(opened)[0].title).toBe("A carta de Ilse");
    expect(opened.heardHints).toEqual([12]);
    expect(viewTalk(opened, startTalk(opened, "hakon")).text).toContain("lacre está quebrado");
    const g2 = opened.gold;
    say(opened, "hakon", "Entregar a carta");
    expect(opened.gold - g2).toBe(QUEST_GOLD.cartalida);
    expect(QUEST_GOLD.cartalida).toBeLessThan(QUEST_GOLD.carta);
    expect(viewTalk(opened, { npc: "hakon", node: "lida" }).text).toContain("curiosidade");
    expect(viewTalk(opened, startTalk(opened, "ilse")).text).toContain("lacre veio quebrado");
    expect(viewTalk(closed, startTalk(closed, "ilse")).text).not.toContain("lacre");
  });
});

describe("Hakon avisa da emboscada", () => {
  it("antes da carta, 'alguma notícia da estrada?' marca o aviso; depois da emboscada o aviso some", () => {
    const s = createStory();
    expect(s.flags.hakonAvisou).toBeUndefined();
    say(s, "hakon", "Alguma notícia da estrada");
    expect(s.flags.hakonAvisou).toBe(true);
    s.flags.emboscada = true;
    expect(optionIndex(s, startTalk(s, "hakon"), "Alguma notícia")).toBe(-1);
  });

  it("depois da emboscada, Hakon e Ilse reagem, de jeitos diferentes com e sem o aviso", () => {
    const warned = createStory();
    warned.flags.hakonAvisou = true;
    warned.flags.emboscada = true;
    const unwarned = createStory();
    unwarned.flags.emboscada = true;
    const hakon = (s: Story): string => {
      const t = startTalk(s, "hakon");
      return viewTalk(s, chooseTalk(s, t, optionIndex(s, t, "Os bandidos da estrada")).talk as Talk).text;
    };
    expect(hakon(warned)).toContain("Um a menos");
    expect(hakon(unwarned)).toContain("gritaria");
    // Ilse, com a carta entregue, e antes disso
    for (const s of [warned, unwarned]) {
      s.quests.carta = { stage: 2, done: true };
      expect(viewTalk(s, startTalk(s, "ilse")).text).toContain("emboscada");
    }
    const mid = createStory();
    mid.flags.emboscada = true;
    mid.quests.carta.stage = 1;
    expect(viewTalk(mid, startTalk(mid, "ilse")).text).toContain("aço");
    // sem emboscada, a opção nem aparece
    expect(optionIndex(createStory(), startTalk(createStory(), "hakon"), "Os bandidos da estrada")).toBe(-1);
  });
});

describe("pistas dos achados", () => {
  const all = finds().map((f) => f.id);

  it("os 21 achados estão repartidos entre os 7 NPCs nomeados, 2 a 3 pra cada, sem repetir", () => {
    const given = Object.values(NPC_HINTS).flat();
    expect([...given].sort((a, b) => a - b)).toEqual(all);
    expect(Object.keys(NPC_HINTS).sort()).toEqual(["bram", "dago", "hakon", "ilse", "odila", "saga", "torvo"]);
    for (const [npc, ids] of Object.entries(NPC_HINTS)) {
      expect(ids?.length, npc).toBeGreaterThanOrEqual(2);
      expect(ids?.length, npc).toBeLessThanOrEqual(3);
    }
  });

  it("cada um fala as suas pistas, uma por visita, e a opção some quando acabaram", () => {
    for (const [npc, ids] of Object.entries(NPC_HINTS) as [NpcId, number[]][]) {
      const s = createStory();
      const mais: Talk = { npc, node: "mais" };
      for (let i = 0; i < ids.length; i++) {
        const r = chooseTalk(s, mais, optionIndex(s, mais, "o que há por aqui?"));
        expect(r.talk?.node, npc).toBe(`pista${i}`);
        expect(s.heardHints, npc).toEqual(ids.slice(0, i + 1));
      }
      expect(optionIndex(s, mais, "o que há por aqui?"), npc).toBe(-1);
      // o texto de cada nó carrega a pista do achado, dentro do limite
      ids.forEach((id, i) => {
        const text = viewTalk(s, { npc, node: `pista${i}` }).text;
        expect(text, `${npc} pista${i}`).toContain(finds().find((f) => f.id === id)?.hint ?? "?");
        expect(text.length).toBeLessThanOrEqual(260);
      });
    }
  });

  it("a pista ouvida do mapa do ermitão não é repetida pelo NPC, que passa à próxima", () => {
    const s = createStory();
    s.heardHints = [1];
    const mais: Talk = { npc: "odila", node: "mais" };
    const r = chooseTalk(s, mais, optionIndex(s, mais, "o que há por aqui?"));
    expect(r.talk?.node).toBe("pista1");
    expect(s.heardHints).toEqual([1, 2]);
    expect(r.events.some((e) => e.type === "toast")).toBe(true);
  });
});

describe("o ermitão mudo", () => {
  it("só gesta: o mapa, na primeira vez, anota as duas pistas mais perto da cabana que ainda não foram achadas", () => {
    const s = createStory();
    const hut = finds().find((f) => f.id === 5);
    if (!hut) throw new Error("sem cabana");
    const t = startTalk(s, "ermitao");
    expect(t.node).toBe("mapa");
    const nearest = finds()
      .filter((f) => f.id !== 5)
      .sort((a, b) => Math.hypot(a.x - hut.x, a.z - hut.z) - Math.hypot(b.x - hut.x, b.z - hut.z))
      .slice(0, 2)
      .map((f) => f.id);
    say(s, "ermitao", "[pegar o couro");
    expect([...s.heardHints].sort()).toEqual([...nearest].sort());
    expect(s.flags.ermitaoMapa).toBe(true);
    expect(startTalk(s, "ermitao").node).toBe("ola");
    // de novo não dá mais nada
    const before = [...s.heardHints];
    say(s, "ermitao", "[apontar o pico]");
    expect(s.heardHints).toEqual(before);
    // ele não fala: nenhuma fala tem aspas
    for (const node of Object.values(TREES.ermitao.nodes)) {
      const text = typeof node.say === "function" ? node.say(s) : node.say;
      expect(text).not.toMatch(/[“”"]/);
    }
  });

  it("achado já revirado fica de fora do mapa (o mundo conta pela ctx)", () => {
    const s = createStory();
    const t = startTalk(s, "ermitao");
    const hut = finds().find((f) => f.id === 5);
    if (!hut) throw new Error("sem cabana");
    const order = finds()
      .filter((f) => f.id !== 5)
      .sort((a, b) => Math.hypot(a.x - hut.x, a.z - hut.z) - Math.hypot(b.x - hut.x, b.z - hut.z))
      .map((f) => f.id);
    chooseTalk(s, t, 0, { found: [order[0]] });
    expect([...s.heardHints].sort((a, b) => a - b)).toEqual([order[1], order[2]].sort((a, b) => a - b));
  });

  it("revealNearest respeita o que já se ouviu e o que se achou", () => {
    const s = createStory();
    s.heardHints = [finds()[0].id];
    const got = revealNearest(s, [finds()[1].id], { x: finds()[0].x, z: finds()[0].z }, 3);
    expect(got).not.toContain(finds()[0].id);
    expect(got).not.toContain(finds()[1].id);
    expect(got).toHaveLength(3);
  });
});

describe("notas do diário", () => {
  it("cada nota entra uma vez, na ordem de leitura, e id desconhecido não entra", () => {
    const s = createStory();
    expect(addNote(s, "cova.2")).toBe(true);
    expect(addNote(s, "diario.7")).toBe(true);
    expect(addNote(s, "cova.2")).toBe(false);
    expect(addNote(s, "nao.existe")).toBe(false);
    expect(journalNotes(s).map((n) => n.id)).toEqual(["cova.2", "diario.7"]);
    for (const n of journalNotes(s)) expect(n.text.length).toBeGreaterThan(20);
  });

  it("toda nota que um tipo de achado pode dar existe", () => {
    for (const f of finds()) {
      const prefix = f.kind === "cova" ? "cova" : f.kind === "carroca" ? "diario" : f.kind === "ruina" ? "ruina" : null;
      if (!prefix) continue;
      const s = createStory();
      expect(addNote(s, `${prefix}.${f.id}`), `${prefix}.${f.id}`).toBe(true);
    }
  });
});

describe("loja de moedas antigas", () => {
  it("Sága e Dago compram a moeda por 30, e só mostram a opção com moeda na bolsa", () => {
    for (const npc of ["saga", "dago"] as const) {
      const s = createStory();
      expect(optionIndex(s, startTalk(s, npc), "vender uma moeda")).toBe(-1);
      s.items.moeda = 2;
      const gold = s.gold;
      say(s, npc, "vender uma moeda");
      expect(s.items.moeda).toBe(1);
      expect(s.gold).toBe(gold + COIN_VALUE);
    }
  });
});

describe("a primeira fala de Odila", () => {
  it("diz às claras que a besta precisa da Pedra de Brasa porque o virote comum só faz cócegas num dragão", () => {
    const s = createStory();
    const text = viewTalk(s, startTalk(s, "odila")).text;
    expect(text).toContain("Pedra de Brasa");
    expect(text).toContain("cócegas");
    expect(text).toContain("besta");
    expect(text).toContain("dragão");
    expect(text.length).toBeLessThanOrEqual(260);
  });
});

describe("experiência de abate: uma fonte só", () => {
  it("notify lê ACTOR[kind].xp pra todo tipo de inimigo", () => {
    for (const kind of Object.keys(ACTOR) as (keyof typeof ACTOR)[]) {
      const s = createStory();
      notify(s, { type: "kill", kind });
      expect(s.xp, kind).toBe(ACTOR[kind].xp);
    }
    const s = createStory();
    notify(s, { type: "kill", kind: "toString" });
    expect(s.xp).toBe(0);
  });
});

describe("o texto não promete o que o mundo não tem", () => {
  it("achado que cita esqueleto é carroça (a peça 'wreck' leva um); o Ermitão Mudo mora na cabana que leva o nome", () => {
    for (const f of finds()) if (/esqueleto/i.test(f.hint)) expect(f.kind, f.name).toBe("carroca");
    const mudo = finds().find((f) => f.name.includes("Ermitão Mudo"));
    const hermit = npcs().find((n) => n.id === "ermitao");
    if (!mudo || !hermit) throw new Error("sem ermitão");
    expect(mudo.kind).toBe("eremita");
    expect(Math.hypot(hermit.x - mudo.x, hermit.z - mudo.z)).toBeLessThan(12);
    // as outras cabanas não dizem que alguém mora lá
    for (const f of finds().filter((q) => q.kind === "eremita" && q.id !== mudo.id)) expect(f.hint, f.name).not.toMatch(/sempre acesa|fumaça/i);
  });
});
