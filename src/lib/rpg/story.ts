/**
 * A camada narrativa de Brumafria, toda pura: gente, diálogos, missões, inventário, lojas,
 * experiência, saque e salvamento. Nada de DOM nem three; o jogo só lê e chama.
 *
 * Contrato de `notify`: ele só avança missão e dá experiência. Quem chama aplica o saque
 * (`lootFor` + `addItem`) e o que o jogador pega do chão (`addItem`) antes ou depois, como quiser;
 * as missões que dependem de item olham o inventário, não o evento.
 */
import { z } from "zod";
import { T } from "../tuning";
import { rand } from "../vec";
import { finds } from "../world/finds";
import { place, type PlaceId } from "../world/layout";
import { allSites, type Site } from "../world/sites";
import { world } from "../world/world";
import { ACTOR, type ActorKind } from "./actors";
import { NOTES } from "./lore";

// ---------------------------------------------------------------------------------------------
// itens

export type ItemId = "virote" | "pocao" | "pele" | "minerio" | "selo" | "carta" | "pedraBrasa" | "moeda" | "remo" | "anzol" | "cartaSoldado";

export const ITEMS: Record<ItemId, { name: string; desc: string }> = {
  virote: { name: "Virote", desc: "Munição da besta. A aljava só leva o que cabe." },
  pocao: { name: "Poção", desc: "Cura. É o frasco do besteiro: amarga, quente e cara." },
  pele: { name: "Pele de lobo", desc: "Ainda fede a lobo. Torvo paga por cinco." },
  minerio: { name: "Minério", desc: "Ferro bruto da Mina Velha. Bram faz dele melhora de besta." },
  selo: { name: "Selo da guilda", desc: "Prova de que a conta da taverna está em dia. Com os bandidos, não estava." },
  carta: { name: "Carta de Ilse", desc: "Dobrada três vezes, lacrada com cera de peixe. Para Hakon, na torre." },
  pedraBrasa: { name: "Pedra de Brasa", desc: "Morna ao toque, mesmo no frio. Odila diz que ela escolhe a mão." },
  moeda: { name: "Moeda antiga", desc: "Cunhada antes da guarnição. Sága e Dago pagam por ela." },
  // objetos de história (fim das três cadeias dos miúdos, ver `chains.ts`): sem preço, ninguém compra
  remo: { name: "Remo do irmão", desc: "Pá gasta e um cabo cheio de nós, um por dia de espera. Não vale nada pra ninguém além de quem o perdeu." },
  anzol: { name: "Anzol de osso", desc: "Da pescadora do rio. Tem uma palavra entalhada que só se lê com a luz da pedra. Não pesca mais, mas guarda." },
  cartaSoldado: { name: "Carta do soldado", desc: "A última ordem do Forte, dobrada em quatro e guardada num muro. Hakon conhece a letra do capitão." },
};

const ITEM_IDS = Object.keys(ITEMS) as ItemId[];

/** Marca (em `story.flags`) de cada cadeia de miúdos concluída: libera a fala nova de Ilse, Sága ou Hakon. */
export const CHAIN_FLAG = { irmao: "fim.irmao", pescadora: "fim.pescadora", guarda: "fim.guarda" } as const;

// ---------------------------------------------------------------------------------------------
// estado

export type QuestId = "linhagem" | "peles" | "selo" | "besta" | "carta";
const QUEST_IDS: readonly QuestId[] = ["linhagem", "peles", "selo", "besta", "carta"];

/** Quem contou uma linha do diário de rastros: a marca de batedor, o laço de caçador ou a ossada. */
export const SCOUT_KINDS = ["marca", "laco", "ossada"] as const;
export type ScoutKind = (typeof SCOUT_KINDS)[number];
export const SCOUT_TITLE: Record<ScoutKind, string> = { marca: "Rastro do batedor", laco: "Aviso do laço", ossada: "O rumo da ossada" };

export type Story = {
  gold: number;
  items: Record<ItemId, number>;
  /** Tamanho da aljava (começa em 40). */
  maxBolts: number;
  /** Dano fixo a mais da besta, do reforço de Bram (começa em 0). */
  boltBonus: number;
  /** stage 0 = não começou. */
  quests: Record<QuestId, { stage: number; done: boolean }>;
  flags: Record<string, boolean>;
  xp: number;
  level: number;
  /** Níveis ganhos que ainda não viraram vantagem. */
  pendingPerks: number;
  /** Quantas poções cabem na bolsa (começa em 3; o frasco extra sobe). */
  maxFlasks: number;
  /** Achados (ids de `finds()`) de que o besteiro ouviu falar: o mapa desenha um `?` aproximado. */
  heardHints: number[];
  /** Marcos de beira de vale (índices de `WAYMARKS`) de que um bilhete falou: o mapa desenha um `*` aproximado até serem lidos. */
  heardMarks: number[];
  /** Miúdos (ids de `minors()`) de que o bilhete de outro miúdo falou, o elo seguinte de uma cadeia: `*` no mapa até serem pegos. */
  heardMinors: number[];
  /** Lugares (`PlaceId`), achados e marcos que uma marca de batedor revelou: `?` com o rumo certo no mapa e na bússola até serem descobertos. */
  scoutPlaces: string[];
  scoutFinds: number[];
  scoutMarks: number[];
  /** Matilhas e tocas de lobo que um laço de caçador marcou no mapa (`%`), pelo resto do jogo. */
  dangers: { x: number; z: number }[];
  /** O que cada marca e laço contou, em uma linha, pro diário (na ordem). */
  scoutLog: { kind: ScoutKind; text: string }[];
  /** Ervas de frasco guardadas na bolsa (a cada 3 e com lugar na bolsa viram um frasco; as que sobram esperam). */
  herbs: number;
  /** Notas lidas (ids de `lore.ts`), na ordem em que foram lidas. */
  notes: string[];
  /** Escamas de dragão ganhas: uma por dragão da linhagem abatido. As que Bram já forjou saem da conta (`scalesHeld`). */
  scales: number;
  /** Camadas de couraça de escama que Bram já forjou (0 a `SCALE_ARMOR_TIERS`); cada uma reduz o dano que se leva. */
  scaleArmor: number;
  /** Escamas perdidas em duelos de dragão perdidos (uma por morte no duelo, enquanto houver escama não gasta). */
  scalesLost: number;
};

export function createStory(): Story {
  return {
    gold: 10,
    items: { virote: 30, pocao: 2, pele: 0, minerio: 0, selo: 0, carta: 0, pedraBrasa: 0, moeda: 0, remo: 0, anzol: 0, cartaSoldado: 0 },
    maxBolts: 40,
    boltBonus: 0,
    quests: {
      linhagem: { stage: 0, done: false },
      peles: { stage: 0, done: false },
      selo: { stage: 0, done: false },
      besta: { stage: 0, done: false },
      carta: { stage: 0, done: false },
    },
    flags: {},
    xp: 0,
    level: 1,
    pendingPerks: 0,
    maxFlasks: T.flasks,
    heardHints: [],
    heardMarks: [],
    heardMinors: [],
    scoutPlaces: [],
    scoutFinds: [],
    scoutMarks: [],
    dangers: [],
    scoutLog: [],
    herbs: 0,
    notes: [],
    scales: 0,
    scaleArmor: 0,
    scalesLost: 0,
  };
}

export type StoryEvent =
  | { type: "quest"; title: string; text: string; done: boolean }
  | { type: "item"; item: ItemId; n: number }
  | { type: "gold"; n: number }
  | { type: "xp"; n: number }
  | { type: "level"; level: number }
  | { type: "toast"; text: string };

/** Quanto cabe de cada item: virote na aljava, poção na bolsa; o resto não tem teto. */
export function capOf(story: Story, item: ItemId): number {
  if (item === "virote") return story.maxBolts;
  if (item === "pocao") return story.maxFlasks;
  return Infinity;
}

/** Põe ou tira item, sem passar do teto (aljava, bolsa de poções) nem ficar abaixo de zero. */
export function addItem(story: Story, item: ItemId, n: number): void {
  const next = Math.max(0, story.items[item] + Math.trunc(n));
  story.items[item] = Math.min(next, capOf(story, item));
}

// ---------------------------------------------------------------------------------------------
// experiência

export const MAX_LEVEL = 30;

/** Experiência total pra chegar ao nível: 100 pro 2, e cada nível custa 1,25× o anterior. */
export function xpForLevel(level: number): number {
  let total = 0;
  let step = 100;
  for (let l = 2; l <= level; l++) {
    total += Math.round(step);
    step *= 1.25;
  }
  return total;
}

/**
 * XP do dragão da linhagem na rodada `round` (1 = o primeiro): 60 × rodada^1,5, arredondado.
 * Por quê: o dragão fica mais forte a cada rodada (`createDragon(round)`) e o degrau de nível cresce 1,25×; um valor
 * fixo de 60 vira troco já no nível 8 (degrau ~480), e linear (60 × rodada) ainda é troco no 15 (degrau ~1.800).
 * Com 1,5 a rodada 9 vale 1.620, quase um degrau inteiro do nível 14, e a rodada 16 vale 3.840, um do nível 18.
 * Como a curva é sublinear no degrau, o teto (nível 30, 258 mil de XP) só se alcança lá pela rodada 40 só com dragões.
 */
export const DRAGON_XP_BASE = 60;
export const dragonXp = (round: number): number => Math.round(DRAGON_XP_BASE * Math.max(1, Math.floor(round)) ** 1.5);

/** Experiência de um abate: uma fonte só, `ACTOR[kind].xp`. Tipo desconhecido não rende nada. */
const killXp = (kind: string): number => (Object.prototype.hasOwnProperty.call(ACTOR, kind) ? ACTOR[kind as ActorKind].xp : 0);
export const QUEST_XP: Record<QuestId, number> = { linhagem: 250, peles: 100, selo: 150, besta: 100, carta: 80 };

