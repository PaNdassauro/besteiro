import { describe, expect, it } from "vitest";
import { botInput, makeBot, PERFECT_BOT } from "./bot";
import { createDragon, damageMult, haste, holdMaxFor, isHolding, SPACING, SPECIES, speciesOf, SPINE_N, spineRadius, swoopTellSeconds, breathTellSeconds, SWOOP_TRACK_FRAC, SWOOP_TURN, type DragonMode, type Species } from "./dragon";
import { chooseUpgrade, createGame, hurtDragon, hurtPlayer, step, type GameEvent, type State } from "./game";
import { bodyCenter, lookDir, NO_INPUT, type Input } from "./player";
import { T } from "./tuning";
import { baseStats, offerUpgrades, PERK, upgradeById, UPGRADES } from "./upgrades";
import { dist, rand, segSphere, v3 } from "./vec";

const DT = 1 / 120;

function run(s: State, seconds: number, input: (s: State) => Input): GameEvent[] {
  const events: GameEvent[] = [];
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    step(s, input(s), DT);
    events.push(...s.events);
  }
  return events;
}

const idle = (): Input => NO_INPUT;

describe("vec", () => {
  it("segSphere acha o primeiro toque", () => {
    expect(segSphere(v3(0, 0, -5), v3(0, 0, 5), v3(), 1)).toBeCloseTo(0.4);
    expect(segSphere(v3(0, 2, -5), v3(0, 2, 5), v3(), 1)).toBeNull();
    expect(segSphere(v3(0, 0, 2), v3(0, 0, 5), v3(), 1)).toBeNull(); // afastando
    expect(segSphere(v3(0, 0, 0.5), v3(0, 0, 5), v3(), 1)).toBe(0); // começou dentro
    expect(segSphere(v3(0, 0, -5), v3(0, 0, -3), v3(), 1)).toBeNull(); // curto demais
  });

  it("rand é determinístico e fica em [0,1)", () => {
    let seed = 42;
    const xs: number[] = [];
    for (let i = 0; i < 1000; i++) {
      const [x, next] = rand(seed);
      seed = next;
      xs.push(x);
    }
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThan(1);
    expect(rand(42)).toEqual(rand(42));
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(mean).toBeGreaterThan(0.45);
    expect(mean).toBeLessThan(0.55);
  });
});

describe("besteiro", () => {
  it("anda pra onde olha: W com yaw 0 vai pra -Z, D vai pra +X", () => {
    const s = createGame();
    run(s, 1, () => ({ ...NO_INPUT, moveZ: 1 }));
    expect(s.player.pos.z).toBeLessThan(-5);
    expect(Math.abs(s.player.pos.x)).toBeLessThan(1e-6);

    const s2 = createGame();
    run(s2, 1, () => ({ ...NO_INPUT, moveX: 1 }));
    expect(s2.player.pos.x).toBeGreaterThan(5);
  });

  it("diagonal não é mais rápida que reto", () => {
    const s = createGame();
    run(s, 0.5, () => ({ ...NO_INPUT, moveX: 1, moveZ: 1 }));
    expect(Math.hypot(s.player.vel.x, s.player.vel.z)).toBeCloseTo(T.runSpeed, 3);
  });

  it("mirando anda mais devagar", () => {
    const s = createGame();
    run(s, 0.5, () => ({ ...NO_INPUT, moveZ: 1, aim: true }));
    expect(Math.hypot(s.player.vel.x, s.player.vel.z)).toBeCloseTo(T.aimSpeed, 3);
  });

  it("nunca sai da arena", () => {
    const s = createGame();
    s.dragon.hp = Infinity;
    s.player.hp = Infinity;
    run(s, 12, () => ({ ...NO_INPUT, moveZ: 1 }));
    expect(Math.hypot(s.player.pos.x, s.player.pos.z)).toBeLessThanOrEqual(T.arenaR + 1e-9);
  });

  it("pula mais alto que a onda de choque e volta pro chão", () => {
    const s = createGame();
    let top = 0;
    let first = true;
    const ev = run(s, 1.5, (st) => {
      top = Math.max(top, st.player.pos.y);
      const jump = first;
      first = false;
      return { ...NO_INPUT, jump };
    });
    expect(ev.filter((e) => e.type === "jump")).toHaveLength(1);
    expect(top).toBeGreaterThan(T.waveHeight + 0.3);
    expect(s.player.pos.y).toBe(0);
    expect(s.player.grounded).toBe(true);
  });

  it("esquiva: desloca, gasta fôlego, dá invulnerabilidade e tem recarga", () => {
    const s = createGame();
    step(s, { ...NO_INPUT, moveX: 1, dash: true }, DT);
    expect(s.events).toContainEqual({ type: "dash" });
    expect(s.player.stamina).toBe(T.stamina - T.dashCost);
    expect(hurtPlayer(s, 50)).toBe(false);
    expect(s.player.hp).toBe(T.playerHp);

    // segurar o botão não encadeia esquivas
    step(s, { ...NO_INPUT, moveX: 1, dash: true }, DT);
    expect(s.events).not.toContainEqual({ type: "dash" });

    run(s, T.dashTime, () => ({ ...NO_INPUT, moveX: 1 }));
    expect(s.player.pos.x).toBeGreaterThan(T.dashSpeed * T.dashTime * 0.9);
  });

  it("sem direção, esquiva pra trás; sem fôlego, não esquiva", () => {
    const s = createGame();
    step(s, { ...NO_INPUT, dash: true }, DT);
    expect(s.player.vel.z).toBeGreaterThan(0);

    const s2 = createGame();
    s2.player.stamina = T.dashCost - 1;
    step(s2, { ...NO_INPUT, dash: true }, DT);
    expect(s2.events).not.toContainEqual({ type: "dash" });
  });

  it("dano respeita invulnerabilidade e zera em derrota", () => {
    const s = createGame();
    expect(hurtPlayer(s, 30)).toBe(true);
    expect(hurtPlayer(s, 30)).toBe(false); // i-frames do golpe
    expect(s.player.hp).toBe(70);
    s.player.iframes = 0;
    hurtPlayer(s, 999);
    expect(s.player.hp).toBe(0);
    expect(s.status).toBe("lost");
    expect(s.events).toContainEqual({ type: "lost" });
  });
});

