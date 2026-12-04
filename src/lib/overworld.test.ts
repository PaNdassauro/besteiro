import { describe, expect, it } from "vitest";
import { DAY_SECONDS } from "./daylight";
import { hurtDragon, hurtPlayer, PERFECT_WINDOW } from "./game";
import { yawTo } from "./hud";
import {
  chooseDialogue,
  choosePerk,
  createOverworld,
  DUEL_TRIGGER,
  hurtWorld,
  interact,
  loadGame,
  RESPAWN_DAYS,
  respawn,
  saveGame,
  stepOverworld,
  summit,
  SWIM_DEPTH,
  type Overworld,
  type WorldEvent,
} from "./overworld";
import { NO_INPUT, type Input } from "./player";
import { startTalk, npcs } from "./rpg/story";
import { T } from "./tuning";
import { barrowDoor, crypt, CRYPT_Y } from "./world/crypt";
import { groundAt, waterLevel } from "./world/field";
import { finds } from "./world/finds";
import { LAKE, place } from "./world/layout";

const DT = 1 / 120;

/** Anda o mundo `n` passos e devolve todos os eventos. */
function run(s: Overworld, n: number, input: Partial<Input> = {}): WorldEvent[] {
  const inp: Input = { ...NO_INPUT, yaw: s.player.yaw, pitch: s.player.pitch, ...input };
  const out: WorldEvent[] = [];
  for (let i = 0; i < n; i++) {
    stepOverworld(s, inp, DT);
    out.push(...s.events);
  }
  return out;
}

/** Leva o besteiro ao centro do cume e acorda o dragão pela tecla. */
function startFirstDuel(s: Overworld): void {
  const c = summit();
  put(s, c.x + 1, c.z + 1);
  run(s, 2);
  if (s.prompt?.kind !== "brazier") throw new Error("sem prompt do cume");
  interact(s);
  run(s, 2);
}

function put(s: Overworld, x: number, z: number): void {
  s.player.pos = { x, y: groundAt(x, z), z };
  s.player.vel = { x: 0, y: 0, z: 0 };
}

/** Ninguém por perto atrapalha o teste: afasta os bichos do mundo. */
function calm(s: Overworld): void {
  s.combat.actors = s.combat.actors.filter((a) => a.zone !== "mundo");
}

describe("mundo aberto: andar", () => {
  it("começa na Estrada do Sul, de pé, com a aljava do começo", () => {
    const s = createOverworld();
    const start = place("estrada");
    expect(Math.hypot(s.player.pos.x - start.x, s.player.pos.z - start.z)).toBeLessThan(1);
    expect(s.story.items.virote).toBe(30);
    expect(s.zone).toBe("mundo");
    expect(s.combat.actors.length).toBeGreaterThan(40);
  });

  it("anda pra frente sem número quebrado e o relógio corre", () => {
    const s = createOverworld();
    const z0 = s.player.pos.z;
    const h0 = s.hours;
    run(s, 600, { moveZ: 1 });
    expect(s.player.pos.z).toBeLessThan(z0 - 5);
    expect(Number.isFinite(s.player.pos.y)).toBe(true);
    expect(s.hours).toBeGreaterThan(h0);
  });

  it("na água funda boia: o olho nunca passa pra baixo da superfície", () => {
    const s = createOverworld();
    calm(s);
    put(s, LAKE.x, LAKE.z);
    run(s, 240);
    const wl = waterLevel(LAKE.x, LAKE.z);
    expect(wl).not.toBeNull();
    expect(s.player.pos.y).toBeGreaterThanOrEqual((wl ?? 0) - SWIM_DEPTH - 1e-6);
    expect(s.player.pos.y + T.eyeH).toBeGreaterThan(wl ?? 0);
  });

  it("chegar à vila descobre o lugar e começa a missão principal", () => {
    const s = createOverworld();
    calm(s);
    const v = place("vau");
    put(s, v.x, v.z + 30);
    const ev = run(s, 2);
    expect(ev.some((e) => e.type === "discover" && e.place === "vau")).toBe(true);
    expect(s.story.quests.linhagem.stage).toBe(1);
  });
});