export function gainXp(s: Story, ev: StoryEvent[], n: number): void {
  if (n <= 0) return;
  s.xp += n;
  ev.push({ type: "xp", n });
  while (s.level < MAX_LEVEL && s.xp >= xpForLevel(s.level + 1)) {
    s.level++;
    s.pendingPerks++;
    ev.push({ type: "level", level: s.level });
  }
}

export function grantGold(s: Story, ev: StoryEvent[], n: number): void {
  const real = Math.max(n, -s.gold);
  if (real === 0) return;
  s.gold += real;
  ev.push({ type: "gold", n: real });
}

export function grantItem(s: Story, ev: StoryEvent[], item: ItemId, n: number): void {
  const before = s.items[item];
  addItem(s, item, n);
  const delta = s.items[item] - before;
  if (delta !== 0) ev.push({ type: "item", item, n: delta });
}

// ---------------------------------------------------------------------------------------------
// gente: onde cada um mora

export type NpcId = "odila" | "bram" | "saga" | "torvo" | "ilse" | "hakon" | "dago" | "ermitao" | "aldea" | "aldeao" | "guarda";
export type NpcLook = "ancia" | "ferreiro" | "taverneira" | "cacador" | "pescadora" | "vigia" | "mineiro" | "aldea" | "aldeao" | "guarda";
export type NpcDef = { id: NpcId; name: string; title: string; look: NpcLook; x: number; z: number; yaw: number };

const NPC_INFO: Record<NpcId, { name: string; title: string; look: NpcLook }> = {
  odila: { name: "Odila", title: "a anciã", look: "ancia" },
  bram: { name: "Bram", title: "o ferreiro", look: "ferreiro" },
  saga: { name: "Sága", title: "a taverneira", look: "taverneira" },
  torvo: { name: "Torvo", title: "o caçador", look: "cacador" },
  ilse: { name: "Ilse", title: "a pescadora", look: "pescadora" },
  hakon: { name: "Hakon", title: "o vigia", look: "vigia" },
  dago: { name: "Dago", title: "o mineiro", look: "mineiro" },
  ermitao: { name: "Ermitão", title: "o mudo", look: "cacador" },
  aldea: { name: "Aldeã", title: "moradora", look: "aldea" },
  aldeao: { name: "Aldeão", title: "morador", look: "aldeao" },
  guarda: { name: "Guarda", title: "do portão", look: "guarda" },
};

const NPC_ORDER: readonly NpcId[] = ["odila", "bram", "saga", "torvo", "ilse", "hakon", "dago", "ermitao", "aldea", "aldeao", "guarda"];

/** Giro que olha na direção (dx, dz): yaw 0 olha pra -z e cresce virando à esquerda. */
const yawToward = (dx: number, dz: number): number => Math.atan2(-dx, -dz);

function siteOf(kind: Site["kind"], at: PlaceId, pick?: (a: Site, b: Site) => number): Site {
  const list = allSites().filter((s) => s.kind === kind && s.place === at);
  if (list.length === 0) throw new Error(`sem ${kind} em ${at}`);
  return pick ? [...list].sort(pick)[0] : list[0];
}

/** A cabana de um achado de ermitão. */
function findHut(findId: number): Site {
  const hut = allSites().find((s) => s.kind === "hut" && s.find === findId);
  if (!hut) throw new Error(`sem cabana no achado ${findId}`);
  return hut;
}

/** Ponto na frente da construção (a frente local +z), a meia profundidade mais 1,6 m. */
function frontOf(s: Site, lateral = 0, extra = 0): { x: number; z: number } {
  const d = s.d / 2 + 1.6 + extra;
  return { x: s.x + Math.sin(s.rot) * d + Math.cos(s.rot) * lateral, z: s.z + Math.cos(s.rot) * d - Math.sin(s.rot) * lateral };
}

/** Empurra pra fora de parede e, se mesmo assim sobrar colisão, procura o chão livre mais perto. */
function settle(x: number, z: number): { x: number; z: number } {
  const c = world().colliders;
  const p = { x, z };
  c.resolve(p, 0.5);
  if (!c.blocked(p.x, p.z, 0.5)) return p;
  for (let ring = 1; ring <= 8; ring++) {
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const q = { x: x + Math.cos(a) * ring, z: z + Math.sin(a) * ring };
      c.resolve(q, 0.5);
      if (!c.blocked(q.x, q.z, 0.5)) return q;
    }
  }
  return p;
}

let npcCache: NpcDef[] | null = null;

/** Onde cada um fica. Calculado uma vez a partir das construções. */
export function npcs(): NpcDef[] {
  if (npcCache) return npcCache;
  const vau = place("vau");
  const nearVau = (a: Site, b: Site): number => Math.hypot(a.x - vau.x, a.z - vau.z) - Math.hypot(b.x - vau.x, b.z - vau.z);
  const estrada = place("estrada");
  const nearRoad = (a: Site, b: Site): number => Math.hypot(a.x - estrada.x, a.z - estrada.z) - Math.hypot(b.x - estrada.x, b.z - estrada.z);

  // de frente pra construção, olhando pra longe dela
  const out = (s: Site, extra = 0): { x: number; z: number; yaw: number } => ({ ...frontOf(s, 0, extra), yaw: yawToward(Math.sin(s.rot), Math.cos(s.rot)) });
  // ao lado de uma coisa pequena, olhando pra ela
  const beside = (s: Site): { x: number; z: number; yaw: number } => {
    const p = frontOf(s);
    return { ...p, yaw: yawToward(s.x - p.x, s.z - p.z) };
  };
  const gate = siteOf("gate", "vau", nearRoad);
  const gp = frontOf(gate, 2);

  const spots: Record<NpcId, { x: number; z: number; yaw: number }> = {
    odila: out(siteOf("shrine", "vau")),
    bram: out(siteOf("forge", "vau")),
    saga: out(siteOf("longhouse", "vau")),
    torvo: beside(siteOf("campfire", "acampamento")),
    // a casa fica a ~14 m da margem: desce até perto da água, ainda em terra
    ilse: out(siteOf("house", "lago"), 3),
    hakon: out(siteOf("tower", "torre")),
    dago: out(siteOf("mineEntrance", "mina")),
    // a cabana do Ermitão Mudo (achado 5) é uma construção de achado: sem `place`
    ermitao: out(findHut(5)),
    aldea: beside(siteOf("well", "vau")),
    aldeao: beside(
      allSites()
        .filter((s) => s.place === "vau" && (s.kind === "cart" || s.kind === "crates"))
        .sort(nearVau)[0],
    ),
    guarda: { ...gp, yaw: yawToward(gate.x - gp.x, gate.z - gp.z) },
  };

  npcCache = NPC_ORDER.map((id) => {
    const sp = spots[id];
    const p = settle(sp.x, sp.z);
    return { id, ...NPC_INFO[id], x: p.x, z: p.z, yaw: sp.yaw };
  });
  return npcCache;
}

function npcAt(id: NpcId): { x: number; z: number } {
  const n = npcs().find((q) => q.id === id);
  if (!n) throw new Error(`npc desconhecido: ${id}`);
  return { x: n.x, z: n.z };
}

const placeAt = (id: PlaceId): { x: number; z: number } => {
  const p = place(id);
  return { x: p.x, z: p.z };
};

// ---------------------------------------------------------------------------------------------
// missões

const QUEST_TITLE: Record<QuestId, string> = {
  linhagem: "A Linhagem da Cinza",
  peles: "Peles pro inverno",
  selo: "O selo roubado",
  besta: "Ferro velho, besta nova",
  carta: "Carta pra torre",
};

const PELES_NEEDED = 5;
const PELES_QUIVER_BONUS = 20;
export const BOLT_BONUS_STEP = 4;
export const BESTA_MAX = 3;
/**
 * REGRA "A PEDRA ACORDADA SOMA 8 AO VIROTE NO DUELO": com a Pedra de Brasa entregue a Odila (`flags.pedraAcordada`), o
 * virote do duelo ganha um bônus fixo de dano, por cima de tudo: vantagens e os reforços de Bram continuam valendo
 * cada um (sem reforço o besteiro de base fere com 20, com os três com 32).
 */
export const PEDRA_BOLT_BONUS = 8;
/** Dano de base do virote no duelo: vantagens + reforço de Bram, mais o bônus da Pedra se ela foi acordada. */
export const duelBoltDamage = (boltDamage: number, boltBonus: number, pedraAcordada: boolean): number =>
  boltDamage + boltBonus + (pedraAcordada ? PEDRA_BOLT_BONUS : 0);
const BESTA_ORE = 3;
/** Preço em ouro de cada rodada de reforço da besta (o minério vem à parte). O terceiro subiu de 320 pra 350 na rodada 17: a razão renda ÷ gasto de `economy.test.ts` estava a 0,0016 do teto (1,3684 de 1,37) e agora fica a ~0,02 do 1,35. */
export const BESTA_PRICES: readonly number[] = [100, 220, 350];
const bestaDone = (s: Story): number => Math.min(BESTA_MAX, Math.round(s.boltBonus / BOLT_BONUS_STEP));
const bestaPrice = (s: Story): number => BESTA_PRICES[Math.min(BESTA_PRICES.length - 1, bestaDone(s))];
/** Precisa de mais minério? (baú e loja só dão enquanto a besta ainda aceita reforço) */
export const needsOre = (s: Story): boolean => bestaDone(s) < BESTA_MAX && s.items.minerio < BESTA_MAX * BESTA_ORE;

