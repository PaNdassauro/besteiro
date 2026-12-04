import { describe, expect, it } from "vitest";
import { WORLD_ENV } from "../overworld";
import { createPlayer, eyePos, NO_INPUT, stepPlayer, type Input, type Player } from "../player";
import { T } from "../tuning";
import { baseStats, type Stats } from "../upgrades";
import { rand, v3, type V3 } from "../vec";
import { groundAt, waterLevel } from "../world/field";
import { place } from "../world/layout";
import { world } from "../world/world";
import {
  ACTOR,
  createCombat,
  segCapsule,
  spawn,
  spawnWorld,
  stepCombat,
  WORLD_ARENA,
  type Actor,
  type ActorKind,
  type ActorState,
  type Arena,
  type Combat,
  type CombatEvent,
  type Zone,
} from "./actors";

const DT = 1 / 120;

const flat: Arena = { ground: () => 0, blocked: () => false, resolve: () => undefined };

type Rig = {
  c: Combat;
  player: Player;
  stats: Stats;
  input: Input;
  arena: Arena;
  zone: Zone;
  ammo: number;
  bonus: number;
  hurts: number[];
  events: CombatEvent[];
  /** Quanto o `hurt` deixa passar: o padrão fere de verdade, com iframes. */
  realHurt: boolean;
};

function makeRig(seed = 1, arena: Arena = flat): Rig {
  const stats = baseStats();
  return {
    c: createCombat(seed),
    player: createPlayer(stats),
    stats,
    input: { ...NO_INPUT },
    arena,
    zone: "mundo",
    ammo: 50,
    bonus: 0,
    hurts: [],
    events: [],
    realHurt: false,
  };
}

function tick(r: Rig, n = 1): void {
  for (let i = 0; i < n; i++) {
    r.player.yaw = r.input.yaw;
    r.player.pitch = r.input.pitch;
    const out = stepCombat(r.c, {
      player: r.player,
      input: r.input,
      stats: r.stats,
      zone: r.zone,
      arena: r.arena,
      ammo: r.ammo,
      boltBonus: r.bonus,
      dt: DT,
      hurt: (dmg) => {
        if (r.realHurt) {
          if (r.player.iframes > 0) return false;
          r.player.hp -= dmg;
          r.player.iframes = T.hurtIframes;
        }
        r.hurts.push(dmg);
        return true;
      },
    });
    r.ammo += out.ammoBack - out.ammoUsed;
    r.events.push(...out.events);
    if (r.realHurt) r.player.iframes = Math.max(0, r.player.iframes - DT);
  }
}

const count = (r: Rig, type: CombatEvent["type"]): number => r.events.filter((e) => e.type === type).length;

/** Mira o besteiro em `target`, compensando a queda do virote. */
function aimAt(r: Rig, target: V3): void {
  const eye = eyePos(r.player);
  const dx = target.x - eye.x;
  const dz = target.z - eye.z;
  const hd = Math.hypot(dx, dz);
  const eta = hd / T.boltSpeed;
  const dy = target.y - eye.y + 0.5 * T.boltGravity * eta * eta;
  r.input.yaw = Math.atan2(-dx, -dz);
  r.input.pitch = Math.atan2(dy, hd);
}

/** Um virote solto, indo pro -z, pra testes de dano sem a besta. */
function bolt(r: Rig, x: number, y: number, z: number, dmg = 12): void {
  r.c.shots.push({ pos: v3(x, y, z), vel: v3(0, 0, -T.boltSpeed), ttl: T.boltTtl, stuck: false, dmg, focus: false });
}

/** Põe um bicho em (x, z), de frente pro -z (yaw 0) ou de costas (yaw π). */
const stateOf = (a: Actor): ActorState => a.state;

function put(r: Rig, kind: ActorKind, x: number, z: number, yaw = 0): Actor {
  const a = spawn(r.c, kind, r.zone, x, z, 0);
  a.yaw = yaw;
  return a;
}

describe("segCapsule", () => {
  it("toca o tronco, as pontas, e erra por cima ou de lado", () => {
    const feet = v3(0, 0, 0);
    expect(segCapsule(v3(0, 0.9, 5), v3(0, 0.9, -5), feet, 1.8, 0.5)).toBeCloseTo(0.45);
    expect(segCapsule(v3(0, 2.2, 5), v3(0, 2.2, -5), feet, 1.8, 0.5)).not.toBeNull(); // calota da cabeça
    expect(segCapsule(v3(0, 3, 5), v3(0, 3, -5), feet, 1.8, 0.5)).toBeNull();
    expect(segCapsule(v3(2, 0.9, 5), v3(2, 0.9, -5), feet, 1.8, 0.5)).toBeNull();
    expect(segCapsule(v3(0, 0.9, 5), v3(0, 0.9, 3), feet, 1.8, 0.5)).toBeNull(); // curto demais
  });
});