describe("mundo aberto: apanhar e morrer", () => {
  it("esquiva perfeita só no comecinho da esquiva; no resto só não fere", () => {
    const s = createOverworld();
    s.player.dodging = T.dashIframes; // acabou de esquivar
    expect(hurtWorld(s, 10)).toBe(false);
    expect(s.player.focus).toBeGreaterThan(0);

    const late = createOverworld();
    late.player.dodging = T.dashIframes - PERFECT_WINDOW - 0.02;
    expect(hurtWorld(late, 10)).toBe(false);
    expect(late.player.focus).toBe(0);
    expect(late.player.hp).toBe(late.player.maxHp);
  });

  it("depois de apanhar há um instante invulnerável", () => {
    const s = createOverworld();
    expect(hurtWorld(s, 10)).toBe(true);
    expect(hurtWorld(s, 10)).toBe(false);
    expect(s.player.hp).toBe(s.player.maxHp - 10);
  });

  it("morrer deixa um quarto do ouro num saco, cura quem ficou de pé, e o saco volta pra bolsa", () => {
    const s = createOverworld();
    s.story.gold = 100;
    put(s, 30, 250);
    const where = { x: s.player.pos.x, z: s.player.pos.z };
    const wolf = s.combat.actors.find((a) => a.kind === "lobo");
    if (!wolf) throw new Error("sem lobo");
    wolf.hp = 1;
    wolf.alerted = true;
    hurtWorld(s, 9999);
    expect(s.dead).toBe(true);
    respawn(s);
    expect(s.dead).toBe(false);
    expect(s.story.gold).toBe(75);
    expect(s.sack?.gold).toBe(25);
    expect(Math.hypot((s.sack?.x ?? 0) - where.x, (s.sack?.z ?? 0) - where.z)).toBeLessThan(20);
    expect(s.player.hp).toBe(s.player.maxHp);
    expect(wolf.hp).toBe(wolf.maxHp);
    expect(wolf.alerted).toBe(false);

    calm(s);
    put(s, s.sack?.x ?? 0, s.sack?.z ?? 0);
    run(s, 1);
    expect(s.prompt?.kind).toBe("sack");
    interact(s);
    expect(s.story.gold).toBe(100);
    expect(s.sack).toBeNull();
  });
});

describe("mundo aberto: caçar", () => {
  /** Põe um lobo fraco na frente do besteiro e atira até ele cair. */
  function huntOne(s: Overworld): WorldEvent[] {
    const wolf = s.combat.actors.find((a) => a.kind === "lobo");
    if (!wolf) throw new Error("sem lobo");
    s.combat.actors = s.combat.actors.filter((a) => a === wolf || a.zone !== "mundo");
    const x = wolf.home.x;
    const z = wolf.home.z;
    wolf.pos = { x, y: groundAt(x, z), z };
    wolf.hp = 1;
    // de longe o bastante pra não levar bote antes do tiro
    let px = x;
    let pz = z + 9;
    for (let a = 0; a < 6.3; a += 0.4) {
      px = x + Math.sin(a) * 9;
      pz = z + Math.cos(a) * 9;
      if (waterLevel(px, pz) === null && Math.abs(groundAt(px, pz) - groundAt(x, z)) < 1.5) break;
    }
    put(s, px, pz);
    const out: WorldEvent[] = [];
    for (let i = 0; i < 1200; i++) {
      const p = s.player.pos;
      const dy = wolf.pos.y + 0.45 - (p.y + T.eyeH);
      const d = Math.hypot(wolf.pos.x - p.x, wolf.pos.z - p.z);
      const inp: Input = { ...NO_INPUT, fire: true, yaw: yawTo(p.x, p.z, wolf.pos.x, wolf.pos.z), pitch: Math.atan2(dy, d) };
      stepOverworld(s, inp, DT);
      out.push(...s.events);
      if (out.some((e) => e.type === "combat" && e.e.type === "kill")) break;
    }
    return out;
  }

  it("abater rende experiência, devolve o virote cravado e anota quem caiu", () => {
    const s = createOverworld();
    const ev = huntOne(s);
    expect(ev.some((e) => e.type === "combat" && e.e.type === "kill")).toBe(true);
    expect(s.story.xp).toBeGreaterThan(0);
    expect(s.fallen).toHaveLength(1);
    // o que acertou voltou; no máximo um ou outro tiro errado ficou pelo chão
    const shots = ev.filter((e) => e.type === "combat" && e.e.type === "shot").length;
    expect(s.story.items.virote).toBeGreaterThanOrEqual(30 - shots + 1);
  });

  it("salvar e carregar não ressuscita quem caiu; dias depois, longe dali, o lobo volta", () => {
    const s = createOverworld();
    const total = s.combat.actors.length;
    huntOne(s);
    const text = saveGame(s);
    const back = loadGame(text);
    if (!back) throw new Error("o save não carregou");
    expect(back.combat.actors.length).toBe(total - 1);
    expect(back.fallen).toHaveLength(1);
    expect(back.story.xp).toBe(s.story.xp);

    const f = back.fallen[0];
    put(back, f.x > 0 ? f.x - 200 : f.x + 200, f.z);
    back.time += RESPAWN_DAYS * DAY_SECONDS + 5;
    back.combat.actors = back.combat.actors.filter((a) => a.zone !== "mundo");
    run(back, 2);
    expect(back.fallen).toHaveLength(0);
    expect(back.combat.actors.filter((a) => a.zone === "mundo")).toHaveLength(1);
  });

  it("save quebrado ou de outra versão não carrega", () => {
    expect(loadGame("isto não é json")).toBeNull();
    expect(loadGame("{}")).toBeNull();
    const s = createOverworld();
    const bad = JSON.parse(saveGame(s)) as Record<string, unknown>;
    bad.hp = "muito";
    expect(loadGame(JSON.stringify(bad))).toBeNull();
    bad.hp = 50;
    bad.v = 1;
    expect(loadGame(JSON.stringify(bad))).toBeNull();
  });
});