describe("besta", () => {
  it("atira, recarrega e só então atira de novo", () => {
    const s = createGame();
    const fire = { ...NO_INPUT, fire: true, pitch: -1 }; // pro chão, longe do dragão
    step(s, fire, DT);
    expect(s.events).toContainEqual({ type: "shot", focus: false });
    expect(s.bow.loaded).toBe(false);
    expect(s.bolts).toHaveLength(1);

    const ev = run(s, T.reload - 0.05, () => fire);
    expect(ev.filter((e) => e.type === "shot")).toHaveLength(0);

    const ev2 = run(s, 0.1, () => fire);
    expect(ev2.map((e) => e.type)).toEqual(expect.arrayContaining(["reloaded", "shot"]));
  });

  it("o virote sai na direção do olhar e cai com a gravidade", () => {
    const s = createGame();
    step(s, { ...NO_INPUT, fire: true, yaw: 0.7, pitch: 0.2 }, DT);
    const dir = lookDir(0.7, 0.2);
    const b = s.bolts[0];
    expect(b.vel.x / T.boltSpeed).toBeCloseTo(dir.x, 2);
    expect(b.vel.z / T.boltSpeed).toBeCloseTo(dir.z, 2);
    const vy0 = b.vel.y;
    run(s, 0.3, idle);
    expect(s.bolts[0].vel.y).toBeLessThan(vy0);
  });

  it("virote no chão crava e some depois", () => {
    const s = createGame();
    step(s, { ...NO_INPUT, fire: true, pitch: -0.6 }, DT);
    run(s, 0.5, idle);
    expect(s.bolts[0].stuck).toBe(true);
    expect(s.bolts[0].pos.y).toBe(0);
    run(s, T.boltTtl + 0.1, idle);
    expect(s.bolts).toHaveLength(0);
  });

  it("acerto no corpo dá dano base; na cabeça, crítico", () => {
    for (const [i, crit] of [
      [6, false],
      [0, true],
    ] as const) {
      const s = createGame();
      const c = s.dragon.spine[i];
      s.bolts.push({ pos: v3(c.x, c.y - 5, c.z), vel: v3(0, T.boltSpeed, 0), ttl: 1, stuck: false, dmg: T.boltDamage, focus: false });
      const ev = run(s, 0.2, idle);
      const hit = ev.find((e) => e.type === "hit");
      expect(hit).toMatchObject({ crit, dmg: T.boltDamage * (crit ? T.headMult : 1) });
      expect(s.dragon.hp).toBe(T.dragonHp - T.boltDamage * (crit ? T.headMult : 1));
      expect(s.bolts).toHaveLength(0);
    }
  });
});

describe("dragão", () => {
  it("perfil do corpo: positivo, afinando até a cauda", () => {
    for (let i = 0; i < SPINE_N; i++) expect(spineRadius(i)).toBeGreaterThan(0);
    expect(spineRadius(SPINE_N - 1)).toBeLessThan(spineRadius(5));
  });

  it("a corrente mantém o espaçamento enquanto voa", () => {
    const s = createGame();
    run(s, 2, idle);
    expect(s.dragon.mode).toBe("circle");
    for (let i = 1; i < SPINE_N; i++) {
      expect(dist(s.dragon.spine[i], s.dragon.spine[i - 1])).toBeCloseTo(SPACING, 6);
    }
  });

  it("nenhuma vértebra atravessa o chão, em nenhum ataque", () => {
    const s = createGame(3);
    s.player.hp = Infinity;
    s.dragon.enraged = true;
    const steps = Math.round(60 / DT);
    let lowest = Infinity;
    for (let i = 0; i < steps; i++) {
      step(s, NO_INPUT, DT);
      for (const v of s.dragon.spine) lowest = Math.min(lowest, v.y);
    }
    expect(lowest).toBeGreaterThan(0);
  });

  it("anuncia antes de atacar e passa por todos os ataques", () => {
    const s = createGame(7);
    s.player.hp = Infinity;
    s.dragon.enraged = true;
    const seen = new Set<string>();
    let prev = s.dragon.mode;
    const order: string[] = [];
    const steps = Math.round(90 / DT);
    for (let i = 0; i < steps; i++) {
      step(s, NO_INPUT, DT);
      seen.add(s.dragon.mode);
      if (s.dragon.mode !== prev) {
        order.push(`${prev}>${s.dragon.mode}`);
        prev = s.dragon.mode;
      }
    }
    for (const m of ["circle", "breathTell", "breath", "swoopTell", "swoop", "slamDive", "slamLanded", "recover"]) {
      expect(seen).toContain(m);
    }
    // fogo e rasante sempre vêm depois do aviso
    expect(order.filter((o) => o.endsWith(">breath")).every((o) => o === "breathTell>breath")).toBe(true);
    expect(order.filter((o) => o.endsWith(">swoop")).every((o) => o === "swoopTell>swoop")).toBe(true);
  });

  it("sem fúria não pousa; enfurece na metade da vida, uma vez só", () => {
    const s = createGame(5);
    s.player.hp = Infinity;
    const modes = new Set<string>();
    const steps = Math.round(60 / DT);
    for (let i = 0; i < steps; i++) {
      step(s, NO_INPUT, DT);
      modes.add(s.dragon.mode);
    }
    expect(modes).not.toContain("slamDive");

    hurtDragon(s, T.dragonHp / 2 - 1);
    expect(s.dragon.enraged).toBe(false);
    hurtDragon(s, 1);
    expect(s.dragon.enraged).toBe(true);
    hurtDragon(s, 1);
    expect(s.events.filter((e) => e.type === "enrage")).toHaveLength(1);
  });

  it("a onda de choque acerta quem fica no chão e poupa quem pula", () => {
    const grounded = createGame();
    grounded.dragon.hp = Infinity;
    grounded.waves.push({ x: 10, z: 0, r: 0 });
    const ev = run(grounded, 1.2, idle);
    expect(ev).toContainEqual({ type: "hurt", dmg: T.waveDamage });

    const jumper = createGame();
    jumper.waves.push({ x: 10, z: 0, r: 0 });
    const ev2 = run(jumper, 1.2, (st) => {
      const gap = Math.hypot(st.player.pos.x - 10, st.player.pos.z) - st.waves[0].r;
      return { ...NO_INPUT, jump: gap < 3.5 };
    });
    expect(ev2.filter((e) => e.type === "hurt" && e.dmg === T.waveDamage)).toHaveLength(0);
  });

  it("morto cai no chão e a luta está ganha", () => {
    const s = createGame();
    hurtDragon(s, T.dragonHp);
    expect(s.status).toBe("won");
    run(s, 5, idle);
    expect(s.dragon.spine[0].y).toBeLessThan(2);
    expect(s.fireballs).toHaveLength(0);
  });
});