describe("besta fora da arena", () => {
  it("atira, gasta virote, recarrega e atira de novo", () => {
    const r = makeRig();
    r.input.fire = true;
    tick(r);
    expect(r.c.shots).toHaveLength(1);
    expect(count(r, "shot")).toBe(1);
    expect(r.c.bow.loaded).toBe(false);
    expect(r.ammo).toBe(49);
    tick(r, Math.round(r.stats.reload / DT) + 2);
    expect(count(r, "reloaded")).toBe(1);
    // com o gatilho preso, 3 s dão ~4 tiros (um a cada 0,75 s)
    tick(r, 3 * 120);
    expect(count(r, "shot")).toBeGreaterThanOrEqual(4);
    expect(count(r, "shot")).toBeLessThanOrEqual(6);
    expect(r.ammo).toBe(50 - count(r, "shot"));
  });

  it("em leque: o disparo gasta 1 virote só, os extras (lascas) com metade do dano; bônus soma", () => {
    const r = makeRig();
    r.stats.bolts = 3;
    r.bonus = 4;
    r.input.fire = true;
    tick(r);
    expect(r.c.shots).toHaveLength(3);
    expect(r.ammo).toBe(49);
    expect(r.c.shots.map((s) => s.splinter)).toEqual([false, true, true]);
    expect(r.c.shots.map((s) => s.dmg)).toEqual([16, 8, 8]);
    expect(r.c.shots[1].vel.x).not.toBeCloseTo(r.c.shots[2].vel.x); // lados diferentes

    const f = makeRig();
    f.player.focus = 3;
    f.input.fire = true;
    tick(f);
    expect(f.c.shots[0].dmg).toBe(T.boltDamage * T.focusMult);
    expect(f.c.shots[0].focus).toBe(true);
    expect(f.player.focus).toBe(0);

    // só 2 de munição: o leque sai inteiro e gasta 1
    const g = makeRig();
    g.stats.bolts = 3;
    g.ammo = 2;
    g.input.fire = true;
    tick(g);
    expect(g.c.shots).toHaveLength(3);
    expect(g.ammo).toBe(1);
  });

  it("sem virote: um 'sem munição' por aperto, não um por passo", () => {
    const r = makeRig();
    r.ammo = 0;
    r.input.fire = true;
    tick(r, 120);
    expect(count(r, "noAmmo")).toBe(1);
    expect(r.c.shots).toHaveLength(0);
    r.input.fire = false;
    tick(r, 2);
    r.input.fire = true;
    tick(r, 60);
    expect(count(r, "noAmmo")).toBe(2);
  });

  it("não atira bebendo", () => {
    const r = makeRig();
    r.player.drinkT = 0.5;
    r.input.fire = true;
    tick(r, 10);
    expect(r.c.shots).toHaveLength(0);
    expect(r.ammo).toBe(50);
  });

  it("acerta o peito (normal) e a cabeça (crítico)", () => {
    for (const [frac, crit] of [
      [0.5, false],
      [0.94, true],
    ] as const) {
      const r = makeRig();
      const a = put(r, "bandido", 0, -15);
      aimAt(r, v3(0, ACTOR.bandido.height * frac, -15));
      r.input.fire = true;
      tick(r, 60);
      const hits = r.events.filter((e) => e.type === "hit");
      expect(hits).toHaveLength(1);
      const h = hits[0];
      if (h.type !== "hit") throw new Error("não é hit");
      expect(h.crit).toBe(crit);
      expect(h.kind).toBe("bandido");
      expect(h.dmg).toBe(crit ? Math.round(12 * r.stats.headMult) : 12);
      expect(a.hp).toBe(a.maxHp - h.dmg);
      // o virote que acertou some
      expect(r.c.shots.filter((s) => !s.stuck)).toHaveLength(0);
    }
  });

  it("mata uma vez só e o corpo some depois de 40 s", () => {
    const r = makeRig();
    const a = put(r, "lobo", 0, -10);
    bolt(r, 0, 0.45, -5, 100);
    tick(r, 30);
    expect(r.events.filter((e) => e.type === "kill")).toHaveLength(1);
    expect(a.state).toBe("dead");
    expect(a.deadT).toBeGreaterThan(0);
    // virote no corpo atravessa
    bolt(r, 0, 0.45, -5, 100);
    tick(r, 30);
    expect(r.events.filter((e) => e.type === "kill")).toHaveLength(1);
    tick(r, 40 * 120);
    expect(r.c.actors).toHaveLength(0);
  });

  it("crava no chão, fica 16 s e volta pra aljava quando o besteiro passa", () => {
    const r = makeRig();
    r.input.pitch = -0.3;
    r.input.fire = true;
    tick(r);
    r.input.fire = false;
    tick(r, 120);
    const s = r.c.shots[0];
    expect(s.stuck).toBe(true);
    expect(s.pos.y).toBe(0);
    expect(r.ammo).toBe(49);
    // o besteiro vai até lá
    r.player.pos.x = s.pos.x;
    r.player.pos.z = s.pos.z + 0.5;
    tick(r);
    expect(r.ammo).toBe(50);
    expect(r.c.shots).toHaveLength(0);
    expect(r.events.find((e) => e.type === "boltPickup")).toEqual({ type: "boltPickup", n: 1 });

    // longe, ele dura T.boltTtl × 4 e depois some
    const q = makeRig();
    q.input.pitch = -0.3;
    q.input.fire = true;
    tick(q);
    q.input.fire = false;
    tick(q, 15 * 120);
    expect(q.c.shots).toHaveLength(1);
    tick(q, 2 * 120);
    expect(q.c.shots).toHaveLength(0);
  });

  it("crava em parede e em árvore (sólido até 6 m do chão)", () => {
    const wall: Arena = { ground: () => 0, blocked: (_x, z) => z < -10, resolve: () => undefined };
    const r = makeRig(1, wall);
    r.input.fire = true;
    tick(r);
    r.input.fire = false;
    tick(r, 60);
    const s = r.c.shots[0];
    expect(s.stuck).toBe(true);
    expect(s.pos.z).toBeLessThan(-9.5);
    expect(s.pos.z).toBeGreaterThan(-11);
    expect(s.pos.y).toBeGreaterThan(1);

    // por cima de 6 m não pega
    const hi = makeRig(1, wall);
    hi.input.pitch = 0.5;
    hi.input.fire = true;
    tick(hi);
    hi.input.fire = false;
    tick(hi, 60);
    expect(hi.c.shots[0].pos.z).toBeLessThan(-11);
  });

  it("trocar de zona apaga virotes e flechas no ar", () => {
    const r = makeRig();
    r.input.fire = true;
    tick(r);
    expect(r.c.shots).toHaveLength(1);
    r.zone = "cripta";
    tick(r);
    expect(r.c.shots).toHaveLength(0);
  });
});