describe("mundo aberto: gente e segredos", () => {
  it("o ferreiro não deixa o besteiro sem virote e sem ouro", () => {
    const s = createOverworld();
    calm(s);
    const bram = npcs().find((n) => n.id === "bram");
    if (!bram) throw new Error("sem Bram");
    s.story.items.virote = 0;
    s.story.gold = 3;
    put(s, bram.x + 1.2, bram.z + 1.2);
    run(s, 1);
    expect(s.prompt?.kind).toBe("npc");
    interact(s);
    expect(s.story.items.virote).toBe(10);
    expect(s.talk?.npc).toBe("bram");
  });

  it("levar a carta de Ilse arma uma emboscada no caminho da torre, uma vez só", () => {
    const s = createOverworld();
    const before = s.combat.actors.length;
    s.talk = startTalk(s.story, "ilse");
    for (let i = 0; i < 8 && s.talk && s.story.items.carta === 0; i++) chooseDialogue(s, 0);
    expect(s.story.items.carta).toBe(1);
    expect(s.story.flags.emboscada).toBe(true);
    expect(s.combat.actors.length).toBe(before + 3);
    s.talk = startTalk(s.story, "ilse");
    chooseDialogue(s, 0);
    expect(s.combat.actors.length).toBe(before + 3);
  });

  it("a pedra rúnica só acorda de noite e rende uma vantagem", () => {
    const s = createOverworld();
    calm(s);
    const st = place("pedras");
    put(s, st.x + 1.5, st.z);
    s.hours = 12;
    run(s, 1);
    expect(s.prompt?.kind).toBe("rune");
    interact(s);
    expect(s.story.pendingPerks).toBe(0);
    s.hours = 23;
    run(s, 1);
    interact(s);
    expect(s.story.pendingPerks).toBe(1);
    run(s, 1);
    expect(s.perkOffers).toHaveLength(3);
    expect(choosePerk(s, 0)).toBe(true);
    expect(s.story.pendingPerks).toBe(0);
    run(s, 1);
    expect(s.prompt).toBeNull(); // a pedra já deu o que tinha
  });

  it("cada achado fora da estrada pode ser revirado uma vez", () => {
    const s = createOverworld();
    calm(s);
    const f = finds()[0];
    put(s, f.loot.x + 0.8, f.loot.z + 0.8);
    const gold = s.story.gold;
    run(s, 1);
    expect(s.prompt?.kind).toBe("find");
    interact(s);
    expect(s.found).toEqual([f.id]);
    expect(s.story.gold).toBeGreaterThan(gold);
    run(s, 1);
    expect(s.prompt?.kind).not.toBe("find");
  });
});