describe("a luta inteira", () => {
  it("parado, o besteiro morre", () => {
    const s = createGame(11);
    run(s, 120, idle);
    expect(s.status).toBe("lost");
  });

  it("a arena começa do zero e tem dragão de arena: 16% da vida, e o primeiro cai em menos de 60 s de jogo bom", () => {
    const s = createGame(3, T.arenaHpScale);
    expect(s.dragon.maxHp).toBe(Math.round(T.dragonHp * T.arenaHpScale));
    let t = 0;
    while (s.status === "playing" && s.round === 1 && t < 60) {
      step(s, botInput(s), 1 / 120);
      t += 1 / 120;
    }
    expect(s.round > 1 || s.status !== "playing").toBe(true);
    expect(s.status).not.toBe("lost");
    // o dragão seguinte da mesma partida herda a escala
    expect(s.hpScale).toBe(T.arenaHpScale);
  });

  it("jogando bem dá pra vencer (bot), em várias sementes", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const s = createGame(seed);
      run(s, 240, botInput);
      expect({ seed, status: s.status }).toEqual({ seed, status: "won" });
    }
  });

  it("mesma semente, mesma luta", () => {
    const a = createGame(9);
    const b = createGame(9);
    run(a, 30, botInput);
    run(b, 30, botInput);
    expect(a).toEqual(b);
  });
});

describe("frasco", () => {
  it("cura só no fim do gole, gasta um frasco e deixa lento e sem atirar", () => {
    const s = createGame();
    s.player.hp = 40;
    step(s, { ...NO_INPUT, heal: true, moveZ: 1, fire: true, pitch: -1 }, DT);
    expect(s.events).toContainEqual({ type: "drink" });
    expect(s.player.flasks).toBe(T.flasks - 1);
    expect(s.player.hp).toBe(40);
    const ev = run(s, T.flaskTime - 0.05, () => ({ ...NO_INPUT, moveZ: 1, fire: true, pitch: -1 }));
    expect(ev.filter((e) => e.type === "shot")).toHaveLength(0);
    expect(Math.hypot(s.player.vel.x, s.player.vel.z)).toBeCloseTo(T.aimSpeed, 3);
    const ev2 = run(s, 0.1, idle);
    expect(ev2).toContainEqual({ type: "healed" });
    expect(s.player.hp).toBe(40 + T.flaskHeal);
  });

  it("não bebe de vida cheia nem sem frasco, e não esquiva bebendo", () => {
    const full = createGame();
    step(full, { ...NO_INPUT, heal: true }, DT);
    expect(full.player.flasks).toBe(T.flasks);

    const empty = createGame();
    empty.player.hp = 10;
    empty.player.flasks = 0;
    step(empty, { ...NO_INPUT, heal: true }, DT);
    expect(empty.player.drinkT).toBe(0);

    const s = createGame();
    s.player.hp = 10;
    step(s, { ...NO_INPUT, heal: true }, DT);
    step(s, { ...NO_INPUT, dash: true, moveX: 1 }, DT);
    expect(s.events).not.toContainEqual({ type: "dash" });
  });

  it("a cura não passa da vida máxima", () => {
    const s = createGame();
    s.player.hp = T.playerHp - 5;
    step(s, { ...NO_INPUT, heal: true }, DT);
    run(s, T.flaskTime + 0.1, idle);
    expect(s.player.hp).toBe(T.playerHp);
  });
});

describe("esquiva perfeita", () => {
  it("golpe na janela da esquiva: sem dano, dá foco e arma a besta, uma vez por esquiva", () => {
    const s = createGame();
    step(s, { ...NO_INPUT, fire: true, pitch: -1 }, DT);
    expect(s.bow.loaded).toBe(false);
    step(s, { ...NO_INPUT, dash: true, moveX: 1 }, DT);
    expect(hurtPlayer(s, 50)).toBe(false);
    expect(hurtPlayer(s, 50)).toBe(false);
    expect(s.events.filter((e) => e.type === "perfect")).toHaveLength(1);
    expect(s.player.hp).toBe(T.playerHp);
    expect(s.player.focus).toBe(T.focusTime);
    expect(s.bow.loaded).toBe(true);
  });

  it("o virote de foco bate dobrado e gasta o foco", () => {
    const s = createGame();
    s.player.focus = 1;
    step(s, { ...NO_INPUT, fire: true, pitch: -1 }, DT);
    expect(s.events).toContainEqual({ type: "shot", focus: true });
    expect(s.bolts[0]).toMatchObject({ dmg: T.boltDamage * T.focusMult, focus: true });
    expect(s.player.focus).toBe(0);
  });

  it("o foco acaba sozinho", () => {
    const s = createGame();
    s.player.focus = T.focusTime;
    s.player.hp = Infinity;
    run(s, T.focusTime + 0.1, idle);
    expect(s.player.focus).toBe(0);
  });
});