/** Ouro que cada missão paga (a soma sai daqui, pro teste de economia). */
export const QUEST_GOLD = { linhagem: 100, selo: 80, selovendido: 220, peles: 45, carta: 40, cartalida: 15 } as const;
/**
 * A escolha do selo, na conta de quem compra M poções daqui pra frente: devolver a Sága rende 80 + duas
 * poções e as outras saem a 20 (80 − 20·(M−2)); vender ao Dago rende 220 e as poções saem a 30 (220 − 30·M).
 * Empatam em M = 10 (o modelo de poções de `economy.test.ts` dá ~10 numa partida): com menos compras que isso o selo vendido rende mais, com mais compras a amizade de Sága vence.
 */
export const SEAL_BREAK_EVEN_POTIONS = 10;
/** Ouro do primeiro dragão abatido: o tesouro do covil, o valor de design (120). Não é botão de economia: a folga do teto vem do preço do minério (`ORE_PRICE`) e do terceiro reforço (`BESTA_PRICES`). */
export const DRAGON_GOLD = 120;
/**
 * Ouro do dragão da rodada `round`: só o primeiro paga (`DRAGON_GOLD`); do segundo em diante o prêmio é escama e XP,
 * sem ouro. Era 120 por dragão; com a renda contando os mesmos dragões que o dano do duelo (economia honesta), a
 * linhagem inteira dava ouro sem destino e a economia estourava o teto de renda.
 */
export const dragonGold = (round: number): number => (round <= 1 ? DRAGON_GOLD : 0);
/** Dano recebido com a Manopla do Guardião: −15%. */
export const MANOPLA_MULT = 0.85;
export const hasManopla = (s: Pick<Story, "flags">): boolean => s.flags.manopla === true;
/**
 * Couraça de escama (quarta melhoria de Bram, paga só em escamas): três camadas, a 2, 3 e 4 escamas. Cada camada
 * deixa o besteiro levar 8% menos dano (multiplica com a Manopla); as três juntas, ~22% menos.
 */
export const SCALE_ARMOR_PRICES: readonly number[] = [2, 3, 4];
export const SCALE_ARMOR_TIERS = SCALE_ARMOR_PRICES.length;
export const SCALE_ARMOR_MULT = 0.92;
/** Escamas que a couraça já gastou. */
const scalesSpent = (s: Pick<Story, "scaleArmor">): number => SCALE_ARMOR_PRICES.slice(0, s.scaleArmor).reduce((a, b) => a + b, 0);
type ScaleBook = Pick<Story, "scales" | "scaleArmor" | "scalesLost">;
/** Saldo de escamas: as ganhas, menos as que Bram forjou e as que a morte no duelo levou. Negativo = dívida. */
const scalesNet = (s: ScaleBook): number => s.scales - scalesSpent(s) - s.scalesLost;
/** Escamas na bolsa (nunca negativo: quem deve não tem escama nenhuma pra gastar). */
export const scalesHeld = (s: ScaleBook): number => Math.max(0, scalesNet(s));
/** Escamas que o besteiro deve ao cume: perder o duelo sem escama sobrando vira dívida, paga com os próximos dragões. */
export const scalesOwed = (s: ScaleBook): number => Math.max(0, -scalesNet(s));
/** Teto da dívida: morrer sem parar não afunda o jogo (3 dragões a mais pra sair do buraco). */
export const SCALE_DEBT_MAX = 3;
/** Preço em escamas da próxima camada, ou null se a couraça já está inteira. */
export const scaleArmorPrice = (s: Pick<Story, "scaleArmor">): number | null => SCALE_ARMOR_PRICES[s.scaleArmor] ?? null;
/** Quanto do dano o besteiro leva (1 sem troféu de defesa): Manopla e couraça de escama se multiplicam. */
export const damageTakenMult = (s: Pick<Story, "flags" | "scaleArmor">): number =>
  (hasManopla(s) ? MANOPLA_MULT : 1) * SCALE_ARMOR_MULT ** s.scaleArmor;

/** Troféus permanentes que a bolsa lista: o que vale, com nome e texto em português. */
export type Trophy = { id: "manopla" | "escama" | "couraEscama"; name: string; desc: string; n: number };
export function trophies(s: Pick<Story, "flags"> & ScaleBook): Trophy[] {
  const out: Trophy[] = [];
  if (hasManopla(s)) {
    out.push({ id: "manopla", name: "Manopla do Guardião", desc: "Ossos e ferro frio do fundo do túmulo. Você apanha 15% menos, em qualquer luta.", n: 1 });
  }
  if (s.scaleArmor > 0) {
    const pct = Math.round((1 - SCALE_ARMOR_MULT ** s.scaleArmor) * 100);
    out.push({ id: "couraEscama", name: "Couraça de escama", desc: `Escama de dragão forjada por Bram. Você apanha ${pct}% menos, em qualquer luta.`, n: s.scaleArmor });
  }
  const held = scalesHeld(s);
  if (held > 0) {
    out.push({ id: "escama", name: "Escama de dragão", desc: "Ainda quente. Cada dragão da linhagem deixa uma. Bram troca escamas por couraça.", n: held });
  }
  return out;
}
/** Poção na loja de Sága: o preço base, o de quem devolveu o selo a ela e o de quem o vendeu pra outro. */
export const POTION_PRICE = 25;
export const POTION_PRICE_FRIEND = 20;
export const POTION_PRICE_ANGRY = 30;
/**
 * Minério no Dago: o preço de uma poção (`POTION_PRICE`), porque é o mesmo tipo de compra (uma unidade de consumo no
 * balcão de um vendedor sem concorrente) e porque tinha ficado a 18, mais barato que a poção, sendo que o minério é o gargalo
 * da besta (3 por reforço, 9 no total) e só 20% dos mortos o soltam. Era 18 duplicado em dois lugares (a loja e o teste de economia).
 */
export const ORE_PRICE = POTION_PRICE;
/** Quanto a loja paga por uma moeda antiga. */
export const COIN_VALUE = 20;

/** Sága faz preço de amiga a quem devolveu o selo; encarece pra quem o vendeu ao Dago. */
export const potionPrice = (s: Story): number =>
  s.flags.seloVendido ? POTION_PRICE_ANGRY : s.quests.selo.done ? POTION_PRICE_FRIEND : POTION_PRICE;

type Goal = { text: string; target: { x: number; z: number } | null };

/** O que falta fazer na missão, e pra onde a bússola aponta. */
function goalOf(s: Story, id: QuestId): Goal {
  const q = s.quests[id];
  switch (id) {
    case "linhagem":
      if (q.done) return { text: "A linhagem segue. O Dragão Rubro caiu.", target: null };
      switch (q.stage) {
        case 2:
          return { text: "Traga a Pedra de Brasa do fundo do Túmulo de Ossofundo.", target: placeAt("tumulo") };
        case 3:
          return { text: "Leve a Pedra de Brasa a Odila.", target: npcAt("odila") };
        case 4:
          return { text: "Suba o Pico da Cinza e abata o Dragão Rubro.", target: placeAt("pico") };
        case 5:
          return { text: "Volte a Odila e conte o que houve.", target: npcAt("odila") };
        default:
          return { text: "Fale com Odila, a anciã, no Vau do Corvo.", target: npcAt("odila") };
      }
    case "peles": {
      if (q.done) return { text: `Torvo tem as peles. A aljava agora leva ${s.maxBolts} virotes.`, target: null };
      const n = s.items.pele;
      return n >= PELES_NEEDED
        ? { text: "Leve as 5 peles de lobo a Torvo, no Acampamento.", target: npcAt("torvo") }
        : { text: `Cace lobos nas matas: ${n}/${PELES_NEEDED} peles.`, target: null };
    }
    case "selo":
      if (q.done) return { text: q.stage >= 3 ? "O selo foi vendido ao Dago. Sága não perdoa e cobra mais caro." : "O selo voltou pra Sága.", target: null };
      return s.items.selo > 0
        ? { text: "Devolva o selo da guilda a Sága, na taverna.", target: npcAt("saga") }
        : { text: "Tome o selo do chefe dos bandidos, no Forte Quebrado.", target: placeAt("forte") };
    case "besta": {
      if (q.done) return { text: "A besta não aguenta mais reforço.", target: null };
      const price = bestaPrice(s);
      if (s.items.minerio < BESTA_ORE) {
        return { text: `Reúna ${BESTA_ORE} minérios (${s.items.minerio}/${BESTA_ORE}). Dago vende na Mina Velha.`, target: placeAt("mina") };
      }
      if (s.gold < price) return { text: `Junte ${price} de ouro pra Bram (você tem ${s.gold}).`, target: null };
      return { text: `Leve ${BESTA_ORE} minérios e ${price} de ouro a Bram, na ferraria.`, target: npcAt("bram") };
    }
    case "carta":
      if (q.done) return { text: "A carta chegou à torre.", target: null };
      return { text: "Leve a carta de Ilse a Hakon, na Torre do Vigia.", target: npcAt("hakon") };
  }
}

function setStage(s: Story, ev: StoryEvent[], id: QuestId, stage: number, done = false): void {
  s.quests[id] = { stage, done };
  ev.push({ type: "quest", title: QUEST_TITLE[id], text: goalOf(s, id).text, done });
}

function finishQuest(s: Story, ev: StoryEvent[], id: QuestId, stage: number): void {
  setStage(s, ev, id, stage, true);
  gainXp(s, ev, QUEST_XP[id]);
}

export type JournalEntry = { id: QuestId; title: string; objective: string; done: boolean; target: { x: number; z: number } | null };

/** Diário: só as missões começadas, as ativas primeiro. */
export function journal(story: Story): JournalEntry[] {
  const list = QUEST_IDS.filter((id) => story.quests[id].stage > 0 || story.quests[id].done).map((id): JournalEntry => {
    const g = goalOf(story, id);
    const done = story.quests[id].done;
    return { id, title: QUEST_TITLE[id], objective: g.text, done, target: done ? null : g.target };
  });
  return [...list.filter((e) => !e.done), ...list.filter((e) => e.done)];
}

