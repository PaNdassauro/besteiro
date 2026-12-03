import { describe, expect, it } from "vitest";
import { botInput } from "./bot";
import { SPACING, SPINE_N, spineRadius } from "./dragon";
import { createGame, hurtDragon, hurtPlayer, step, type GameEvent, type State } from "./game";
import { lookDir, NO_INPUT, type Input } from "./player";
import { T } from "./tuning";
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
    expect(s.events).toContainEqual({ type: "shot" });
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
      s.bolts.push({ pos: v3(c.x, c.y - 5, c.z), vel: v3(0, T.boltSpeed, 0), ttl: 1, stuck: false });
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