const MELEE: ActorKind[] = ["lobo", "bandido", "chefe", "morto", "guardiao"];

describe("bichos", () => {
  it.each(MELEE)("%s: de costas não repara em quem está a 0,8 da visão; de frente repara", (kind) => {
    const sight = ACTOR[kind].sight;
    const back = makeRig();
    const a = put(back, kind, 0, 0, 0); // olha pra -z
    back.player.pos = v3(0, 0, 0.8 * sight); // às costas
    tick(back, 60);
    expect(a.state).toBe("idle");
    expect(a.alerted).toBe(false);
    expect(count(back, "alert")).toBe(0);

    const front = makeRig();
    const b = put(front, kind, 0, 0, 0);
    front.player.pos = v3(0, 0, -0.8 * sight);
    tick(front, 60);
    expect(b.state).not.toBe("idle");
    expect(count(front, "alert")).toBe(1);

    // alertado, a visão dobra: às costas a 0,8 da visão já vale
    const warned = makeRig();
    const c2 = put(warned, kind, 0, 0, 0);
    c2.alerted = true;
    warned.player.pos = v3(0, 0, 0.8 * sight);
    tick(warned, 60);
    expect(c2.state).not.toBe("idle");
  });

  it.each(MELEE)("%s: caça, prepara e golpeia; um acerto por ataque num alvo parado", (kind) => {
    const r = makeRig();
    const a = put(r, kind, 0, 0, 0);
    r.player.pos = v3(0, 0, -ACTOR[kind].sight * 0.6);
    const seen = new Set<string>();
    for (let i = 0; i < 20 * 120; i++) {
      tick(r);
      seen.add(a.state);
      expect(a.attack).toBeGreaterThanOrEqual(0);
      expect(a.attack).toBeLessThanOrEqual(1);
    }
    for (const s of ["chase", "windup", "strike", "recover"]) expect(seen.has(s)).toBe(true);
    const swings = count(r, "swing");
    expect(swings).toBeGreaterThanOrEqual(2);
    expect(r.hurts.length).toBe(swings);
    expect(r.hurts.every((d) => d === ACTOR[kind].damage)).toBe(true);
  });

  it.each(MELEE)("%s: quem saiu do alcance durante o preparo não leva o golpe", (kind) => {
    const r = makeRig();
    const a = put(r, kind, 0, 0, 0);
    r.player.pos = v3(0, 0, -ACTOR[kind].sight * 0.5);
    let guard = 0;
    while (stateOf(a) !== "windup" && guard++ < 20 * 120) tick(r);
    expect(a.state).toBe("windup");
    r.player.pos = v3(0, 0, -ACTOR[kind].sight * 0.5 - 15); // saiu correndo (ou o golpe pegou o vento)
    guard = 0;
    while (stateOf(a) !== "recover" && guard++ < 3 * 120) tick(r);
    expect(a.state).toBe("recover");
    expect(r.hurts).toHaveLength(0);
    expect(count(r, "swing")).toBe(1);
  });

  it("o preparo trava a mira nos últimos 30%", () => {
    const r = makeRig();
    const a = put(r, "bandido", 0, 0, 0);
    r.player.pos = v3(0, 0, -1.5);
    let guard = 0;
    while (stateOf(a) !== "windup" && guard++ < 600) tick(r);
    expect(a.state).toBe("windup");
    // passa o preparo até 75% e então troca o alvo de lado: o bandido não vira mais
    while (a.t < ACTOR.bandido.windup * 0.75) tick(r);
    const yaw = a.yaw;
    r.player.pos = v3(1.5, 0, 0);
    tick(r, 5);
    expect(a.yaw).toBeCloseTo(yaw, 6);
    expect(a.attack).toBeGreaterThan(0.7);
  });

  it("só o lobo cambaleia quando apanha no preparo", () => {
    for (const kind of ["lobo", "bandido", "morto"] as const) {
      const r = makeRig();
      const a = put(r, kind, 0, 0, 0);
      r.player.pos = v3(0, 0, -ACTOR[kind].reach * 0.8);
      let guard = 0;
      while (stateOf(a) !== "windup" && guard++ < 1200) tick(r);
      expect(a.state).toBe("windup");
      bolt(r, 0, ACTOR[kind].height * 0.5, 3, 1);
      tick(r, 20);
      expect(a.hp).toBeLessThan(a.maxHp);
      if (kind === "lobo") {
        expect(a.state).toBe("recover");
        expect(count(r, "swing")).toBe(0);
      } else expect(["windup", "strike", "recover"]).toContain(a.state);
    }
  });

  it("matilha: acertar um lobo alerta os que estão a 18 m, não os de 30 m", () => {
    const r = makeRig();
    r.player.pos = v3(0, 0, 70); // longe, fora de qualquer visão (mas dentro da caça)
    const a = put(r, "lobo", 0, 0);
    const near = put(r, "lobo", 10, 0);
    const far = put(r, "lobo", 30, 0);
    const other = put(r, "bandido", 5, 0);
    tick(r, 30);
    expect(near.alerted || near.state !== "idle").toBe(false);
    bolt(r, 0, 0.45, 5, 1);
    tick(r, 20);
    expect(a.hp).toBeLessThan(a.maxHp);
    expect(a.alerted).toBe(true);
    expect(near.alerted).toBe(true);
    expect(near.state).toBe("chase");
    expect(far.alerted).toBe(false);
    expect(far.state).toBe("idle");
    expect(other.alerted).toBe(false); // outra facção: bandido não ouve o lobo
  });

  it("arqueiro: mantém 14–22 m, acerta quem está parado e erra quem corre de lado", () => {
    // parado
    const r = makeRig(3);
    const a = put(r, "arqueiro", 0, 0, 0);
    r.player.pos = v3(0, 0, -10);
    let dmin = Infinity;
    let dmax = 0;
    for (let i = 0; i < 40 * 120; i++) {
      tick(r);
      if (i > 5 * 120) {
        const d = Math.hypot(r.player.pos.x - a.pos.x, r.player.pos.z - a.pos.z);
        dmin = Math.min(dmin, d);
        dmax = Math.max(dmax, d);
      }
    }
    expect(dmin).toBeGreaterThan(13);
    expect(dmax).toBeLessThan(23);
    const shotsStill = count(r, "arrow");
    expect(shotsStill).toBeGreaterThanOrEqual(15);
    expect(r.hurts.length / shotsStill).toBeGreaterThan(0.8);
    expect(r.hurts.every((d) => d === ACTOR.arqueiro.damage)).toBe(true);

    // correndo de lado, em volta do arqueiro
    const s = makeRig(3);
    const b = put(s, "arqueiro", 0, 0, 0);
    s.player.pos = v3(0, 0, -18);
    for (let i = 0; i < 60 * 120; i++) {
      const dx = s.player.pos.x - b.pos.x;
      const dz = s.player.pos.z - b.pos.z;
      const d = Math.hypot(dx, dz);
      // passo de 7,5 m/s na tangente; volta pra mesma distância do arqueiro
      const nx = s.player.pos.x + (-dz / d) * 7.5 * DT;
      const nz = s.player.pos.z + (dx / d) * 7.5 * DT;
      const nd = Math.hypot(nx - b.pos.x, nz - b.pos.z);
      s.player.pos.x = b.pos.x + ((nx - b.pos.x) / nd) * d;
      s.player.pos.z = b.pos.z + ((nz - b.pos.z) / nd) * d;
      tick(s);
    }
    const shotsMoving = count(s, "arrow");
    expect(shotsMoving).toBeGreaterThanOrEqual(15);
    expect(s.hurts.length / shotsMoving).toBeLessThan(0.3);
  });

  it("arqueiro apertado recua e, sem saída, atira de perto", () => {
    const r = makeRig(5);
    const a = put(r, "arqueiro", 0, 0, 0);
    r.player.pos = v3(0, 0, -3);
    tick(r, 30);
    expect(a.speed).toBeGreaterThan(3); // recuando
    tick(r, 6 * 120);
    expect(count(r, "arrow")).toBeGreaterThan(0);
  });

  it("flecha morre no chão e na parede", () => {
    const wall: Arena = { ground: () => 0, blocked: (_x, z) => z < -8, resolve: () => undefined };
    const r = makeRig(1, wall);
    r.player.pos = v3(50, 0, 0); // o besteiro está fora do caminho
    r.c.arrows.push({ pos: v3(0, 1.5, 0), vel: v3(0, 0, -38), ttl: 4, dmg: 5 });
    r.c.arrows.push({ pos: v3(0, 0.5, 0), vel: v3(38, -10, 0), ttl: 4, dmg: 5 });
    tick(r, 120);
    expect(r.c.arrows).toHaveLength(0);
    expect(r.hurts).toHaveLength(0);
  });

  it("guardião: o terceiro golpe esmaga tudo em 5 m, menos quem está no ar", () => {
    for (const airborne of [false, true]) {
      const r = makeRig();
      const g = put(r, "guardiao", 0, 0, 0);
      g.swings = 2;
      g.state = "windup";
      g.alerted = true;
      r.player.pos = v3(0, 0, -4.5); // fora do alcance do golpe comum (3,7), dentro do esmagão
      r.player.grounded = !airborne;
      let guard = 0;
      while (stateOf(g) !== "recover" && guard++ < 600) tick(r);
      expect(g.state).toBe("recover");
      expect(r.hurts).toHaveLength(airborne ? 0 : 1);
      if (!airborne) expect(r.hurts[0]).toBe(ACTOR.guardiao.damage);
    }
    // o golpe comum não pega a 4,5 m
    const r = makeRig();
    const g = put(r, "guardiao", 0, 0, 0);
    g.swings = 0;
    g.state = "windup";
    r.player.pos = v3(0, 0, -4.5);
    let guard = 0;
    while (stateOf(g) !== "recover" && guard++ < 600) tick(r);
    expect(r.hurts).toHaveLength(0);
    // fora dos 5 m o esmagão também não pega
    const q = makeRig();
    const g2 = put(q, "guardiao", 0, 0, 0);
    g2.swings = 2;
    g2.state = "windup";
    q.player.pos = v3(0, 0, -5.5);
    guard = 0;
    while (stateOf(g2) !== "recover" && guard++ < 600) tick(q);
    expect(q.hurts).toHaveLength(0);
  });

  it("guardião: a cada três golpes, um esmagão (todos acertam um alvo parado)", () => {
    const r = makeRig();
    const g = put(r, "guardiao", 0, 0, 0);
    r.player.pos = v3(0, 0, -3);
    tick(r, 25 * 120);
    expect(count(r, "swing")).toBeGreaterThanOrEqual(6);
    expect(r.hurts.length).toBe(count(r, "swing"));
    expect(g.swings).toBeGreaterThanOrEqual(6);
  });

  it("só pensa na zona do besteiro e até 110 m; o resto congela", () => {
    const r = makeRig();
    const far = put(r, "bandido", 0, -120, 0);
    const crypt = spawn(r.c, "morto", "cripta", 0, -5, 0);
    crypt.yaw = 0;
    const near = put(r, "bandido", 0, -20, Math.PI); // olhando pro besteiro
    r.player.pos = v3(0, 0, 0);
    tick(r, 120);
    expect(far.t).toBe(0);
    expect(crypt.t).toBe(0);
    expect(near.t).toBeGreaterThan(0);
    expect(near.state).toBe("chase");
  });

  it("desiste da caça longe de casa e volta", () => {
    const r = makeRig();
    const a = put(r, "bandido", 0, 0, 0);
    a.state = "chase";
    a.alerted = true;
    a.pos.z = -75; // já passou da coleira (70 m do lar, que é a origem)
    r.player.pos = v3(0, 0, -100);
    tick(r, 2);
    expect(a.state).toBe("wander");
    expect(a.alerted).toBe(false);
    tick(r, 60 * 120);
    expect(Math.hypot(a.pos.x - a.home.x, a.pos.z - a.home.z)).toBeLessThan(13);
  });

  it("não se atravessam", () => {
    const r = makeRig();
    r.player.pos = v3(0, 0, -30);
    const as = Array.from({ length: 4 }, () => put(r, "lobo", 0, 0, 0));
    tick(r, 6 * 120);
    for (let i = 0; i < as.length; i++) {
      for (let j = i + 1; j < as.length; j++) {
        const d = Math.hypot(as[i].pos.x - as[j].pos.x, as[i].pos.z - as[j].pos.z);
        expect(d).toBeGreaterThan(0.5);
      }
    }
  });

  it("determinismo: mesma semente e mesmas entradas, mesmo estado em 20 s", () => {
    const run = (): string => {
      const r = makeRig(99);
      r.realHurt = true;
      r.player.pos = v3(0, 0, 0);
      const kinds: ActorKind[] = ["lobo", "lobo", "bandido", "arqueiro", "morto", "chefe"];
      kinds.forEach((k, i) => put(r, k, (i - 3) * 6, -18 - i * 3, rand(i)[0] * 6));
      for (let i = 0; i < 20 * 120; i++) {
        const t = i * DT;
        r.input = {
          ...NO_INPUT,
          moveZ: Math.sin(t) > 0 ? 1 : -1,
          moveX: Math.cos(t * 0.7),
          fire: Math.floor(t * 2) % 3 !== 0,
          yaw: Math.sin(t * 0.5) * 0.4,
          pitch: -0.02,
        };
        stepPlayer(r.player, r.input, DT);
        tick(r);
      }
      return JSON.stringify({ c: r.c, p: r.player, ammo: r.ammo, ev: r.events.length, h: r.hurts });
    };
    const a = run();
    expect(run()).toBe(a);
    expect(a.length).toBeGreaterThan(500);
  });
});