/** A besta fere dragão depois que Odila acorda a pedra. */
export function canFightDragon(story: Story): boolean {
  return story.quests.linhagem.stage >= 4 || story.quests.linhagem.done;
}

// ---------------------------------------------------------------------------------------------
// saque

export function lootFor(kind: string, seed: number): { loot: { item: ItemId; n: number }[]; gold: number; seed: number } {
  let s = seed;
  const roll = (): number => {
    const [v, next] = rand(s);
    s = next;
    return v;
  };
  const loot: { item: ItemId; n: number }[] = [];
  let gold = 0;
  switch (kind) {
    case "lobo":
      if (roll() < 0.7) loot.push({ item: "pele", n: 1 });
      break;
    case "bandido":
    case "arqueiro":
      gold = 4 + Math.floor(roll() * 11);
      if (roll() < 0.3) loot.push({ item: "virote", n: 3 + Math.floor(roll() * 4) });
      if (roll() < 0.12) loot.push({ item: "pocao", n: 1 });
      break;
    case "chefe":
      loot.push({ item: "selo", n: 1 });
      gold = 40 + Math.floor(roll() * 21);
      break;
    case "morto":
      gold = 2 + Math.floor(roll() * 9);
      if (roll() < 0.2) loot.push({ item: "minerio", n: 1 });
      break;
    case "guardiao":
      gold = 60;
      break;
    default:
      break;
  }
  return { loot, gold, seed: s };
}

// ---------------------------------------------------------------------------------------------
// o que acontece no mundo

export type Happening =
  | { type: "kill"; kind: string }
  | { type: "pickup"; item: ItemId; n: number }
  | { type: "enter"; place: string }
  /** `round`: a rodada da linhagem do dragão abatido (1 = o primeiro). */
  | { type: "duelWon"; round: number };

const ENTER_TOAST: Record<string, { flag: string; text: string }> = {
  cripta: { flag: "viu.cripta", text: "O ar da cripta pesa. Algo lá embaixo guarda a pedra." },
  forte: { flag: "viu.forte", text: "Forte Quebrado. Fumaça de fogueira e voz de bandido." },
  pico: { flag: "viu.pico", text: "O Pico da Cinza. A cinza cai como neve suja." },
};

/** Algo aconteceu no mundo: dá experiência e adianta missão. Muda `story`. */
export function notify(story: Story, h: Happening): StoryEvent[] {
  const ev: StoryEvent[] = [];
  const main = story.quests.linhagem;
  switch (h.type) {
    case "kill":
      gainXp(story, ev, killXp(h.kind));
      break;
    case "pickup":
      if (h.item === "pedraBrasa" && !main.done && main.stage <= 2) setStage(story, ev, "linhagem", 3);
      break;
    case "enter": {
      if (h.place === "vau" && main.stage === 0 && !main.done) setStage(story, ev, "linhagem", 1);
      const t = ENTER_TOAST[h.place];
      if (t && !story.flags[t.flag]) {
        story.flags[t.flag] = true;
        ev.push({ type: "toast", text: t.text });
      }
      break;
    }
    case "duelWon":
      if (main.stage === 4 && !main.done) {
        setStage(story, ev, "linhagem", 5);
        gainXp(story, ev, 200);
      } else {
        gainXp(story, ev, dragonXp(h.round));
      }
      break;
  }
  return ev;
}

// ---------------------------------------------------------------------------------------------
// diálogo: uma tabela de nós, não um monte de if

/** O que o mundo conta à conversa e a história sozinha não sabe. */
export type TalkCtx = { /** achados (ids) já revirados */ found: readonly number[] };
const NO_CTX: TalkCtx = { found: [] };

type Fx = (s: Story, ev: StoryEvent[], ctx: TalkCtx) => void;
type Cond = (s: Story) => boolean;

export type TalkOption = {
  label: string | ((s: Story) => string);
  /** Se falso, a opção nem aparece. */
  show?: Cond;
  /** Se falso, aparece apagada e não faz nada. */
  can?: Cond;
  run?: Fx;
  /** Id do nó seguinte, "@entry" (a abertura de agora) ou nada (fim da conversa). Em função: lida ANTES de `run`. */
  next?: string | ((s: Story) => string);
};
export type TalkNode = { say: string | ((s: Story) => string); opts: TalkOption[] };
export type TalkTree = { entry: (s: Story) => string; nodes: Record<string, TalkNode> };

const SAIR: TalkOption = { label: "[sair]" };
const MAIS: TalkOption = { label: "conversar", next: "mais" };
const voltar = (next = "mais"): TalkOption => ({ label: "[voltar]", next });
const ENTRY = "@entry";

/** Opção de loja: tira o ouro, põe o item, e diz por que está apagada. O preço pode depender de quem compra. */
function shop(o: {
  noun: string;
  item: ItemId;
  qty: number;
  price: number | ((s: Story) => number);
  next: string;
  full?: (s: Story) => string | null;
}): TalkOption {
  const priceOf = (s: Story): number => (typeof o.price === "function" ? o.price(s) : o.price);
  const block = (s: Story): string | null => o.full?.(s) ?? (s.gold < priceOf(s) ? "falta ouro" : null);
  return {
    label: (s) => {
      const base = `comprar ${o.noun} (${priceOf(s)} ouro)`;
      const why = block(s);
      return why ? `${base} — ${why}` : base;
    },
    can: (s) => block(s) === null,
    run: (s, ev) => {
      grantGold(s, ev, -priceOf(s));
      grantItem(s, ev, o.item, o.qty);
    },
    next: o.next,
  };
}

/** Opção de venda de uma moeda antiga: só aparece com moeda na bolsa. */
const sellCoin = (next: string): TalkOption => ({
  label: `vender uma moeda antiga (${COIN_VALUE} ouro)`,
  show: (s) => s.items.moeda > 0,
  run: (s, ev) => {
    grantItem(s, ev, "moeda", -1);
    grantGold(s, ev, COIN_VALUE);
  },
  next,
});

/** Dá `n` poções até onde a bolsa deixa; o que não couber vem em ouro, pelo preço base. */
function grantPotions(s: Story, ev: StoryEvent[], n: number): void {
  const room = Math.max(0, s.maxFlasks - s.items.pocao);
  const got = Math.min(n, room);
  if (got > 0) grantItem(s, ev, "pocao", got);
  if (n > got) grantGold(s, ev, (n - got) * POTION_PRICE);
}

const lacks = (s: Story, price: number, ore: number): string | null => {
  const falta: string[] = [];
  if (s.items.minerio < ore) falta.push("minério");
  if (s.gold < price) falta.push("ouro");
  return falta.length ? `falta ${falta.join(" e ")}` : null;
};


// ---------------------------------------------------------------------------------------------
// pistas e notas

/** Quem conta o quê: os 21 achados repartidos pela geografia (o mais perto de cada um), 3 pistas por cabeça. */
export const NPC_HINTS: Readonly<Partial<Record<NpcId, readonly number[]>>> = {
  odila: [1, 2, 3],
  bram: [6, 8, 9],
  saga: [13, 14, 15],
  torvo: [11, 12, 16],
  ilse: [17, 20, 21],
  hakon: [7, 18, 19],
  dago: [4, 5, 10],
};

/** Anota que o besteiro ouviu falar do achado. Devolve se era novidade. */
export function hearHint(s: Story, id: number): boolean {
  if (s.heardHints.includes(id) || !finds().some((f) => f.id === id)) return false;
  s.heardHints.push(id);
  return true;
}

/**
 * O mapa do ermitão: anota as `n` pistas mais perto de `from` entre os achados que o besteiro ainda
 * não revirou nem ouviu. Devolve os ids anotados.
 */
export function revealNearest(s: Story, found: readonly number[], from: { x: number; z: number }, n: number, excludeId = -1): number[] {
  const near = finds()
    .filter((f) => f.id !== excludeId && !found.includes(f.id) && !s.heardHints.includes(f.id))
    .sort((a, b) => Math.hypot(a.x - from.x, a.z - from.z) - Math.hypot(b.x - from.x, b.z - from.z))
    .slice(0, n);
  for (const f of near) hearHint(s, f.id);
  return near.map((f) => f.id);
}

/** Lê uma nota (página de diário, lápide, carta). Devolve se era nova. */
export function addNote(s: Story, id: string): boolean {
  if (!Object.prototype.hasOwnProperty.call(NOTES, id) || s.notes.includes(id)) return false;
  s.notes.push(id);
  return true;
}

/** Título de uma nota (vazio se não existe). */
export const NOTES_TITLE = (id: string): string => (Object.prototype.hasOwnProperty.call(NOTES, id) ? NOTES[id].title : "");

export type NoteEntry = { id: string; title: string; text: string };

/** Seção "notas" do diário: o que o besteiro leu, na ordem em que leu. */
export function journalNotes(story: Story): NoteEntry[] {
  const read = story.notes.flatMap((id) => (Object.prototype.hasOwnProperty.call(NOTES, id) ? [{ id, ...NOTES[id] }] : []));
  // o que marcas e laços contaram (uma linha cada), depois das notas lidas
  const scouted = story.scoutLog.map((l, i) => ({ id: `scout.${i}`, title: SCOUT_TITLE[l.kind], text: l.text }));
  return [...read, ...scouted];
}

/**
 * O ramo "o que há por aqui?" de quem conhece achados: cada visita conta a próxima pista que o
 * besteiro ainda não ouviu (de qualquer fonte), e some quando acabaram.
 */
