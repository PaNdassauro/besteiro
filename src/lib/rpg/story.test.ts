import { describe, expect, it } from "vitest";
import { rand } from "../vec";
import { place, type PlaceId } from "../world/layout";
import { world } from "../world/world";
import {
  ITEMS,
  TREES,
  addItem,
  canFightDragon,
  chooseTalk,
  createStory,
  journal,
  loadStory,
  lootFor,
  notify,
  npcs,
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
  const PLACE_OF: Record<NpcId, PlaceId> = {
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
    expect([...ALL_NPCS].sort()).toEqual(Object.keys(PLACE_OF).sort());
  });

  it("ninguém está dentro de parede, e cada um fica perto do seu lugar", () => {
    const c = world().colliders;
    for (const n of npcs()) {
      expect(c.blocked(n.x, n.z, 0.4), `${n.id} dentro de parede`).toBe(false);
      const p = place(PLACE_OF[n.id]);
      expect(Math.hypot(n.x - p.x, n.z - p.z), `${n.id} longe de ${p.id}`).toBeLessThan(60);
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
  list.push(mid);
  return list;
}

describe("diálogos", () => {
  it("todo destino existe e toda fala é curta", () => {
    for (const id of ALL_NPCS) {
      const tree = TREES[id];
      for (const [name, node] of Object.entries(tree.nodes)) {
        for (const o of node.opts) {
          if (o.next && o.next !== "@entry") expect(tree.nodes[o.next], `${id}.${name} -> ${o.next}`).toBeDefined();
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
      else if (r < 0.17) notify(s, { type: "duelWon" });
      else if (r < 0.2) notify(s, { type: "enter", place: "vau" });
      else if (r < 0.22) notify(s, { type: "kill", kind: "chefe" });

      if (!talk) talk = startTalk(s, ALL_NPCS[Math.floor(next() * ALL_NPCS.length)]);
      const v = viewTalk(s, talk);
      expect(v.options.length).toBeGreaterThan(0);
      expect(v.options.some((o) => o.enabled)).toBe(true);
      talk = chooseTalk(s, talk, Math.floor(next() * v.options.length)).talk;
      if (s.gold < 0 || Object.values(s.items).some((n) => n < 0) || s.items.virote > s.maxBolts) {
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
    const duel = notify(s, { type: "duelWon" });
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
    notify(s, { type: "duelWon" });
    expect(s.quests.linhagem.done).toBe(true);
  });

  it("pegar a pedra sem ter falado com Odila também adianta", () => {
    const s = createStory();
    notify(s, { type: "pickup", item: "pedraBrasa", n: 1 });
    expect(s.quests.linhagem.stage).toBe(3);
  });

  it("o duelo só conta como missão no estágio certo", () => {
    const s = createStory();
    notify(s, { type: "duelWon" });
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

  it("o selo roubado: o chefe sempre solta o selo e Sága paga em ouro e poções", () => {
    const s = createStory();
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
    expect(s.gold).toBeGreaterThan(gold);
    expect(s.items.pocao).toBe(items.pocao + 2);
    expect(s.quests.selo.done).toBe(true);
  });

  it("o selo também vale se o jogador já o tinha antes de aceitar", () => {
    const s = createStory();
    addItem(s, "selo", 1);
    say(s, "saga", "Entregar o selo");
    expect(s.quests.selo.done).toBe(true);
  });

  it("besta nova: três melhorias, preço sobe, depois não tem mais", () => {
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
    expect(prices).toEqual([40, 60, 80]);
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

  it("Sága vende poção por 15 e Dago minério por 18", () => {
    const s = createStory();
    s.gold = 40;
    say(s, "saga", "comprar uma poção");
    expect(s.items.pocao).toBe(3);
    expect(s.gold).toBe(25);
    say(s, "dago", "comprar um minério");
    expect(s.items.minerio).toBe(1);
    expect(s.gold).toBe(7);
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
      expect(cur / prev).toBeGreaterThan(1.4);
      expect(cur / prev).toBeLessThan(1.6);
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