describe("mundo aberto: a cripta e o dragão", () => {
  it("desce ao túmulo, só leva a pedra com o Guardião caído, e sobe de volta", () => {
    const s = createOverworld();
    calm(s);
    const door = barrowDoor();
    put(s, door.x, door.z);
    run(s, 1);
    expect(s.prompt?.kind).toBe("door");
    expect(interact(s)).toBe(crypt().entry.yaw);
    expect(s.zone).toBe("cripta");
    expect(s.player.pos.y).toBe(CRYPT_Y);

    // os mortos da cripta não entram neste teste
    const c = crypt();
    for (const a of s.combat.actors) if (a.zone === "cripta" && a.kind !== "guardiao") a.state = "dead";
    s.player.pos = { x: c.altar.x, y: CRYPT_Y, z: c.altar.z + c.altar.r - 0.5 };
    const g = s.combat.actors.find((a) => a.kind === "guardiao");
    if (!g) throw new Error("sem Guardião");
    g.pos = { x: c.entry.x, y: CRYPT_Y, z: c.entry.z }; // longe do altar
    run(s, 1);
    expect(s.prompt?.kind).toBe("altar");
    interact(s);
    expect(s.story.items.pedraBrasa).toBe(0);
    g.state = "dead";
    run(s, 1);
    interact(s);
    expect(s.story.items.pedraBrasa).toBe(1);
    expect(s.story.quests.linhagem.stage).toBe(3);

    s.player.pos = { x: c.exit.x, y: CRYPT_Y, z: c.exit.z };
    run(s, 1);
    expect(s.prompt?.kind).toBe("exit");
    interact(s);
    expect(s.zone).toBe("mundo");
  });

  it("com a pedra acordada o Dragão Rubro só desce quando o besteiro o acorda no cume (E); vencê-lo fecha a etapa e abre o próximo", () => {
    const s = createOverworld();
    calm(s);
    const c = summit();
    put(s, c.x + 1, c.z + 1);
    run(s, 2);
    expect(s.zone).toBe("mundo");
    expect(s.prompt).toBeNull(); // sem a pedra acordada, nem prompt
    s.story.quests.linhagem.stage = 4;
    // a 4 m da borda do raio antigo (30 m do centro) o dragão não vem sozinho
    put(s, c.x + DUEL_TRIGGER - 4, c.z);
    run(s, 240);
    expect(s.zone).toBe("mundo");
    expect(s.duel).toBeNull();
    // no centro, o prompt chama o Rubro; só com a tecla ele desce
    put(s, c.x + 1, c.z + 1);
    run(s, 2);
    expect(s.prompt?.kind).toBe("brazier");
    expect(s.prompt?.label).toContain("Dragão Rubro");
    expect(s.zone).toBe("mundo");
    interact(s);
    expect(s.zone).toBe("duelo");
    if (!s.duel) throw new Error("sem duelo");
    expect(s.duel.round).toBe(1);

    hurtDragon(s.duel, 1e9);
    run(s, 2);
    expect(s.dragons).toBe(1);
    expect(s.story.flags.dragaoMorto).toBe(true);
    expect(s.story.quests.linhagem.stage).toBe(5);
    run(s, Math.ceil(6.2 / DT));
    expect(s.zone).toBe("mundo");
    expect(s.duel).toBeNull();

    // o próximo vem chamado do mesmo jeito, com outro rótulo
    put(s, c.x + 1, c.z + 1);
    run(s, 2);
    expect(s.zone).toBe("mundo");
    expect(s.prompt?.kind).toBe("brazier");
    expect(s.prompt?.label).toContain("próximo");
    interact(s);
    expect(s.duel?.round).toBe(2);
  });

  it("perder o duelo é morrer: acorda fora da arena e o saco fica na beira do cume", () => {
    const s = createOverworld();
    calm(s);
    s.story.gold = 40;
    s.story.quests.linhagem.stage = 4;
    const c = summit();
    startFirstDuel(s);
    if (!s.duel) throw new Error("sem duelo");
    hurtPlayer(s.duel, 1e9);
    run(s, 2);
    expect(s.dead).toBe(true);
    respawn(s);
    expect(s.zone).toBe("mundo");
    expect(s.duel).toBeNull();
    expect(s.story.gold).toBe(30);
    expect(Math.hypot((s.sack?.x ?? 0) - c.x, (s.sack?.z ?? 0) - c.z)).toBeGreaterThan(DUEL_TRIGGER);
    expect(s.dragons).toBe(0);
  });

  it("salvar dentro da cripta guarda a porta, não o meio da briga", () => {
    const s = createOverworld();
    const door = barrowDoor();
    put(s, door.x, door.z);
    run(s, 1);
    interact(s);
    const back = loadGame(saveGame(s));
    if (!back) throw new Error("o save não carregou");
    expect(back.zone).toBe("mundo");
    expect(Math.hypot(back.player.pos.x - door.x, back.player.pos.z - door.z)).toBeLessThan(12);
  });
});