function hintBranch(npc: NpcId, intro: string): { option: TalkOption; nodes: Record<string, TalkNode> } {
  const ids = NPC_HINTS[npc] ?? [];
  const unheard = (s: Story): number => ids.findIndex((id) => !s.heardHints.includes(id));
  const nodes: Record<string, TalkNode> = {};
  ids.forEach((id, i) => {
    const hint = finds().find((f) => f.id === id)?.hint ?? "";
    nodes[`pista${i}`] = { say: `${intro} ${hint}`, opts: [voltar()] };
  });
  return {
    option: {
      label: "o que há por aqui?",
      show: (s) => unheard(s) >= 0,
      run: (s, ev) => {
        const i = unheard(s);
        if (i >= 0 && hearHint(s, ids[i])) ev.push({ type: "toast", text: "pista anotada: o mapa marca o rumo com um ?" });
      },
      next: (s) => `pista${Math.max(0, unheard(s))}`,
    },
    nodes,
  };
}

const H_ODILA = hintBranch("odila", "Ouça, que eu só repito uma vez.");
const ODILA: TalkTree = {
  entry: (s) => {
    const q = s.quests.linhagem;
    if (q.done) return "depois";
    switch (q.stage) {
      case 2:
        return "espera";
      case 3:
        return "pedra";
      case 4:
        return "subir";
      case 5:
        return "retorno";
      default:
        return "chegada";
    }
  },
  nodes: {
    chegada: {
      say: "Então é você, o besteiro da Estrada do Sul. Os dragões voltaram ao Pico da Cinza, e um virote comum só faz cócegas na escama deles. A sua besta precisa da Pedra de Brasa pra ferir dragão de verdade. Ela dorme no Túmulo de Ossofundo.",
      opts: [
        { label: "Eu busco a pedra.", run: (s, ev) => setStage(s, ev, "linhagem", 2), next: "caminho" },
        { label: "Por que eu?", next: "porque" },
        SAIR,
      ],
    },
    porque: {
      say: "Porque você chegou. Quem tinha juízo foi embora, e o resto tem joelho ruim. Sem a pedra, a sua besta só faz cócegas num dragão.",
      opts: [{ label: "[voltar]", next: "chegada" }],
    },
    caminho: {
      say: "O túmulo fica a oeste do Vau, pela trilha dos mortos. Eles não dormem mais. Leve virotes, e uma poção se tiver juízo. A pedra está no fundo, com o Guardião.",
      opts: [MAIS, SAIR],
    },
    espera: {
      say: "De mãos vazias ainda. A pedra está no fundo do Túmulo de Ossofundo, a oeste. O Guardião não entrega de presente, mas também não cobra muito: só a vida.",
      opts: [MAIS, SAIR],
    },
    pedra: {
      say: "É ela. Está morna, não está? Ela escolhe a mão. Me dá aqui.",
      opts: [
        {
          label: "Entregar a Pedra de Brasa",
          run: (s, ev) => {
            grantItem(s, ev, "pedraBrasa", -1);
            s.flags.pedraAcordada = true;
            setStage(s, ev, "linhagem", 4);
            gainXp(s, ev, 80);
          },
          next: "acordou",
        },
        { label: "[ainda não]" },
      ],
    },
    acordou: {
      say: "Pronto. Acordou. Agora o seu virote fere o que só ardia: dragão, oito de dano a mais. O Rubro está no cume do Pico da Cinza, a noroeste da encruzilhada. Os reforços de Bram somam por cima, e subir sem eles é pedir pra morrer. Volte inteiro.",
      opts: [SAIR],
    },
    subir: {
      say: "O Pico da Cinza fica a noroeste, depois da encruzilhada. O Dragão Rubro dorme de dia e queima de noite. A sua besta já pode feri-lo. Ele também pode feri-lo, e sem pedra nenhuma.",
      opts: [MAIS, SAIR],
    },
    retorno: {
      say: "Cheiro de fumaça nova em você. E sangue de dragão no couro. Fez, então.",
      opts: [
        {
          label: "O Dragão Rubro está morto.",
          run: (s, ev) => {
            finishQuest(s, ev, "linhagem", 5);
            grantGold(s, ev, QUEST_GOLD.linhagem);
          },
          next: "fim",
        },
        MAIS,
        SAIR,
      ],
    },
    fim: {
      say: "A linhagem segue, então. Outros virão do cume, mais cedo ou mais tarde. Tome. Pra mim moeda só serve de peso, e já tenho a idade.",
      opts: [SAIR],
    },
    depois: {
      say: "Besteiro. A cinza ainda cai lá em cima. Outros da linhagem descem, cedo ou tarde, e o cume é seu quando quiser briga. Eu fico aqui, com o frio e as minhas pedras.",
      opts: [MAIS, SAIR],
    },
    mais: {
      say: "O que mais te rói?",
      opts: [
        { label: "os dragões", next: "dragoes" },
        { label: "o Túmulo de Ossofundo", next: "tumulo" },
        { label: "o pessoal da vila", next: "vila" },
        { label: "o santuário", next: "santuario" },
        H_ODILA.option,
        voltar(ENTRY),
      ],
    },
    santuario: {
      say: "A água do santuário vem da nascente do rio. Beba nela e os seus frascos se enchem, até onde a bolsa aguenta. Tem um aqui no Vau, um na encruzilhada e outro nas Pedras de Pé.",
      opts: [voltar()],
    },
    ...H_ODILA.nodes,
    dragoes: {
      say: "Eram sete no tempo da minha avó. Voltaram dois, pelo que dizem. O Rubro desceu primeiro. Não é uma fera: é um castigo com asas e muito apetite.",
      opts: [voltar()],
    },
    tumulo: {
      say: "Ossofundo foi chefe de clã. Enterraram fundo pra ele ficar. Ficou. Os mortos de lá são lentos e duros: mire na cabeça e não deixe chegarem perto.",
      opts: [voltar()],
    },
    vila: {
      say: "Bram faz ferro, Sága faz cerveja, e os dois se acham necessários. Têm razão. Torvo caça no sul, Ilse pesca no lago e o vigia apodrece sozinho na torre. Cada um com o seu ofício e o seu azedume.",
      opts: [voltar()],
    },
  },
};

const H_BRAM = hintBranch("bram", "Cliente me contou, de passagem:");
const BRAM: TalkTree = {
  entry: () => "ola",
  nodes: {
    ola: {
      say: "Ferro, fogo e pouca conversa. Virote, doze moedas as dez. Besta, quando tiver o que eu pedir.",
      opts: [
        shop({ noun: "10 virotes", item: "virote", qty: 10, price: 12, next: "ola", full: (s) => (s.items.virote >= s.maxBolts ? "aljava cheia" : null) }),
        {
          label: "falar da besta",
          run: (s, ev) => {
            if (s.quests.besta.stage === 0) setStage(s, ev, "besta", 1);
          },
          next: "besta",
        },
        // as escamas dos dragões são a moeda do fim do jogo: só aparece pra quem já abateu um
        { label: "mostrar as escamas de dragão", show: (s) => s.scales > 0, next: "escama" },
        MAIS,
        SAIR,
      ],
    },
    escama: {
      say: (s) => {
        const price = scaleArmorPrice(s);
        if (price === null) return "Não cabe mais escama naquele couro. Daqui pra frente você só enfeita.";
        if (s.scaleArmor === 0) {
          return `Escama de dragão... Isso fura o aço que eu forjo. Faço uma couraça com ela: ${price} escamas por camada e você apanha menos. Ouro não paga isso.`;
        }
        return `Mais uma camada? São ${price} escamas. Você tem ${scalesHeld(s)}.`;
      },
      opts: [
        {
          label: (s) => {
            const price = scaleArmorPrice(s) ?? 0;
            const base = `forjar uma camada de couraça (${price} escamas)`;
            return scalesHeld(s) < price ? `${base} — falta escama` : base;
          },
          show: (s) => scaleArmorPrice(s) !== null,
          can: (s) => {
            const price = scaleArmorPrice(s);
            return price !== null && scalesHeld(s) >= price;
          },
          run: (s, ev) => {
            s.scaleArmor += 1;
            const pct = Math.round((1 - SCALE_ARMOR_MULT ** s.scaleArmor) * 100);
            ev.push({ type: "toast", text: `Couraça de escama: você apanha ${pct}% menos.` });
          },
          next: "escama",
        },
        voltar("ola"),
        SAIR,
      ],
    },
    besta: {
      say: (s) => {
        const n = bestaDone(s);
        if (n >= BESTA_MAX) return "Não tem mais o que apertar naquela besta. Se eu apertar, quebra, e aí a culpa é minha.";
        if (n === 0) {
          return `A sua besta tem corda boa e braço fraco. Reforço o arco por ${BESTA_ORE} minérios e ${bestaPrice(s)} de ouro. Dá pra repetir, mas o preço sobe. Cada reforço soma quatro de dano, e a pedra de Odila soma por cima. Quem sobe sem isso volta em saco.`;
        }
        return `Mais uma rodada? O arco já aguenta mais do que o seu braço merece. Agora são ${BESTA_ORE} minérios e ${bestaPrice(s)} de ouro.`;
      },
      opts: [
        {
          label: (s) => {
            const base = `reforçar a besta (${BESTA_ORE} minérios, ${bestaPrice(s)} ouro)`;
            const why = lacks(s, bestaPrice(s), BESTA_ORE);
            return why ? `${base} — ${why}` : base;
          },
          show: (s) => bestaDone(s) < BESTA_MAX,
          can: (s) => lacks(s, bestaPrice(s), BESTA_ORE) === null,
          run: (s, ev) => {
            const price = bestaPrice(s);
            grantItem(s, ev, "minerio", -BESTA_ORE);
            grantGold(s, ev, -price);
            s.boltBonus += BOLT_BONUS_STEP;
            ev.push({ type: "toast", text: `Besta reforçada: +${s.boltBonus} de dano.` });
            const n = bestaDone(s);
            if (n >= BESTA_MAX) finishQuest(s, ev, "besta", 1 + n);
            else setStage(s, ev, "besta", 1 + n);
          },
          next: "besta",
        },
        voltar("ola"),
        SAIR,
      ],
    },
    mais: {
      say: "Fala logo, que o ferro esfria.",
      opts: [
        { label: "o Forte Quebrado", next: "forte" },
        { label: "dragão e aço", next: "dragao" },
        { label: "o Dago", next: "dago" },
        H_BRAM.option,
        voltar("ola"),
      ],
    },
    ...H_BRAM.nodes,
    forte: {
      say: "O Forte Quebrado era de uma guarnição que ninguém lembra. Hoje é de bandidos que ninguém lembra também. Perdi um cliente lá: pagava mal, mas pagava.",
      opts: [voltar()],
    },
    dragao: {
      say: "Aço não corta escama de dragão velho. Pedem que eu forje algo que fure. Eu forjo, não faço milagre. A anciã diz que a pedra faz. Que ela faça, então.",
      opts: [voltar()],
    },
    dago: {
      say: "O Dago traz minério da Mina Velha. Chega sujo, reclama do preço e vai embora com mais ouro do que merece. Gosto dele. Não conte pra ele.",
      opts: [voltar()],
    },
  },
};