describe("chão em chamas", () => {
  it("bola de fogo que cai na arena deixa fogo; fora dela, não", () => {
    const s = createGame();
    s.player.pos = v3(-20, 0, -20);
    s.fireballs.push({ pos: v3(5, 0.5, 5), vel: v3(0, -10, 0), ttl: 1 });
    s.fireballs.push({ pos: v3(T.arenaR + 30, 0.5, 0), vel: v3(0, -10, 0), ttl: 1 });
    run(s, 0.2, idle);
    expect(s.burns).toHaveLength(1);
    expect(s.burns[0]).toMatchObject({ x: 5, z: 5, r: T.burnR });
    run(s, T.burnTtl, idle);
    expect(s.burns).toHaveLength(0);
  });

  it("queima quem pisa, poupa quem está no ar ou fora do raio", () => {
    const stand = createGame();
    stand.dragon.hp = Infinity;
    stand.burns.push({ x: 0, z: 0, r: T.burnR, ttl: 1 });
    step(stand, NO_INPUT, DT);
    expect(stand.events).toContainEqual({ type: "hurt", dmg: T.burnDamage });

    const air = createGame();
    air.burns.push({ x: 0, z: 0, r: T.burnR, ttl: 1 });
    air.player.pos.y = 2;
    air.player.vel.y = 5;
    step(air, NO_INPUT, DT);
    expect(air.events.filter((e) => e.type === "hurt")).toHaveLength(0);

    const away = createGame();
    away.burns.push({ x: T.burnR + 1, z: 0, r: T.burnR, ttl: 1 });
    step(away, NO_INPUT, DT);
    expect(away.events.filter((e) => e.type === "hurt")).toHaveLength(0);
  });

  it("nunca acumula além do teto", () => {
    const s = createGame();
    s.player.hp = Infinity;
    s.player.pos = v3(-25, 0, -25);
    for (let i = 0; i < T.maxBurns + 20; i++) s.fireballs.push({ pos: v3(i * 0.1, 0.25, 0), vel: v3(0, -20, 0), ttl: 1 });
    step(s, NO_INPUT, DT);
    expect(s.burns).toHaveLength(T.maxBurns);
  });
});

describe("rodadas e melhorias", () => {
  it("vencer oferece três melhorias distintas e válidas", () => {
    const s = createGame(4);
    hurtDragon(s, T.dragonHp);
    expect(s.offers).toHaveLength(3);
    expect(new Set(s.offers).size).toBe(3);
    for (const id of s.offers) expect(upgradeById(id)).toBeDefined();
  });

  it("o sorteio é determinístico e nunca repete, mesmo pedindo mais do que existe", () => {
    expect(offerUpgrades(7)).toEqual(offerUpgrades(7));
    for (let seed = 1; seed < 200; seed++) {
      const [ids] = offerUpgrades(seed, UPGRADES.length + 5);
      expect(new Set(ids).size).toBe(UPGRADES.length);
    }
  });

  it("toda melhoria muda os atributos pra melhor", () => {
    for (const u of UPGRADES) {
      const base = baseStats();
      const s = baseStats();
      u.apply(s);
      expect(s, u.id).not.toEqual(base);
      expect(s.reload).toBeLessThanOrEqual(base.reload);
      for (const k of ["boltDamage", "headMult", "bolts", "maxHp", "maxStamina", "maxFlasks"] as const) {
        expect(s[k], `${u.id}.${k}`).toBeGreaterThanOrEqual(base[k]);
      }
    }
  });

  it("escolher começa a próxima rodada: dragão mais forte, vida e frascos cheios, arena limpa", () => {
    const s = createGame(4);
    s.player.hp = 12;
    s.player.flasks = 0;
    s.burns.push({ x: 0, z: 0, r: 1, ttl: 9 });
    expect(chooseUpgrade(s, 0)).toBe(false); // só depois de vencer
    hurtDragon(s, T.dragonHp);
    expect(chooseUpgrade(s, 9)).toBe(false); // índice que não existe
    expect(chooseUpgrade(s, 1)).toBe(true);
    expect(s.status).toBe("playing");
    expect(s.round).toBe(2);
    expect(s.offers).toEqual([]);
    expect(s.dragon.maxHp).toBeGreaterThan(T.dragonHp);
    expect(s.dragon.hp).toBe(s.dragon.maxHp);
    expect(s.dragon.mode).toBe("circle");
    expect(s.player.hp).toBe(s.stats.maxHp);
    expect(s.player.flasks).toBe(s.stats.maxFlasks);
    expect(s.burns).toEqual([]);
    expect(s.events).toContainEqual({ type: "round" });
    expect(s.stats).not.toEqual(baseStats());
  });

  it("couro reforçado sobe a vida máxima do besteiro na rodada seguinte", () => {
    const s = createGame();
    hurtDragon(s, T.dragonHp);
    s.offers = ["hide", "winch", "twin"];
    chooseUpgrade(s, 0);
    expect(s.player.maxHp).toBe(T.playerHp + PERK.hideHp + PERK.levelHp);
    expect(s.player.hp).toBe(T.playerHp + PERK.hideHp + PERK.levelHp);
  });

  it("tiro em leque: um virote a mais, pela metade do dano, abrindo pro lado; o terceiro vale um quarto", () => {
    const s = createGame();
    s.stats.bolts = 3;
    step(s, { ...NO_INPUT, fire: true, pitch: -0.2 }, DT);
    expect(s.bolts.map((b) => b.dmg)).toEqual([T.boltDamage, T.boltDamage * PERK.fanDamage, T.boltDamage * PERK.fanDamage * PERK.fanTaper]);
    expect([PERK.fanDamage, PERK.fanDamage * PERK.fanTaper]).toEqual([0.5, 0.25]);
    const [mid, a, b] = s.bolts.map((x) => x.vel.x);
    expect(mid).toBeCloseTo(0, 6);
    expect(Math.sign(a)).toBe(-Math.sign(b));
  });

  it("molinete azeitado recarrega mais rápido de verdade", () => {
    const s = createGame();
    s.stats.reload = T.reload * 0.8;
    const fire = { ...NO_INPUT, fire: true, pitch: -1 };
    const shots = run(s, 6, () => fire).filter((e) => e.type === "shot").length;
    const base = run(createGame(), 6, () => fire).filter((e) => e.type === "shot").length;
    expect(shots).toBeGreaterThan(base);
  });

  it("cada dragão tem mais vida, bate mais forte e ataca mais apressado, com teto", () => {
    for (let level = 1; level < 12; level++) {
      const a = createDragon(level);
      const b = createDragon(level + 1);
      expect(b.maxHp).toBeGreaterThan(a.maxHp);
      expect(damageMult(b)).toBeGreaterThan(damageMult(a));
      expect(haste(b)).toBeGreaterThanOrEqual(haste(a));
      expect(haste(b)).toBeLessThanOrEqual(T.maxHaste);
    }
    expect(damageMult(createDragon(1))).toBe(1);
    expect(haste(createDragon(1))).toBe(1);
  });

  it("do terceiro dragão em diante o pouso vem desde o começo", () => {
    const s = createGame(5);
    s.dragon = createDragon(3);
    s.player.hp = Infinity;
    const modes = new Set<string>();
    const steps = Math.round(60 / DT);
    for (let i = 0; i < steps; i++) {
      step(s, NO_INPUT, DT);
      modes.add(s.dragon.mode);
    }
    expect(s.dragon.enraged).toBe(false);
    expect(modes).toContain("slamDive");
  });

  it("o bot chega pelo menos ao terceiro dragão", () => {
    const s = createGame(2);
    const steps = Math.round(600 / DT);
    for (let i = 0; i < steps && s.round < 3 && s.status !== "lost"; i++) {
      step(s, botInput(s), DT);
      if (s.status === "won") chooseUpgrade(s, 0);
    }
    expect({ round: s.round, status: s.status }).toMatchObject({ round: 3 });
  });
});