describe("lutas contra o relevo de arena", () => {
  /** Um besteiro que não faz nada: o bando acaba com ele. */
  it("parado ao lado de uma matilha, morre", () => {
    const r = makeRig(11);
    r.realHurt = true;
    const lobos = [put(r, "lobo", -4, -12), put(r, "lobo", 0, -14), put(r, "lobo", 4, -12), put(r, "lobo", 8, -15)];
    for (const l of lobos) l.alerted = true;
    let died = -1;
    for (let i = 0; i < 90 * 120 && died < 0; i++) {
      stepPlayer(r.player, r.input, DT);
      tick(r);
      if (r.player.hp <= 0) died = i;
    }
    expect(died).toBeGreaterThan(0);
    expect(died / 120).toBeLessThan(60);
  });

  /** Um besteiro que recua e atira: um lobo sozinho é vencível. */
  it("recuando e atirando, mata um lobo sozinho e sobra vida", () => {
    let wins = 0;
    for (const seed of [1, 2, 3, 4, 5]) {
      const r = makeRig(seed);
      r.realHurt = true;
      const w = put(r, "lobo", 3, -16);
      w.alerted = true;
      for (let i = 0; i < 30 * 120 && w.state !== "dead"; i++) {
        aimAt(r, v3(w.pos.x, w.pos.y + ACTOR.lobo.height * 0.5, w.pos.z));
        r.input.moveZ = -1; // recua
        r.input.fire = true;
        stepPlayer(r.player, r.input, DT);
        tick(r);
      }
      if (w.state === "dead" && r.player.hp > 40) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(5);
  });
});

describe("spawnWorld", () => {
  const c = createCombat(2024);
  spawnWorld(c);
  const by = (k: ActorKind): Actor[] => c.actors.filter((a) => a.kind === k);

  it("povoa como na tabela", () => {
    expect(by("lobo").length).toBeGreaterThanOrEqual(21);
    expect(by("lobo").length).toBeLessThanOrEqual(28);
    expect(by("bandido")).toHaveLength(5 + 2 + 2);
    expect(by("arqueiro")).toHaveLength(3 + 1);
    expect(by("chefe")).toHaveLength(1);
    expect(by("morto")).toHaveLength(4);
    expect(by("guardiao")).toHaveLength(0); // mora na cripta
    expect(c.actors.every((a) => a.zone === "mundo" && a.state === "idle")).toBe(true);
    expect(new Set(c.actors.map((a) => a.id)).size).toBe(c.actors.length);
  });

  it("todos no chão, em lugar livre, fora das zonas seguras", () => {
    const vau = place("vau");
    const start = place("estrada");
    for (const a of c.actors) {
      expect(Math.abs(a.pos.y - groundAt(a.pos.x, a.pos.z))).toBeLessThan(0.01);
      expect(world().colliders.blocked(a.pos.x, a.pos.z, 0.6)).toBe(false);
      expect(waterLevel(a.pos.x, a.pos.z)).toBeNull();
      expect(Math.hypot(a.pos.x - vau.x, a.pos.z - vau.z)).toBeGreaterThanOrEqual(45);
      expect(Math.hypot(a.pos.x - start.x, a.pos.z - start.z)).toBeGreaterThanOrEqual(40);
    }
  });

  it("cada grupo mora onde deve", () => {
    const near = (k: ActorKind, x: number, z: number, r: number): number =>
      by(k).filter((a) => Math.hypot(a.pos.x - x, a.pos.z - z) < r).length;
    const f = place("forte");
    expect(near("bandido", f.x, f.z, 40)).toBe(5);
    expect(near("arqueiro", f.x, f.z, 40)).toBe(3);
    expect(near("chefe", f.x, f.z, 40)).toBe(1);
    expect(near("bandido", 100, -30, 15)).toBe(2);
    expect(near("arqueiro", 100, -30, 20)).toBe(1);
    const t = place("tumulo");
    expect(near("morto", t.x, t.z, 30)).toBe(4);
    const m = place("mina");
    expect(near("bandido", m.x, m.z + 25, 10)).toBe(2);
  });

  it("é determinístico", () => {
    const d = createCombat(2024);
    spawnWorld(d);
    expect(JSON.stringify(d.actors)).toBe(JSON.stringify(c.actors));
  });

  it("10 s com o mundo inteiro (1200 passos) em menos de 2 s", () => {
    const r = makeRig(7, WORLD_ARENA);
    spawnWorld(r.c);
    const f = place("forte");
    r.player.pos = v3(f.x - 6, groundAt(f.x - 6, f.z + 40), f.z + 40);
    const t0 = performance.now();
    for (let i = 0; i < 1200; i++) {
      const t = i * DT;
      r.input = { ...NO_INPUT, moveZ: 1, moveX: Math.sin(t), fire: i % 80 < 40, yaw: Math.sin(t * 0.3) * 0.5, pitch: 0 };
      stepPlayer(r.player, r.input, DT, WORLD_ENV);
      tick(r);
    }
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(2000);
    expect(r.events.some((e) => e.type === "alert")).toBe(true);
    expect(r.c.actors.length).toBeGreaterThan(30);
  });
});