const H_SAGA = hintBranch("saga", "Cochicham aqui na taverna:");
const SAGA: TalkTree = {
  entry: () => "ola",
  nodes: {
    ola: {
      say: (s) => {
        if (s.items.selo > 0 && !s.quests.selo.done) return "Esse brilho no seu bolso. É o meu selo?";
        if (s.flags.seloVendido) return "Entra. O Dago anda pelo vale gabando um selo que não é dele, e a poção ficou mais cara pra você. Não é pessoal: é conta.";
        if (s.quests.selo.done) return "Entra, freguês de balcão. Poção pra quem me devolveu o selo sai por menos, como combinado.";
        return "Entra, fecha a porta: o frio é de graça, eu não. Tenho poção e tenho ouvido, nessa ordem de preço.";
      },
      opts: [
        shop({ noun: "uma poção", item: "pocao", qty: 1, price: potionPrice, next: "ola", full: (s) => (s.items.pocao >= s.maxFlasks ? "bolsa cheia" : null) }),
        sellCoin("ola"),
        { label: "Algo te incomoda?", show: (s) => s.quests.selo.stage === 0 && !s.quests.selo.done && s.items.selo === 0, next: "pedido" },
        { label: "sobre o selo", show: (s) => s.quests.selo.stage === 1 && !s.quests.selo.done && s.items.selo === 0, next: "espera" },
        {
          label: "Entregar o selo da guilda",
          show: (s) => s.items.selo > 0 && !s.quests.selo.done,
          run: (s, ev) => {
            grantItem(s, ev, "selo", -1);
            grantGold(s, ev, QUEST_GOLD.selo);
            grantPotions(s, ev, 2);
            finishQuest(s, ev, "selo", 2);
          },
          next: "fim",
        },
        MAIS,
        SAIR,
      ],
    },
    pedido: {
      say: "O selo da guilda sumiu junto com o carregamento que os bandidos do Forte Quebrado levaram. Está com o chefe deles. Sem selo não fecho conta, e sem conta não tem cerveja. Traz e eu pago.",
      opts: [
        { label: "Eu trago o selo.", run: (s, ev) => setStage(s, ev, "selo", 1), next: "ola" },
        { label: "[agora não]", next: "ola" },
      ],
    },
    espera: {
      say: "O chefe dos bandidos fica no Forte Quebrado, a leste da encruzilhada, na torre do meio. Não volte sem o selo. E se voltar sem ele, volte vivo.",
      opts: [voltar("ola"), SAIR],
    },
    fim: {
      say: "É esse. Ainda cheira a bandido. Tome: a taverna tem memória, e duas poções pra pagar dívida. Daqui pra frente, poção pra você sai mais barata.",
      opts: [voltar("ola"), SAIR],
    },
    mais: {
      say: "Pergunta. De graça só o que eu já ia dizer.",
      opts: [
        { label: "o Forte Quebrado", next: "forte" },
        { label: "o Túmulo", next: "tumulo" },
        { label: "o resto da vila", next: "vila" },
        // só com a cadeia da pescadora fechada (`chains.ts`)
        { label: "o anzol de osso", show: (s) => s.flags[CHAIN_FLAG.pescadora] === true, next: "anzol" },
        H_SAGA.option,
        voltar("ola"),
      ],
    },
    ...H_SAGA.nodes,
    anzol: {
      say: "Esse anzol era dela. Vinha toda sexta e pagava a cerveja em peixe, e eu fingia que não gostava. Dizia que ia escrever uma coisa pro marido, mas não tinha coragem de entregar. Pelo visto escreveu em pedra. Guarde, besteiro. Fiado eu cobro; isso eu só empresto.",
      opts: [voltar()],
    },
    forte: {
      say: "Bandidos jogando dados e brigando por causa dos dados. De longe dá pena. De perto dá flecha. Meu conselho: de longe, e com besta.",
      opts: [voltar()],
    },
    tumulo: {
      say: "Quem entra no túmulo volta quieto ou não volta. Eu não pago funeral fiado. Quem me traz o selo paga menos na poção.",
      opts: [voltar()],
    },
    vila: {
      say: "O Bram é o único que paga em dia e não agradece. A Odila só aparece pra mandar. O guarda do portão dorme em pé, e eu invejo isso.",
      opts: [voltar()],
    },
  },
};

const H_TORVO = hintBranch("torvo", "Caçador vê o que o viajante pisa:");
const TORVO: TalkTree = {
  entry: () => "ola",
  nodes: {
    ola: {
      say: (s) =>
        s.quests.peles.stage === 1 && !s.quests.peles.done
          ? `Cinco peles de lobo. Lobo morto, não vivo. Você tem ${s.items.pele}.`
          : "Fogo aceso e silêncio: é o que eu peço do mundo. O que você quer?",
      opts: [
        { label: "Precisa de alguma coisa?", show: (s) => s.quests.peles.stage === 0 && !s.quests.peles.done, next: "pedido" },
        {
          label: (s) => (s.items.pele >= PELES_NEEDED ? `Entregar ${PELES_NEEDED} peles de lobo` : `Entregar ${PELES_NEEDED} peles de lobo — faltam ${PELES_NEEDED - s.items.pele}`),
          show: (s) => s.quests.peles.stage === 1 && !s.quests.peles.done,
          can: (s) => s.items.pele >= PELES_NEEDED,
          run: (s, ev) => {
            grantItem(s, ev, "pele", -PELES_NEEDED);
            grantGold(s, ev, QUEST_GOLD.peles);
            s.maxBolts += PELES_QUIVER_BONUS;
            ev.push({ type: "toast", text: `Aljava maior: ${s.maxBolts} virotes.` });
            finishQuest(s, ev, "peles", 2);
          },
          next: "fim",
        },
        MAIS,
        SAIR,
      ],
    },
    pedido: {
      say: "O inverno vem cedo. Preciso de cinco peles de lobo, e os lobos andam mais gordos que eu. Traga as cinco, e eu pago em ouro e faço uma aljava maior pra você.",
      opts: [
        { label: "Eu trago as cinco.", run: (s, ev) => setStage(s, ev, "peles", 1), next: "ola" },
        { label: "[agora não]", next: "ola" },
      ],
    },
    fim: {
      say: "Cinco, e bem esfoladas. Toma o ouro. A aljava fica com mais vinte virotes de vão. Não agradeça: ninguém aqui agradece.",
      opts: [voltar("ola"), SAIR],
    },
    mais: {
      say: "Pergunta baixo. Assusta a caça.",
      opts: [
        { label: "os lobos", next: "lobos" },
        { label: "os bandidos da estrada", next: "bandidos" },
        { label: "o dragão", next: "dragao" },
        H_TORVO.option,
        voltar("ola"),
      ],
    },
    ...H_TORVO.nodes,
    lobos: {
      say: "Matilha nas matas, ao anoitecer. Não corra: eles gostam de quem corre. Fique parado, mire e agradeça que são só lobos.",
      opts: [voltar()],
    },
    bandidos: {
      say: "Emboscam na estrada, perto do forte. Arco e espada. Raros de ver, fáceis de ouvir: falam alto, os coitados.",
      opts: [voltar()],
    },
    dragao: {
      say: "Vi a sombra dele passar no pico. Dois dias sem caça por perto. Não é só susto: a mata inteira prende o fôlego.",
      opts: [voltar()],
    },
  },
};