describe("a linhagem: cada espécie luta de um jeito", () => {
  /** Dragão do nível `level` com a espécie trocada (isola a espécie do resto da rodada). */
  const dragonOf = (level: number, species: Species, seed = 7): State => {
    const s = createGame(seed);
    s.dragon = createDragon(level);
    s.dragon.species = species;
    s.player.hp = Infinity;
    return s;
  };

  it("o Rubro é o primeiro; depois alternam Cinzento e Negro; só o Rubro tem os números de antes", () => {
    expect(speciesOf(1).id).toBe("rubro");
    expect([2, 3, 4, 5, 6].map((l) => speciesOf(l).id)).toEqual(["cinzento", "negro", "cinzento", "negro", "cinzento"]);
    expect(createDragon(3).species.id).toBe("negro");
    expect(SPECIES[0]).toMatchObject({ fireRate: 1, swoopWeight: 1, tellMult: 1 });
    expect(new Set(SPECIES.map((x) => x.name)).size).toBe(SPECIES.length);
  });

  it("o Cinzento sopra mais rápido: mais bolas de fogo no mesmo sopro", () => {
    const fires = (sp: Species): number => {
      const s = dragonOf(2, sp);
      s.dragon.mode = "breath";
      s.dragon.t = 0;
      s.dragon.fireCd = 0;
      return run(s, 2, idle).filter((e) => e.type === "fire").length;
    };
    const rubro = fires(SPECIES[0]);
    const cinzento = fires(SPECIES[1]);
    expect(cinzento).toBeGreaterThan(rubro * 1.1);
  });

  it("o Negro investe mais (o rasante sai mais vezes) e avisa menos (o aviso do rasante é mais curto)", () => {
    // Esperado (cadeia de Markov do sorteio, sem repetir o ataque anterior): o Rubro investe 1/3 das vezes e o Negro
    // 2/5, ou seja, +0,067. Uma semente só é amostra pequena demais pra essa diferença (e mudava com qualquer ajuste
    // de ritmo); com 20 sementes o desvio da diferença é ~0,025, e o piso de +0,025 fica a ~1,7 desvio da média.
    const attacks = (sp: Species): { swoop: number; other: number } => {
      let swoop = 0;
      let other = 0;
      for (const seed of Array.from({ length: 20 }, (_, i) => 7 + i)) {
        const s = dragonOf(3, sp, seed);
        let last = s.dragon.mode;
        for (let i = 0; i < Math.round(400 / DT); i++) {
          step(s, NO_INPUT, DT);
          const m = s.dragon.mode;
          if (m !== last) {
            if (m === "swoopTell") swoop++;
            else if (m === "breathTell" || m === "slamDive") other++;
            last = m;
          }
        }
      }
      return { swoop, other };
    };
    const rubro = attacks(SPECIES[0]);
    const negro = attacks(SPECIES[2]);
    expect(negro.swoop / (negro.swoop + negro.other)).toBeGreaterThan(rubro.swoop / (rubro.swoop + rubro.other) + 0.025);

    const tellTime = (sp: Species): number => {
      const s = dragonOf(3, sp);
      s.dragon.mode = "swoopTell";
      s.dragon.t = 0;
      s.dragon.anchor = v3(s.dragon.spine[0].x, s.dragon.spine[0].y, s.dragon.spine[0].z);
      let t = 0;
      while (s.dragon.mode === "swoopTell" && t < 5) {
        step(s, NO_INPUT, DT);
        t += DT;
      }
      return t;
    };
    // o Negro avisa 90% do tempo do Rubro (tellMult 0,9, piso de legibilidade: nunca abaixo disso)
    expect(tellTime(SPECIES[2])).toBeLessThan(tellTime(SPECIES[0]) * 0.95);
    expect(SPECIES[2].tellMult).toBeGreaterThanOrEqual(0.9);
  });

  it("a espécie não mexe na vida nem no dano da rodada (isso segue sendo da rodada)", () => {
    for (let level = 1; level < 8; level++) {
      const d = createDragon(level);
      const base = Math.round(T.dragonHp * (1 + T.roundHp * (level - 1)));
      expect(d.maxHp).toBe(base);
      expect(damageMult(d)).toBe(1 + T.roundDamage * (level - 1));
    }
  });
});