const H_ILSE = hintBranch("ilse", "Pescador fala demais, então escuta:");
const ILSE: TalkTree = {
  entry: (s) => {
    const q = s.quests.carta;
    return q.done ? "ola2" : q.stage >= 1 ? "ola1" : "ola0";
  },
  nodes: {
    ola0: {
      say: "Peixe não morde com vento do norte. Você vai pros lados da torre? Tenho uma carta pro meu irmão, Hakon, o vigia. Ele não responde faz uma lua.",
      opts: [
        {
          label: "Levo a carta.",
          run: (s, ev) => {
            grantItem(s, ev, "carta", 1);
            setStage(s, ev, "carta", 1);
          },
          next: "ola1",
        },
        {
          // a escolha: abrir o lacre no caminho dá uma pista e uma nota, e custa a gorjeta e a cara de Hakon
          label: "Levo a carta (e abro o lacre no caminho, sem ela ver).",
          run: (s, ev) => {
            grantItem(s, ev, "carta", 1);
            setStage(s, ev, "carta", 1);
            s.flags.cartaLida = true;
            addNote(s, "carta.ilse");
            hearHint(s, 12);
            ev.push({ type: "toast", text: "você leu a carta. a nota entrou no diário, e uma pista no mapa." });
          },
          next: "ola1",
        },
        MAIS,
        SAIR,
      ],
    },
    ola1: {
      say: (s) =>
        s.flags.emboscada
          ? "Ouvi aço rumo à torre. Se a carta ainda está com você, o pior já passou. O Hakon é o da torre, a leste do lago."
          : "A carta ainda está com você? O Hakon é o da torre, a leste, passando o lago. Cara fechada, mas é de família.",
      opts: [MAIS, SAIR],
    },
    ola2: {
      say: (s) => {
        if (s.flags.cartaLida && s.flags.emboscada) return "O Hakon me mandou recado: o lacre veio quebrado e havia bandido no caminho. Dos dois, não sei qual me ofende mais.";
        if (s.flags.cartaLida) return "O Hakon me mandou recado: o lacre veio quebrado. Sei bem de quem foi a curiosidade. Pelo menos entregou.";
        if (s.flags.emboscada) return "O Hakon contou da emboscada. Bandido na estrada por causa de uma carta minha! Fico te devendo, e não gosto de dever.";
        return "Ele leu? Fez cara? Não responda. Faz sempre a mesma.";
      },
      opts: [MAIS, SAIR],
    },
    mais: {
      say: "Pode perguntar. Eu respondo sem tirar o olho da linha.",
      opts: [
        { label: "o lago", next: "lago" },
        { label: "o Hakon", next: "hakon" },
        { label: "o dragão", next: "dragao" },
        // só com a cadeia do irmão fechada (`chains.ts`)
        { label: "o remo de cabo com nós", show: (s) => s.flags[CHAIN_FLAG.irmao] === true, next: "remo" },
        H_ILSE.option,
        voltar(ENTRY),
      ],
    },
    ...H_ILSE.nodes,
    remo: {
      say: "Esse cabo com nós... Uma viajante passou pela minha banca perguntando se o lago devolvia. Eu disse que não. Ela riu e disse que o irmão tinha prometido contar os dias. Guarde o remo: remo que voltou pra terra não pede mais água. E obrigada por ter ido até lá.",
      opts: [voltar()],
    },
    lago: {
      say: "O Lago Espelho nunca congela inteiro. Dizem que tem algo no fundo. Eu digo que é peixe grande, e peixe grande já come bastante de mim.",
      opts: [voltar()],
    },
    hakon: {
      say: "Meu irmão vigia, eu pesco. Nossa mãe achava que um de nós ia ter mais sorte. Ela não disse qual.",
      opts: [voltar()],
    },
    dragao: {
      say: "Quando ele passa, o lago fica liso demais e os peixes somem. Dá pra sentir o calor na água. Não é bom sinal, nem de longe.",
      opts: [voltar()],
    },
  },
};

const H_HAKON = hintBranch("hakon", "Da torre eu vejo longe:");
const HAKON: TalkTree = {
  entry: (s) => (s.quests.carta.stage === 1 && !s.quests.carta.done ? "carta" : "ola"),
  nodes: {
    ola: {
      say: "Mantenho o olho na estrada. A estrada não retribui. O que quer, besteiro?",
      opts: [
        { label: "O que o senhor viu no pico?", show: (s) => s.quests.carta.done, next: "pico" },
        // antes da carta, o aviso: um dos três não estará lá quando a tocaia armar
        { label: "Alguma notícia da estrada?", show: (s) => !s.flags.emboscada && !s.quests.carta.done, run: (s) => void (s.flags.hakonAvisou = true), next: "aviso" },
        { label: "Os bandidos da estrada.", show: (s) => !!s.flags.emboscada, next: "emboscada" },
        MAIS,
        SAIR,
      ],
    },
    aviso: {
      say: "Tem tocaia armada entre o lago e aqui: dois de espada e um de arco. Acendo fumaça pro outro lado e um deles sai pra ver. Se a Ilse te der carta, vai ter um a menos esperando.",
      opts: [voltar("ola"), SAIR],
    },
    emboscada: {
      say: (s) =>
        s.flags.hakonAvisou
          ? "Vi o aço de cima da torre e a fumaça apagar. Um a menos, como eu disse. Não me agradeça: agradeça ao arco."
          : "Ouvi gritaria no caminho do lago, e eu sem ver armarem nada. Você veio inteiro, então a estrada está um pouco mais limpa.",
      opts: [voltar("ola"), SAIR],
    },
    carta: {
      say: (s) =>
        s.flags.cartaLida
          ? "Uma carta. Letra da Ilse. O lacre está quebrado e refeito com cera de vela. Alguém andou lendo o que não era dele."
          : "Uma carta. Letra da Ilse. Se é pra pedir que eu desça pro jantar, a resposta é a mesma de sempre.",
      opts: [
        {
          label: (s) => (s.items.carta >= 1 ? "Entregar a carta" : "Entregar a carta — você não está com ela"),
          can: (s) => s.items.carta >= 1,
          run: (s, ev) => {
            grantItem(s, ev, "carta", -1);
            grantGold(s, ev, s.flags.cartaLida ? QUEST_GOLD.cartalida : QUEST_GOLD.carta);
            finishQuest(s, ev, "carta", 2);
          },
          next: "lida",
        },
        { label: "[depois]", next: "ola" },
      ],
    },
    lida: {
      say: (s) =>
        s.flags.cartaLida
          ? "Três linhas de recomendação e uma de saudade, e você sabe todas. Leva isso pela viagem, não pela curiosidade. Diga a ela que eu como. Ou não diga."
          : "Três linhas de recomendação e uma de saudade. É a Ilse. Leva isso por ter vindo, e diga a ela que eu como. Ou não diga: ela não acredita.",
      opts: [{ label: "[voltar]", next: "ola" }, SAIR],
    },
    pico: {
      say: "Do alto da torre vejo o cume. O Dragão Rubro voa em círculos sobre os pilares e mergulha antes de cuspir. É nessa hora que você rola pro lado, no tempo certo. Se errar, não precisa me contar.",
      opts: [voltar("ola")],
    },
    mais: {
      say: "Fala. Eu escuto com um olho só.",
      opts: [
        { label: "o Forte Quebrado", next: "forte" },
        { label: "a Ilse", next: "ilse" },
        { label: "a estrada", next: "estrada" },
        // só com a cadeia do guarda fechada (`chains.ts`)
        { label: "a carta do soldado", show: (s) => s.flags[CHAIN_FLAG.guarda] === true, next: "cartaSoldado" },
        H_HAKON.option,
        voltar(ENTRY),
      ],
    },
    ...H_HAKON.nodes,
    cartaSoldado: {
      say: "Letra de capitão: reconheço o traço. Mandou um soldado ver a fumaça e escondeu a ordem no muro da sentinela. Eu achava que a guarnição tinha sumido. Foi trocada. Guarde a carta, mas não a leia alto perto do forte.",
      opts: [voltar()],
    },
    forte: {
      say: "Fumaça no Forte Quebrado toda noite. Bandido jogando dados e brigando. O chefe fica na torre do meio. É fácil de ver. Difícil é ficar vivo perto.",
      opts: [voltar()],
    },
    ilse: {
      say: "Minha irmã pesca. Eu vigio. Os dois esperam que algo apareça. Ela, peixe. Eu, qualquer coisa que valha o aviso.",
      opts: [voltar()],
    },
    estrada: {
      say: "Passa viajante, passa mercador, passa bandido. O jeito de andar muda. O de roubar também. Aprende-se a ler de longe.",
      opts: [voltar()],
    },
  },
};

const H_DAGO = hintBranch("dago", "Mineiro escuta a serra e os viajantes:");
const DAGO: TalkTree = {
  entry: () => "ola",
  nodes: {
    ola: {
      say: `Mina Velha: sem teto firme e sem patrão. Tenho minério, ${ORE_PRICE} de ouro o pedaço, e uma tosse que ninguém quer ouvir.`,
      opts: [
        shop({ noun: "um minério", item: "minerio", qty: 1, price: ORE_PRICE, next: "ola" }),
        sellCoin("ola"),
        { label: "o selo da guilda", show: (s) => s.items.selo > 0 && !s.quests.selo.done, next: "selo" },
        MAIS,
        SAIR,
      ],
    },
    selo: {
      say: `Selo de guilda? Pra quem não faz pergunta isso vale mais que pra taverna. Dou ${QUEST_GOLD.selovendido} de ouro e nunca vi você. Mas a Sága vai saber, e vai cobrar caro da sua poção.`,
      opts: [
        {
          label: `vender o selo (${QUEST_GOLD.selovendido} ouro; Sága passa a cobrar ${POTION_PRICE_ANGRY} pela poção)`,
          show: (s) => s.items.selo > 0 && !s.quests.selo.done,
          run: (s, ev) => {
            grantItem(s, ev, "selo", -1);
            grantGold(s, ev, QUEST_GOLD.selovendido);
            s.flags.seloVendido = true;
            finishQuest(s, ev, "selo", 3);
          },
          next: "ola",
        },
        { label: "[ficar com ele]", next: "ola" },
      ],
    },
    mais: {
      say: "Fala depressa. A galeria não espera.",
      opts: [
        { label: "a mina", next: "mina" },
        { label: "o Bram", next: "bram" },
        { label: "o dragão", next: "dragao" },
        H_DAGO.option,
        voltar("ola"),
      ],
    },
    ...H_DAGO.nodes,
    mina: {
      say: "A galeria do fundo cedeu faz anos. O que ficou lá, ficou bem lá. Eu pego da boca da mina e saio. Ouro demais, só quem não tem juízo.",
      opts: [voltar()],
    },
    bram: {
      say: "O Bram paga mal e pede mais. Mas é quem transforma o meu minério em coisa de matar. Se quer reforçar a besta, leve três pedaços pra ele.",
      opts: [voltar()],
    },
    dragao: {
      say: "A gente sente o chão tremer toda manhã. Pode ser o dragão. Pode ser a mina. Pra quem está dentro, dá no mesmo.",
      opts: [voltar()],
    },
  },
};