describe("o rasante: corrige a mira no começo do voo, depois trava", () => {
  /**
   * Um rasante a 24 m do jogador. O jogador corre de lado (`side` -1 ou 1, 0 = parado) e, se `dashAfter` não é null,
   * esquiva nessa hora (s) depois da PARTIDA do rasante (negativo = antes, ainda no aviso). Devolve se levou o golpe.
   */
  const swoopHit = (level: number, seed: number, side: -1 | 0 | 1, dashAfter: number | null): boolean => {
    const s = createGame(seed);
    s.dragon = createDragon(level);
    s.player.hp = Infinity;
    const head = s.dragon.spine[0];
    s.dragon.mode = "swoopTell";
    s.dragon.t = 0;
    s.dragon.anchor = v3(head.x, head.y + 4, head.z);
    const tell = swoopTellSeconds(s.dragon);
    const yaw = Math.atan2(-head.x, -head.z); // olha pro dragão: o lado é perpendicular à linha do rasante
    let hit = false;
    for (let t = 0; t < tell + 3 && !hit; t += DT) {
      const dash = dashAfter !== null && t >= tell + dashAfter && t < tell + dashAfter + DT;
      step(s, { ...NO_INPUT, yaw, moveX: side, dash }, DT);
      hit = s.events.some((e) => e.type === "hurt");
      s.events.length = 0;
      if ((s.dragon.mode as DragonMode) === "recover" || (s.dragon.mode as DragonMode) === "circle") break;
    }
    return hit;
  };
  const SEEDS_ = [1, 2, 3, 4];

  it("quem anda de lado SEM esquivar é atingido (a mira antecipa e corrige), em qualquer rodada, e o parado também", () => {
    for (const level of [1, 3, 9]) {
      for (const seed of SEEDS_) {
        for (const side of [-1, 1] as const) expect(swoopHit(level, seed, side, null), `rodada ${level} semente ${seed} lado ${side}`).toBe(true);
        expect(swoopHit(level, seed, 0, null), `parado, rodada ${level}`).toBe(true);
      }
    }
  });

  it("a esquiva depois da janela de correção (0,45 s depois da partida) escapa; no começo do voo o dragão ainda acompanha", () => {
    for (const level of [1, 9]) {
      for (const seed of SEEDS_) {
        for (const side of [-1, 1] as const) {
          for (const after of [0.45, 0.55, 0.65]) expect(swoopHit(level, seed, side, after), `rodada ${level} semente ${seed} esquiva ${after}`).toBe(false);
          expect(swoopHit(level, seed, side, 0.15), `rodada ${level} semente ${seed}: esquiva cedo demais`).toBe(true);
        }
      }
    }
  });

  it("a correção é limitada: só nos primeiros 40% do voo e a uma taxa que o dash (4 m de uma vez) vence", () => {
    expect(SWOOP_TRACK_FRAC).toBe(0.4);
    expect(SWOOP_TURN).toBeGreaterThan(0.3); // acompanha quem corre de lado (~0,3 rad/s a 24 m)
    expect(SWOOP_TURN).toBeLessThan(1.5); // mas não gira o bastante pra seguir uma esquiva tardia
  });
});

describe("o sopro se evita andando (a mira antecipa só `T.fireLead` do passo)", () => {
  /** Bolas de fogo que acertam o jogador num sopro inteiro a 20 m, com `inp` mantido o tempo todo (sem esquiva). */
  const fireHits = (seed: number, enraged: boolean, inp: Partial<Input>): number => {
    const s = createGame(seed);
    s.dragon = createDragon(enraged ? 4 : 1);
    s.dragon.enraged = enraged;
    s.player.hp = Infinity;
    s.dragon.mode = "breathTell";
    s.dragon.t = 0;
    const h = s.dragon.spine[0];
    const yaw = Math.atan2(-h.x, -h.z); // olha pro dragão: moveX é de lado, moveZ é na direção dele
    const ball = Math.round(T.fireDamage * damageMult(s.dragon)); // o golpe da bola (o fogo no chão dá outro)
    let n = 0;
    for (let t = 0; t < 5 && (s.dragon.mode as string) !== "recover"; t += DT) {
      s.player.iframes = 0; // conta todas as bolas, não só a primeira de cada 0,35 s
      step(s, { ...NO_INPUT, yaw, ...inp }, DT);
      n += s.events.filter((e) => e.type === "hurt" && e.dmg === ball).length;
    }
    return n;
  };
  const SEEDS_F = Array.from({ length: 20 }, (_, i) => i + 1);
  const over = (enraged: boolean, inp: Partial<Input>): number[] => SEEDS_F.map((sd) => fireHits(sd, enraged, inp));

  it("sopro normal: andar de lado a passo normal (7,5 m/s) ou mirando (3,6 m/s), sem esquiva, leva no máximo 1 bola (passo normal) ou 2 (mirando, que antecipa um pouco mais por ser lento) em 20 sementes; parado leva 8 ou mais e vindo reto ao dragão 6 ou mais", () => {
    expect(Math.max(...over(false, { moveX: 1 })), "de lado, passo normal").toBeLessThanOrEqual(1);
    expect(Math.max(...over(false, { moveX: -1 })), "pro outro lado").toBeLessThanOrEqual(1);
    // X declarado: mirando (3,6 m/s) a mira antecipa mais do passo (`fireLead` 0,2) e uma bola isolada ainda pega
    expect(Math.max(...over(false, { moveX: 1, aim: true })), "de lado, mirando").toBeLessThanOrEqual(2);
    expect(Math.min(...over(false, {})), "parado").toBeGreaterThanOrEqual(8);
    expect(Math.min(...over(false, { moveZ: 1 })), "reto na direção do dragão").toBeGreaterThanOrEqual(6);
  });

  it("DECISÃO: a esquiva ainda anula o sopro (invulnerável enquanto dura): parado, mas esquivando quando a bola chega a 5 m, leva bem menos que parado sem esquivar", () => {
    const withDash = (seed: number): number => {
      const s = createGame(seed);
      s.dragon = createDragon(1);
      s.player.hp = Infinity;
      s.dragon.mode = "breathTell";
      s.dragon.t = 0;
      const h = s.dragon.spine[0];
      const yaw = Math.atan2(-h.x, -h.z);
      const pc = bodyCenter(s.player);
      const ball = Math.round(T.fireDamage * damageMult(s.dragon));
      let n = 0;
      for (let t = 0; t < 5 && (s.dragon.mode as string) !== "recover"; t += DT) {
        const near = s.fireballs.some((f) => dist(f.pos, pc) < 5);
        step(s, { ...NO_INPUT, yaw, dash: near && s.player.dashCd <= 0 }, DT);
        n += s.events.filter((e) => e.type === "hurt" && e.dmg === ball).length;
      }
      return n;
    };
    const dashed = SEEDS_F.map(withDash);
    expect(Math.max(...dashed), `com esquiva: ${dashed.join(",")}`).toBeLessThanOrEqual(1);
    expect(Math.min(...over(false, {})), "parado, sem esquiva").toBeGreaterThanOrEqual(8);
  });

  it("sopro enfurecido (leque de 3): de lado a passo normal leva no máximo 1 bola; mirando (devagar) o leque ainda alcança (10 ou mais); parado leva 12 ou mais", () => {
    expect(Math.max(...over(true, { moveX: 1 })), "de lado, passo normal").toBeLessThanOrEqual(1);
    expect(Math.min(...over(true, { moveX: 1, aim: true })), "de lado, mirando").toBeGreaterThanOrEqual(10);
    expect(Math.min(...over(true, {})), "parado").toBeGreaterThanOrEqual(12);
  });
});

describe("a espera depois do aviso e a segunda deixa (`snap`)", () => {
  /** Um sopro ou rasante recém-sorteado: devolve o estado logo depois de `startAttack` (via `step` até sair do círculo). */
  const attackOf = (level: number, seed: number): State => {
    const s = createGame(seed);
    s.dragon = createDragon(level);
    s.player.hp = Infinity;
    s.dragon.modeDur = 0; // ataca já
    // roda até sair um sopro ou um rasante (o pouso, quando sorteado, passa direto)
    for (let i = 0; i < 60 * 120 && s.dragon.mode !== "breathTell" && s.dragon.mode !== "swoopTell"; i++) {
      step(s, NO_INPUT, DT);
      if (s.dragon.mode === "recover" || s.dragon.mode === "circle") s.dragon.modeDur = 0;
    }
    return s;
  };

  it("a espera máxima é 0 na rodada 1, cresce com a rodada e para em HOLD_MAX (0,6 s)", () => {
    expect(holdMaxFor(1)).toBe(0);
    expect(holdMaxFor(2)).toBeGreaterThan(0);
    for (let l = 2; l <= 9; l++) expect(holdMaxFor(l)).toBeGreaterThan(holdMaxFor(l - 1) - 1e-12);
    expect(holdMaxFor(9)).toBeCloseTo(T.holdMax, 9);
    expect(holdMaxFor(20)).toBeCloseTo(T.holdMax, 9);
    expect(T.holdMax).toBe(0.6);
  });

  it("a espera sorteada de cada sopro e rasante fica em [0, espera máxima da rodada], varia entre ataques, e é a mesma pra mesma semente", () => {
    const holds: number[] = [];
    for (let seed = 1; seed <= 24; seed++) {
      const a = attackOf(9, seed);
      expect(["breathTell", "swoopTell"]).toContain(a.dragon.mode);
      expect(a.dragon.hold).toBeGreaterThanOrEqual(0);
      expect(a.dragon.hold).toBeLessThanOrEqual(holdMaxFor(9) + 1e-9);
      holds.push(a.dragon.hold);
      expect(attackOf(9, seed).dragon.hold).toBe(a.dragon.hold); // rolagem semeada do estado
    }
    expect(new Set(holds.map((h) => h.toFixed(3))).size).toBeGreaterThan(12);
    expect(Math.max(...holds)).toBeGreaterThan(0.4);
    for (let seed = 1; seed <= 12; seed++) expect(attackOf(1, seed).dragon.hold, "rodada 1: sem espera").toBe(0);
  });

  it("o dragão segura a pose até a hora sorteada e solta com UM evento `snap`; `isHolding` vale só entre o fim do aviso e a deixa", () => {
    for (const mode of ["breathTell", "swoopTell"] as const) {
      const s = createGame(3);
      s.dragon = createDragon(9);
      s.player.hp = Infinity;
      s.dragon.mode = mode;
      s.dragon.t = 0;
      s.dragon.anchor = { ...s.dragon.spine[0], y: s.dragon.spine[0].y + 4 };
      s.dragon.hold = 0.5;
      const tell = mode === "breathTell" ? breathTellSeconds(s.dragon) : swoopTellSeconds(s.dragon);
      let snapAt = -1;
      let snaps = 0;
      let holdingSeen = false;
      for (let t = 0; t < tell + 1; t += DT) {
        step(s, NO_INPUT, DT);
        if (s.events.some((e) => e.type === "snap")) {
          snaps++;
          snapAt = t;
        }
        if (isHolding(s.dragon)) holdingSeen = true;
        if (t < tell - 2 * DT) expect(isHolding(s.dragon)).toBe(false);
      }
      expect(snaps, mode).toBe(1);
      expect(snapAt, mode).toBeGreaterThan(tell + 0.5 - 0.05);
      expect(snapAt, mode).toBeLessThan(tell + 0.5 + 0.05);
      expect(holdingSeen, mode).toBe(true);
      expect(isHolding(s.dragon), "depois da deixa").toBe(false);
    }
  });

  it("quem esquiva no fim do aviso (por contagem) é seguido e atingido com espera longa; quem reage à deixa e esquiva depois da janela de correção escapa", () => {
    const run = (hold: number, dashAfterTell: number | null, dashAfterSnap: number | null, seed: number, side: -1 | 1): boolean => {
      const s = createGame(seed);
      s.dragon = createDragon(9);
      s.player.hp = Infinity;
      const head = s.dragon.spine[0];
      s.dragon.mode = "swoopTell";
      s.dragon.t = 0;
      s.dragon.hold = hold;
      s.dragon.anchor = v3(head.x, head.y + 4, head.z);
      const tell = swoopTellSeconds(s.dragon);
      const yaw = Math.atan2(-head.x, -head.z);
      let hit = false;
      for (let t = 0; t < tell + hold + 3 && !hit; t += DT) {
        const at = dashAfterTell !== null ? tell + dashAfterTell : tell + hold + (dashAfterSnap ?? 1e9);
        step(s, { ...NO_INPUT, yaw, moveX: side, dash: t >= at && t < at + DT }, DT);
        hit = s.events.some((e) => e.type === "hurt");
        s.events.length = 0;
        if ((s.dragon.mode as string) === "recover" || (s.dragon.mode as string) === "circle") break;
      }
      return hit;
    };
    for (const seed of [1, 2, 3, 4]) {
      for (const side of [-1, 1] as const) {
        expect(run(0.6, 0, null, seed, side), `contagem, espera 0,6, semente ${seed}`).toBe(true);
        expect(run(0.6, null, 0.45, seed, side), `reação à deixa, semente ${seed}`).toBe(false);
        expect(run(0.6, null, 0.65, seed, side), `reação à deixa (tarde), semente ${seed}`).toBe(false);
      }
    }
  });

  it("A1: a linha do rasante trava na partida (`snap`), não no fim do aviso: quem muda de lugar durante a espera é o alvo", () => {
    for (const seed of [1, 2, 3]) {
      const s = createGame(seed);
      s.dragon = createDragon(9);
      s.player.hp = Infinity;
      const head = s.dragon.spine[0];
      s.dragon.mode = "swoopTell";
      s.dragon.t = 0;
      s.dragon.hold = 0.6;
      s.dragon.anchor = v3(head.x, head.y + 4, head.z);
      const tell = swoopTellSeconds(s.dragon);
      const start = { x: s.player.pos.x, z: s.player.pos.z };
      let moved = false;
      let angleToOld = -1;
      let angleToNew = -1;
      for (let t = 0; t < tell + 1 && angleToNew < 0; t += DT) {
        if (!moved && t > tell + 0.2) {
          s.player.pos.z = start.z + 18; // muda de lugar já com o aviso encerrado, durante a espera
          moved = true;
        }
        step(s, NO_INPUT, DT);
        if (s.events.some((e) => e.type === "snap")) {
          const h = s.dragon.spine[0];
          const bearing = (x: number, z: number): number => Math.atan2(z - h.z, x - h.x);
          const line = bearing(s.dragon.anchor.x, s.dragon.anchor.z);
          const diff = (a: number): number => Math.abs(Math.atan2(Math.sin(a - line), Math.cos(a - line)));
          angleToOld = diff(bearing(start.x, start.z));
          angleToNew = diff(bearing(s.player.pos.x, s.player.pos.z));
        }
      }
      expect(moved, `semente ${seed}`).toBe(true);
      expect(angleToNew, `semente ${seed}: mira o lugar de quando partiu`).toBeLessThan(0.05);
      expect(angleToOld, `semente ${seed}: não o lugar do fim do aviso`).toBeGreaterThan(0.3);
    }
  });

  it("os bots reagem à segunda deixa com a própria reação: nenhuma esquiva durante a espera, e cada um esquiva ao menos `reaction` depois do perfeito", () => {
    /** Instante da primeira esquiva de um bot com `reaction` diante de um rasante com espera de 0,6 s (e o instante do `snap`). */
    const firstDash = (reaction: number, seed: number): { snapAt: number; dashAt: number } => {
      const s = createGame(seed);
      s.dragon = createDragon(9);
      s.player.hp = Infinity;
      const head = s.dragon.spine[0];
      s.dragon.mode = "swoopTell";
      s.dragon.t = 0;
      s.dragon.hold = 0.6;
      s.dragon.anchor = v3(head.x, head.y + 4, head.z);
      const bot = makeBot({ ...PERFECT_BOT, reaction }, seed);
      let snapAt = -1;
      let dashAt = -1;
      for (let t = 0; t < 4 && dashAt < 0; t += DT) {
        const input = bot(s);
        step(s, input, DT);
        if (snapAt < 0 && s.events.some((e) => e.type === "snap")) snapAt = t;
        if (input.dash && dashAt < 0) dashAt = t;
        s.events.length = 0;
      }
      return { snapAt, dashAt };
    };
    for (const seed of [1, 2, 3]) {
      const perfect = firstDash(0, seed);
      expect(perfect.snapAt, `semente ${seed}`).toBeGreaterThan(0);
      expect(perfect.dashAt, "o perfeito não esquiva durante a espera").toBeGreaterThanOrEqual(perfect.snapAt);
      for (const reaction of [0.1, 0.25, 0.4]) {
        const bot = firstDash(reaction, seed);
        expect(bot.dashAt - perfect.dashAt, `reação ${reaction}, semente ${seed}`).toBeGreaterThanOrEqual(reaction - 2 * DT);
        // no máximo a reação mais a janela de erro de esquiva do próprio bot (0,5 s), nunca mais que isso
        expect(bot.dashAt - perfect.dashAt, `reação ${reaction}, semente ${seed}`).toBeLessThanOrEqual(reaction + 0.5 + 2 * DT);
      }
    }
  });
});