/** O ermitão mudo: só gesto. O mapa dele, na primeira vez, marca as duas pistas mais perto de quem ainda não foi lá. */
const ERMITAO_HUT = 5;
const ERMITAO: TalkTree = {
  entry: (s) => (s.flags.ermitaoMapa ? "ola" : "mapa"),
  nodes: {
    mapa: {
      say: "O ermitão não diz nada. Olha você de cima a baixo, aponta a mata, aponta o próprio peito duas vezes. Do casaco tira um couro riscado e o estende, sem pressa.",
      opts: [
        {
          label: "[pegar o couro riscado]",
          run: (s, ev, ctx) => {
            s.flags.ermitaoMapa = true;
            const hut = finds().find((f) => f.id === ERMITAO_HUT);
            const got = hut ? revealNearest(s, ctx.found, hut, 2, ERMITAO_HUT) : [];
            ev.push({
              type: "toast",
              text: got.length > 0 ? `o couro marca ${got.length === 1 ? "um lugar" : "dois lugares"} no vale: pistas novas no mapa.` : "o couro só mostra lugares que você já conhece.",
            });
          },
          next: "ola",
        },
        { label: "[recusar com um aceno]", next: "ola" },
      ],
    },
    ola: {
      say: "O ermitão balança a cabeça e volta a mexer o fogo. Não é descortesia: é só quem ele é. Se você ficar, ele não se importa.",
      opts: [
        { label: "[olhar o couro que ele guarda]", show: (s) => !s.flags.ermitaoMapa, next: "mapa" },
        { label: "[apontar o pico]", next: "pico" },
        { label: "[apontar a estrada]", next: "estrada" },
        SAIR,
      ],
    },
    pico: {
      say: "Ele olha pro noroeste, abre os braços como asas, depois fecha a mão num punho e a joga no chão. Duas vezes. Depois bate no peito e faz que não.",
      opts: [voltar("ola")],
    },
    estrada: {
      say: "Ele ergue três dedos, passa o polegar no pescoço e aponta pra longe da cabana. Depois junta as mãos como quem reza, e lhe oferece um graveto de fogueira.",
      opts: [voltar("ola")],
    },
  },
};

/** Gente de passagem: uma fala, e a próxima da vez. */
function villager(npc: NpcId, lines: { text: string; when?: Cond }[]): TalkTree {
  const heard = (i: number): string => `ouviu.${npc}.${i}`;
  const eligible = (s: Story): number[] => lines.flatMap((l, i) => (!l.when || l.when(s) ? [i] : []));
  const nodes: Record<string, TalkNode> = {};
  lines.forEach((l, i) => {
    nodes[`l${i}`] = {
      say: l.text,
      opts: [
        {
          label: "[sair]",
          run: (s) => {
            s.flags[heard(i)] = true;
            const list = eligible(s);
            // ouviu todas: recomeça o revezamento
            if (list.every((k) => s.flags[heard(k)])) for (const k of list) delete s.flags[heard(k)];
          },
        },
      ],
    };
  });
  return {
    entry: (s) => {
      const list = eligible(s);
      const pick = list.find((i) => !s.flags[heard(i)]) ?? list[0] ?? 0;
      return `l${pick}`;
    },
    nodes,
  };
}

export const TREES: Record<NpcId, TalkTree> = {
  odila: ODILA,
  bram: BRAM,
  saga: SAGA,
  torvo: TORVO,
  ilse: ILSE,
  hakon: HAKON,
  dago: DAGO,
  ermitao: ERMITAO,
  aldea: villager("aldea", [
    { text: "Vim buscar água. O poço dá mais água do que notícia." },
    { text: "Se vai pro túmulo, leve algo que queime. O que já está queimado não conta." },
    { text: "Dizem que o dragão caiu. Mesmo assim fecho a janela de noite. Hábito.", when: (s) => s.quests.linhagem.done },
  ]),
  aldeao: villager("aldeao", [
    { text: "Carroça quebrada, tábua podre, vizinho preguiçoso. Mas é a minha vila." },
    { text: "O Forte Quebrado era de soldados. Agora é de homens que se dizem soldados." },
    { text: "Subiu pro pico? Boa sorte. A gente reza, mas só pra dar o que fazer às mãos.", when: (s) => s.quests.linhagem.stage >= 4 },
  ]),
  guarda: villager("guarda", [
    { text: "O portão fecha ao anoitecer. Abre ao amanhecer. É tudo que me pagam pra saber." },
    { text: "Lobo na estrada, morto no túmulo, dragão no pico. E é o meu turno que cansa." },
    { text: "Ouvi que o Rubro caiu. Ótimo. Ainda tenho que ficar aqui.", when: (s) => s.quests.linhagem.stage >= 5 || s.quests.linhagem.done },
  ]),
};

export type Talk = { npc: NpcId; node: string };
export type TalkView = { speaker: string; text: string; options: { label: string; enabled: boolean }[] };

const speakerOf = (npc: NpcId): string => {
  const i = NPC_INFO[npc];
  return npc === "aldea" || npc === "aldeao" || npc === "guarda" ? i.name : `${i.name}, ${i.title}`;
};

/** Opções que aparecem agora; nunca vazio. */
function visibleOptions(story: Story, node: TalkNode): TalkOption[] {
  const list = node.opts.filter((o) => !o.show || o.show(story));
  return list.length > 0 ? list : [SAIR];
}

export function startTalk(story: Story, npc: NpcId): Talk {
  return { npc, node: TREES[npc].entry(story) };
}

export function viewTalk(story: Story, talk: Talk): TalkView {
  const node = TREES[talk.npc].nodes[talk.node];
  if (!node) return { speaker: speakerOf(talk.npc), text: "...", options: [{ label: "[sair]", enabled: true }] };
  return {
    speaker: speakerOf(talk.npc),
    text: typeof node.say === "function" ? node.say(story) : node.say,
    options: visibleOptions(story, node).map((o) => ({
      label: typeof o.label === "function" ? o.label(story) : o.label,
      enabled: !o.can || o.can(story),
    })),
  };
}

/**
 * Escolhe uma opção. `talk: null` = acabou a conversa. Opção apagada ou fora da lista não faz nada.
 * `ctx` traz o que só o mundo sabe (achados já revirados); sem ele, nada foi revirado.
 */
export function chooseTalk(story: Story, talk: Talk, option: number, ctx: TalkCtx = NO_CTX): { talk: Talk | null; events: StoryEvent[] } {
  const tree = TREES[talk.npc];
  const node = tree.nodes[talk.node];
  if (!node) return { talk: null, events: [] };
  const opt = visibleOptions(story, node)[option];
  if (!opt || (opt.can && !opt.can(story))) return { talk, events: [] };
  const events: StoryEvent[] = [];
  // o destino em função enxerga o estado de antes do efeito (a pista ainda "não ouvida")
  const dest = typeof opt.next === "function" ? opt.next(story) : opt.next;
  opt.run?.(story, events, ctx);
  if (!dest) return { talk: null, events };
  return { talk: { npc: talk.npc, node: dest === ENTRY ? tree.entry(story) : dest }, events };
}

// ---------------------------------------------------------------------------------------------
// salvar e carregar

const count = z.number().int().min(0);
const storySchema = z
  .object({
    gold: count,
    items: z.object({ virote: count, pocao: count, pele: count, minerio: count, selo: count, carta: count, pedraBrasa: count, moeda: count.default(0), remo: count.default(0), anzol: count.default(0), cartaSoldado: count.default(0) }),
    maxBolts: z.number().int().min(1),
    boltBonus: count,
    quests: z.object({
      linhagem: z.object({ stage: count.max(10), done: z.boolean() }),
      peles: z.object({ stage: count.max(10), done: z.boolean() }),
      selo: z.object({ stage: count.max(10), done: z.boolean() }),
      besta: z.object({ stage: count.max(10), done: z.boolean() }),
      carta: z.object({ stage: count.max(10), done: z.boolean() }),
    }),
    flags: z.record(z.string(), z.boolean()),
    xp: count,
    level: z.number().int().min(1).max(MAX_LEVEL),
    pendingPerks: count,
    // campos novos: os saves antigos não os têm
    maxFlasks: z.number().int().min(1).default(T.flasks),
    heardHints: z.array(z.number().int()).default([]),
    heardMarks: z.array(z.number().int().min(0)).default([]),
    heardMinors: z.array(z.number().int().min(0)).default([]),
    // rodada 13: o que marcas e laços revelaram (save antigo: tudo vazio)
    scoutPlaces: z.array(z.string()).default([]),
    scoutFinds: z.array(z.number().int().min(0)).default([]),
    scoutMarks: z.array(z.number().int().min(0)).default([]),
    dangers: z.array(z.object({ x: z.number().finite(), z: z.number().finite() })).default([]),
    scoutLog: z.array(z.object({ kind: z.enum(SCOUT_KINDS), text: z.string() })).default([]),
    herbs: count.default(0),
    notes: z.array(z.string()).default([]),
    scales: count.default(0),
    scaleArmor: count.max(SCALE_ARMOR_TIERS).default(0),
    scalesLost: count.default(0),
  })
  .refine((s) => s.items.virote <= s.maxBolts, { message: "mais virotes que a aljava" });

export function saveStory(story: Story): string {
  return JSON.stringify(story);
}

/** Lê um salvamento; qualquer coisa fora do formato vira `null`. */
export function loadStory(json: string): Story | null {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  const r = storySchema.safeParse(raw);
  if (!r.success) return null;
  const items = { ...createStory().items };
  for (const id of ITEM_IDS) items[id] = r.data.items[id];
  // save antigo pode ter mais poções do que a bolsa nova leva
  items.pocao = Math.min(items.pocao, r.data.maxFlasks);
  return { ...r.data, items };
}
