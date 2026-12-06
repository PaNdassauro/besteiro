import { describe, expect, it } from "vitest";
import { WORLD_ENV } from "../overworld";
import { ARENA_ENV, createPlayer, eyePos, NO_INPUT, stepPlayer, WORLD_MOVE, type Env, type Input, type Player } from "../player";
import { T } from "../tuning";
import { baseStats, type Stats } from "../upgrades";
import { rand, v3, type V3 } from "../vec";
import { groundAt, waterLevel } from "../world/field";
import { CRYPT_ENV } from "../world/crypt";
import { place } from "../world/layout";
import { forestAt } from "../world/terrain";
import { world } from "../world/world";
import {
  ACTOR,
  createCombat,
  flankTurn,
  HIP_SPREAD,
  HOWL_MIN_DIST,
  hitBox,
  PACKS,
  segCapsule,
  SLAM_R,
  SLAM_WINDUP,
  spawn,
  spawnWorld,
  stepCombat,
  WOLF_BODY,
  WOLF_DRAW,
  wolfDrawScale,
  WOLF_HIT_MAX,
  wolfHitScale,
  wolfCapsule,
  segAxisCapsule,
  WOLF_NEAR_MISS,
  WOLF_PACK_R,
  WOLF_RUSH_FAR,
  critHeight,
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

describe("acerto do lobo acompanha o desenho (uma cápsula do ombro à anca, escalada pela distância ao besteiro)", () => {
  /** Lobo de lado (yaw π/2: o corpo corre ao longo de x, focinho pro -x) a `dist` m do besteiro; um virote por ele a `x` m do centro, na altura `y`. */
  const hitsSide = (dist: number, x: number, y: number): boolean => {
    const r = makeRig();
    put(r, "lobo", 0, -dist, Math.PI / 2);
    bolt(r, x, y, -dist + 1);
    tick(r, 4);
    return count(r, "hit") > 0;
  };
  const k24 = wolfHitScale(24); // a esfera cresce só até WOLF_HIT_MAX
  const k3 = wolfHitScale(3);

  it("a 24 m, de lado: um virote na altura do ombro e outro na da anca acertam; um palmo adiante do focinho e atrás da cauda erram", () => {
    expect(wolfDrawScale(24)).toBeCloseTo(2, 5);
    expect(k24).toBe(WOLF_HIT_MAX); // a 24 m o desenho é ×2 e a esfera ×1,2: a esfera é 60% do desenho
    expect(k24 / wolfDrawScale(24)).toBeCloseTo(0.6, 5);
    for (const d of [0, 3, 10, 24, 40]) expect(wolfCapsule(v3(0, 0, 0), 0, d).r).toBeLessThanOrEqual(WOLF_BODY.r * WOLF_HIT_MAX + 1e-9); // o raio nunca passa de 1,2×
    // os centros seguem o desenho (×2 a 24 m); o raio fica em WOLF_HIT_MAX
    const y = WOLF_BODY.y * wolfDrawScale(24);
    const span = WOLF_BODY.span * wolfDrawScale(24);
    const reach = span + WOLF_BODY.r * k24; // focinho e cauda
    expect(hitsSide(24, -span, y)).toBe(true); // ombro (focinho pro -x)
    expect(hitsSide(24, span, y)).toBe(true); // anca
    expect(hitsSide(24, -reach + 0.05, y)).toBe(true); // na ponta do focinho
    expect(hitsSide(24, -(reach + 0.15), y)).toBe(false); // um palmo adiante do focinho
    expect(hitsSide(24, reach + 0.15, y)).toBe(false); // atrás da cauda
  });

  it("lobo de lado a 6, 12, 18 e 24 m: o tiro no meio do corpo desenhado acerta (sem vão entre ombro e anca); 1 raio acima do dorso desenhado erra", () => {
    for (const d of [6, 12, 18, 24]) {
      const k = wolfDrawScale(d);
      const y = WOLF_BODY.y * k;
      expect(hitsSide(d, 0, y), `meio do corpo a ${d} m`).toBe(true);
      // varre o eixo do corpo inteiro, do ombro à anca: nenhum buraco
      const span = WOLF_BODY.span * k;
      for (let x = -span; x <= span + 1e-9; x += span / 4) expect(hitsSide(d, x, y), `x ${x.toFixed(2)} a ${d} m`).toBe(true);
      // dorso desenhado = centro + raio do desenho; um raio (o da esfera) acima dele passa por cima
      expect(hitsSide(d, 0, y + WOLF_BODY.r * k + WOLF_BODY.r * wolfHitScale(d)), `acima do dorso a ${d} m`).toBe(false);
    }
    const cap = wolfCapsule(v3(0, 0, 0), Math.PI / 2, 24); // uma cápsula só, do ombro à anca
    expect(Math.hypot(cap.b.x - cap.a.x, cap.b.z - cap.a.z)).toBeCloseTo(2 * WOLF_BODY.span * wolfDrawScale(24), 9);
  });

  it("a cápsula não tem cintura: a 24 m, varrendo o eixo do ombro à anca, a beira de cima e a de baixo acertam até ±0,6 m do centro e erram além do raio (0,72)", () => {
    const k = wolfDrawScale(24);
    const y = WOLF_BODY.y * k;
    const span = WOLF_BODY.span * k;
    const r = WOLF_BODY.r * wolfHitScale(24);
    expect(r).toBeCloseTo(0.72, 9);
    // as três esferas antigas (ombro, meio e anca) deixavam um vão entre elas, perto da beira: ali é onde se varre
    for (let x = -span; x <= span + 1e-9; x += 0.05) {
      for (const dy of [-0.6, -0.3, 0, 0.3, 0.6]) expect(hitsSide(24, x, y + dy), `x ${x.toFixed(2)} dy ${dy}`).toBe(true);
      expect(hitsSide(24, x, y + r + 0.05), `acima da beira, x ${x.toFixed(2)}`).toBe(false);
      expect(hitsSide(24, x, y - r - 0.05), `abaixo da beira, x ${x.toFixed(2)}`).toBe(false);
    }
  });

  it("segAxisCapsule: acerta de lado, erra por cima, conta começar dentro como t = 0 e acha o primeiro t", () => {
    const p = v3(-1, 1, 0);
    const q = v3(1, 1, 0);
    expect(segAxisCapsule(v3(0, 1, 5), v3(0, 1, -5), p, q, 0.5)).toBeCloseTo(0.45, 5);
    expect(segAxisCapsule(v3(0, 1.6, 5), v3(0, 1.6, -5), p, q, 0.5)).toBeNull();
    expect(segAxisCapsule(v3(0, 1, 0.2), v3(0, 1, -5), p, q, 0.5)).toBe(0);
    expect(segAxisCapsule(v3(1.4, 1, 5), v3(1.4, 1, -5), p, q, 0.5)).not.toBeNull(); // calota da ponta
    expect(segAxisCapsule(v3(1.6, 1, 5), v3(1.6, 1, -5), p, q, 0.5)).toBeNull();
    expect(segAxisCapsule(v3(0, 1, 5), v3(0, 1, 3), p, q, 0.5)).toBeNull(); // curto demais
  });

  it("a 24 m um virote mirado no centro da cabeça desenhada acerta ", () => {
    // cabeça no desenho: a ~0,7 m à frente do centro do corpo e a ~0,8 m do chão, tudo ×escala do desenho
    const k = wolfDrawScale(24);
    expect(hitsSide(24, -0.7 * k, 0.8 * k)).toBe(true);
  });

  it("de perto (3 m: o desenho é ×1,3 e a esfera ×1,2) a caixa segue justa: meio metro além do focinho já erra", () => {
    const y = WOLF_BODY.y * k3;
    const reach = (WOLF_BODY.span + WOLF_BODY.r) * k3;
    expect(hitsSide(3, 0, y)).toBe(true);
    expect(hitsSide(3, -(reach - 0.05), y)).toBe(true);
    expect(hitsSide(3, -(reach + 0.5), y)).toBe(false);
    expect(hitsSide(3, reach + 0.5, y)).toBe(false);
    // acima do lombo desenhado (2 × raio acima do centro) passa por cima
    expect(hitsSide(3, 0, y + WOLF_BODY.r * k3 + 0.3)).toBe(false);
  });

  it("de frente a caixa é estreita (só o raio das esferas, ×escala): um virote a 1 m do eixo erra de perto e erra a 24 m também (a esfera para em ×1,2: raio 0,72)", () => {
    const hitsFront = (dist: number, off: number): boolean => {
      const r = makeRig();
      put(r, "lobo", 0, -dist);
      bolt(r, off, WOLF_BODY.y * wolfDrawScale(dist), -dist + 1);
      tick(r, 4);
      return count(r, "hit") > 0;
    };
    expect(hitsFront(3, 0)).toBe(true);
    expect(hitsFront(24, 0)).toBe(true);
    expect(hitsFront(3, 1)).toBe(false); // raio 0,6 × 1,2 = 0,72
    expect(hitsFront(24, 1)).toBe(false); // sem o ×2 do desenho (raio 1,2) que acertaria
  });

  it("só o lobo ganha caixa maior: o bandido segue com o raio da regra, e o desenho vem de WOLF_DRAW (×1,3 perto, ×2 longe, só cresce) e a caixa para em WOLF_HIT_MAX", () => {
    expect(WOLF_HIT_MAX).toBeLessThan(WOLF_DRAW.far); // a esfera é menor que o desenho de longe
    expect(hitBox("bandido", 24)).toEqual({ height: ACTOR.bandido.height, radius: ACTOR.bandido.radius });
    expect(hitBox("lobo", 0).radius).toBeCloseTo(ACTOR.lobo.radius * WOLF_HIT_MAX, 5); // perto: ×1,3 do desenho, travado em ×1,2
    expect(hitBox("lobo", 24).radius).toBeCloseTo(ACTOR.lobo.radius * WOLF_HIT_MAX, 5); // longe: ×2 do desenho, travado em ×1,2
    let last = 0;
    for (let d = 0; d <= 40; d += 2) {
      const k = wolfDrawScale(d);
      expect(k).toBeGreaterThanOrEqual(last);
      last = k;
    }
  });
});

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
      r.input.aim = true; // com mira o virote sai exato (sem mira, ele abre num leque de erro)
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
    bolt(r, 0, 1.2, 5, 1); // a 70 m o desenho é ×2: o corpo está a 1,2 m do chão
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

describe("a matilha acorda junta", () => {
  const den = { x: 0, z: -34 };
  const pack = (r: Rig, homes: readonly { x: number; z: number }[]): Actor[] =>
    homes.map((h, i) => {
      const w = put(r, "lobo", h.x + i * 3, h.z - i * 2, Math.PI); // de costas pro besteiro: ninguém o vê sozinho
      w.home = h;
      return w;
    });
  const awake = (a: Actor): boolean => a.alerted && a.state === "chase";

  it("um virote que acerta um lobo alerta todos do mesmo lar a até 40 m (WOLF_PACK_R), e só esses", () => {
    expect(WOLF_PACK_R).toBe(40);
    const r = makeRig(3);
    const [hit, mate, far, stranger] = pack(r, [den, den, den, { x: 5, z: -33 }]);
    far.pos = v3(den.x, 0, den.z - 38); // do mesmo lar, a 38 m do alvo
    stranger.pos = v3(den.x + 25, 0, den.z); // outro lar, a 25 m (além dos 18 m dos bandos comuns)
    bolt(r, hit.pos.x, 0.8, hit.pos.z + 3); // acerta o primeiro lobo
    tick(r, 4);
    expect(count(r, "hit")).toBe(1);
    expect(awake(hit) && awake(mate) && awake(far)).toBe(true);
    expect(stranger.alerted).toBe(false);
    // do mesmo lar, mas a 45 m do alvo: segue dormindo
    const r2 = makeRig(3);
    const [hit2, , beyond] = pack(r2, [den, den, den]);
    beyond.pos = v3(den.x, 0, den.z - 45);
    bolt(r2, hit2.pos.x, 0.8, hit2.pos.z + 3);
    tick(r2, 4);
    expect(beyond.alerted).toBe(false);
  });

  it("um virote que passa a menos de 3 m (WOLF_NEAR_MISS) de um lobo acorda a matilha; a 6 m, não", () => {
    expect(WOLF_NEAR_MISS).toBe(3);
    const wake = (off: number): boolean => {
      const r = makeRig(4);
      const [w, mate] = pack(r, [den, den]);
      bolt(r, w.pos.x + off, 0.8, w.pos.z + 6);
      tick(r, 12);
      return awake(w) && awake(mate);
    };
    expect(wake(2.5)).toBe(true);
    expect(wake(6)).toBe(false);
  });

  it("o lobo que cai de uma vez (crítico) também acorda os outros", () => {
    const r = makeRig(5);
    const [w, mate] = pack(r, [den, den]);
    w.hp = 1;
    bolt(r, w.pos.x, 0.8, w.pos.z + 3);
    tick(r, 4);
    expect(w.state).toBe("dead");
    expect(awake(mate)).toBe(true);
  });

  it("a zona do crítico do lobo é a dos 22% de cima da caixa de acerto (não a do desenho nem a da regra)", () => {
    for (const dist of [3, 24]) {
      const top = WOLF_BODY.y * wolfDrawScale(dist) + WOLF_BODY.r * wolfHitScale(dist);
      expect(critHeight("lobo", dist)).toBeCloseTo(top * 0.78, 5);
      expect(critHeight("lobo", dist)).toBeGreaterThan(wolfDrawScale(dist) * WOLF_BODY.y); // acima do centro das esferas
    }
    expect(critHeight("bandido", 10)).toBeCloseTo(ACTOR.bandido.height * 0.78, 5);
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

  /**
   * Besteiro parado a 30 m de uma matilha de 4 em campo aberto, atirando no ritmo da recarga na carcaça do lobo mais
   * perto sem mira (o erro é o do tiro de quadril, `HIP_SPREAD` = 2°). Devolve quantos lobos caem antes do primeiro contato (o primeiro
   * golpe que o alcança) e se o contato chegou.
   */
  const packAt30 = (seed: number): { fallen: number; contact: boolean } => {
    const r = makeRig(seed);
    r.realHurt = true;
    const den = { x: 0, z: -30 };
    const wolves = [put(r, "lobo", -2, -30, 0), put(r, "lobo", 2, -30.5, 0), put(r, "lobo", 0, -31.5, 0), put(r, "lobo", 3, -32, 0)];
    for (const w of wolves) w.home = den;
    for (let i = 0; i < 20 * 120 && r.hurts.length === 0; i++) {
      const alive = wolves.filter((w) => w.state !== "dead");
      if (alive.length === 0) break;
      const near = alive.reduce((a, b) => (Math.hypot(a.pos.x, a.pos.z) < Math.hypot(b.pos.x, b.pos.z) ? a : b));
      aimAt(r, v3(near.pos.x, near.pos.y + ACTOR.lobo.height * 0.5, near.pos.z));
      r.input.fire = true;
      stepPlayer(r.player, r.input, DT);
      tick(r);
    }
    return { fallen: wolves.filter((w) => w.state === "dead").length, contact: r.hurts.length > 0 };
  };

  it("matilha de 4 a 30 m em campo aberto, besteiro parado atirando com 2° de erro, 24 sementes: a matilha chega, e antes do primeiro contato cai 1 lobo (no máximo 1 em 21 de 24, nunca 3, média até 1,2)", () => {
    const runs = Array.from({ length: 24 }, (_, i) => packAt30(i + 1));
    const fallen = runs.map((x) => x.fallen);
    const info = JSON.stringify(fallen);
    expect(runs.every((x) => x.contact), info).toBe(true); // a matilha chega
    expect(Math.max(...fallen), info).toBeLessThanOrEqual(2);
    expect(fallen.filter((n) => n <= 1).length, info).toBeGreaterThanOrEqual(21);
    expect(fallen.reduce((a, b) => a + b, 0) / fallen.length, info).toBeLessThanOrEqual(1.2);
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

// --- regras novas do combate do mundo (andar de ré, mira, bote, volta pra casa, esmagão) -------
/** Chão plano e sem borda (a borda da arena prenderia quem recua). As regras antigas de movimento: ré e recarga sem custo. */
const OPEN_FIELD: Env = { ...ARENA_ENV, clampXZ: () => undefined };
/** O besteiro como no mundo aberto: as regras de ré e recarga ligadas. */
const WORLD_RULES: Env = { ...OPEN_FIELD, move: WORLD_MOVE };

/** Um passo do besteiro: anda pelas regras escolhidas (com a recarga da besta) e depois o combate. */
function stepBoth(r: Rig, env: Env): void {
  stepPlayer(r.player, r.input, DT, env, !r.c.bow.loaded);
  tick(r);
}

describe("andar de ré atirando e mira", () => {
  it("de ré anda a 0,6x; de lado e de frente, inteiro; recarregando, na velocidade de mira; sem as regras (arena), nada muda", () => {
    const speedOf = (env: Env, input: Partial<Input>, reloading = false): number => {
      const p = createPlayer(baseStats());
      const inp: Input = { ...NO_INPUT, ...input };
      for (let i = 0; i < 240; i++) stepPlayer(p, inp, DT, env, reloading);
      return Math.hypot(p.vel.x, p.vel.z);
    };
    expect(speedOf(WORLD_RULES, { moveZ: 1 })).toBeCloseTo(T.runSpeed, 3);
    expect(speedOf(WORLD_RULES, { moveX: 1 })).toBeCloseTo(T.runSpeed, 3);
    expect(speedOf(WORLD_RULES, { moveZ: -1 })).toBeCloseTo(T.runSpeed * 0.6, 3);
    const diag = speedOf(WORLD_RULES, { moveZ: -1, moveX: 1 });
    expect(diag).toBeGreaterThan(T.runSpeed * 0.6);
    expect(diag).toBeLessThan(T.runSpeed);
    expect(speedOf(WORLD_RULES, { moveZ: 1 }, true)).toBeCloseTo(T.aimSpeed, 3);
    expect(speedOf(WORLD_RULES, { moveZ: -1 }, true)).toBeCloseTo(T.aimSpeed * 0.6, 3);
    // a arena e o duelo seguem como eram
    expect(speedOf(ARENA_ENV, { moveZ: -1 })).toBeCloseTo(T.runSpeed, 3);
    expect(speedOf(ARENA_ENV, { moveZ: 1 }, true)).toBeCloseTo(T.runSpeed, 3);
  });

  it("o mundo e a cripta carregam as regras de ré e recarga", () => {
    expect(WORLD_ENV.move).toEqual(WORLD_MOVE);
    expect(CRYPT_ENV.move).toEqual(WORLD_MOVE);
  });

  it("tiro sem mira sai com erro angular pequeno e determinístico pela semente; mirado sai exato", () => {
    const fire = (seed: number, aim: boolean): { yaw: number; pitch: number } => {
      const r = makeRig(seed);
      r.input.aim = aim;
      r.input.fire = true;
      tick(r);
      const v = r.c.shots[0].vel;
      return { yaw: Math.atan2(-v.x, -v.z), pitch: Math.atan2(v.y, Math.hypot(v.x, v.z)) };
    };
    const errs: number[] = [];
    for (let seed = 1; seed <= 30; seed++) {
      const hip = fire(seed, false);
      const aimed = fire(seed, true);
      // (o virote já caiu um passo de gravidade quando o teste o lê: ~6e-4 rad no pitch)
      expect(aimed.yaw).toBeCloseTo(0, 9);
      expect(Math.abs(aimed.pitch)).toBeLessThan(1e-3);
      expect(Math.abs(hip.yaw)).toBeLessThanOrEqual(HIP_SPREAD + 1e-9);
      expect(Math.abs(hip.pitch)).toBeLessThanOrEqual(HIP_SPREAD + 1.1e-3);
      errs.push(Math.hypot(hip.yaw, hip.pitch));
      // a mesma semente dá o mesmo erro
      expect(fire(seed, false)).toEqual(hip);
    }
    expect(Math.max(...errs)).toBeGreaterThan(HIP_SPREAD * 0.5); // o erro existe...
    expect(HIP_SPREAD).toBeLessThan(0.05); // ...e é pequeno (menos de 3 graus)
    // e varia de semente pra semente
    expect(new Set(errs.map((e) => e.toFixed(6))).size).toBeGreaterThan(20);
  });

  it("parado mirando acerta mais que correndo sem mirar", () => {
    /** Tiros num bandido a 25 m que não sai do lugar nem morre; devolve quantos acertam em 12 sementes. */
    const hitsWith = (aim: boolean, run: boolean): number => {
      let hits = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const r = makeRig(seed);
        const t = put(r, "bandido", 0, -25);
        t.hp = t.maxHp = 1e9;
        r.ammo = 1e9;
        for (let i = 0; i < 30 * 120; i++) {
          // o alvo fica plantado e calmo: só mede a pontaria
          t.pos = v3(0, 0, -25);
          t.state = "idle";
          t.alerted = false;
          r.player.pos = v3(r.player.pos.x, 0, 0);
          aimAt(r, v3(0, t.pos.y + ACTOR.bandido.height * 0.5, -25));
          r.input.aim = aim;
          r.input.fire = true;
          r.input.moveX = run ? 1 : 0;
          r.player.pos.x = 0; // corre no lugar (a mira parte do mesmo ponto)
          stepBoth(r, WORLD_RULES);
        }
        hits += r.events.filter((e) => e.type === "hit").length;
      }
      return hits;
    };
    const standingAimed = hitsWith(true, false);
    const runningHip = hitsWith(false, true);
    expect(standingAimed).toBeGreaterThan(runningHip);
    // mirado e parado acerta (quase) tudo; a 25 m o erro de 2 graus perde uma boa parte
    const shots = 12 * Math.floor(30 / 0.75);
    expect(standingAimed / shots).toBeGreaterThan(0.95);
    expect(runningHip / shots).toBeLessThan(0.75);
  });

  /**
   * O bot só recua e atira, de frente pro alvo alertado a `start` m, até `secs` s. Devolve, por semente,
   * se o alvo caiu e se o besteiro apanhou.
   */
  const kite = (kind: "bandido" | "chefe", env: Env, start: number, secs = 60): { dead: boolean; hurt: boolean }[] =>
    [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => {
      const r = makeRig(seed);
      r.realHurt = true;
      const b = put(r, kind, 0, 0);
      b.alerted = true;
      b.state = "chase";
      r.player.pos = v3(0, 0, -start);
      for (let i = 0; i < secs * 120 && stateOf(b) !== "dead" && r.hurts.length === 0; i++) {
        aimAt(r, v3(b.pos.x, b.pos.y + ACTOR[kind].height * 0.5, b.pos.z));
        r.input.moveZ = -1; // de ré
        r.input.fire = true;
        stepBoth(r, env);
      }
      return { dead: stateOf(b) === "dead", hurt: r.hurts.length > 0 };
    });
  const cleanWins = (kind: "bandido" | "chefe", env: Env, start: number): number =>
    kite(kind, env, start).filter((k) => k.dead && !k.hurt).length;

  it("andar de ré atirando não vence o bandido sem levar dano (em várias sementes), e sem as regras de ré e recarga venceria", () => {
    for (const start of [5, 8, 11]) {
      expect(cleanWins("bandido", WORLD_RULES, start)).toBe(0);
      // a mesma conduta com as regras antigas de movimento vence sempre: o teste mede a regra
      expect(cleanWins("bandido", OPEN_FIELD, start)).toBe(8);
    }
  });

  it("o alcance da besta continua valendo: um bandido sozinho, visto de longe, ainda cai sem um arranhão", () => {
    expect(cleanWins("bandido", WORLD_RULES, 16)).toBeGreaterThan(0);
  });

  it("e não vence o chefe dos bandidos, nem de longe: em todas as sementes ele alcança e fere", () => {
    for (const start of [10, 20, 30]) {
      const runs = kite("chefe", WORLD_RULES, start);
      expect(runs.every((k) => k.hurt && !k.dead)).toBe(true);
    }
    // com as regras antigas o chefe nunca encostava: 20 s de recuo sem um arranhão
    expect(kite("chefe", OPEN_FIELD, 20, 20).every((k) => !k.hurt)).toBe(true);
  });
});

describe("bote de bandido e chefe", () => {
  it.each(["bandido", "chefe"] as const)("%s: com o alvo logo além do golpe, prepara um bote legível (≥ 0,4 s), avança e acerta quem ficou parado", (kind) => {
    const r = makeRig();
    const a = put(r, kind, 0, 0);
    a.alerted = true;
    a.state = "chase";
    const reach = ACTOR[kind].reach;
    r.player.pos = v3(0, 0, -(reach + 2));
    tick(r, 2);
    expect(a.state).toBe("windup");
    expect(a.blow).toBe("bote");
    expect(a.lunge).toBe(true);
    const w = r.events.find((e) => e.type === "windup");
    if (!w || w.type !== "windup") throw new Error("sem evento de preparo");
    expect(w.blow).toBe("bote");
    expect(w.dur).toBeGreaterThanOrEqual(0.4);
    // o preparo se lê: a pose sobe de 0 a 1
    const attacks: number[] = [];
    let guard = 0;
    while (stateOf(a) === "windup" && guard++ < 600) {
      tick(r);
      attacks.push(a.attack);
    }
    expect(attacks[Math.floor(attacks.length / 2)]).toBeGreaterThan(0.3);
    expect(attacks[Math.floor(attacks.length / 2)]).toBeLessThan(0.8);
    const z0 = a.pos.z;
    expect(a.state).toBe("strike");
    const swing = r.events.find((e) => e.type === "swing");
    if (!swing || swing.type !== "swing") throw new Error("sem golpe");
    expect(swing.blow).toBe("bote");
    guard = 0;
    while (stateOf(a) !== "recover" && guard++ < 600) tick(r);
    expect(z0 - a.pos.z).toBeGreaterThan(1.5); // avançou na investida
    expect(r.hurts).toEqual([ACTOR[kind].damage]);
    expect(a.lungeCd).toBeGreaterThan(0);
  });

  it("quem se afasta durante o preparo do bote não é pego, e o bote não sai de longe nem é repetido antes da espera", () => {
    const r = makeRig();
    const a = put(r, "bandido", 0, 0);
    a.alerted = true;
    a.state = "chase";
    r.player.pos = v3(0, 0, -4);
    let guard = 0;
    while (stateOf(a) !== "windup" && guard++ < 600) tick(r);
    expect(a.blow).toBe("bote");
    r.player.pos = v3(0, 0, -12); // longe demais pra uma investida de 5 m
    guard = 0;
    while (stateOf(a) !== "recover" && guard++ < 600) tick(r);
    expect(r.hurts).toHaveLength(0);
    // de longe (além do alcance do bote) ele só caminha
    const far = makeRig();
    const b = put(far, "bandido", 0, 0);
    b.alerted = true;
    b.state = "chase";
    far.player.pos = v3(0, 0, -9);
    tick(far, 30);
    expect(b.state).toBe("chase");
    expect(b.blow).toBeNull();
    // e só dá outro bote depois da espera
    const cd = makeRig();
    const c = put(cd, "bandido", 0, 0);
    c.alerted = true;
    c.state = "chase";
    cd.player.pos = v3(0, 0, -4);
    tick(cd, 12 * 120);
    const botes = cd.events.filter((e) => e.type === "windup" && e.blow === "bote").length;
    expect(botes).toBeGreaterThanOrEqual(1);
    expect(botes).toBeLessThanOrEqual(3); // 12 s com uma espera de 4 s e um golpe comum entre eles
  });
});

describe("esmagão do guardião", () => {
  const slamAt = (distance: number, leaveAt: number | null): { hurts: number; windupS: number } => {
    const r = makeRig();
    r.player.pos = v3(0, 0, -distance);
    const g = put(r, "guardiao", 0, 0, 0);
    g.alerted = true;
    g.swings = 2; // o próximo é o esmagão
    g.state = "windup";
    let t = 0;
    let swungAt = -1;
    for (let i = 0; i < 6 * 120 && stateOf(g) !== "recover"; i++) {
      if (leaveAt !== null && i === Math.round(leaveAt * 120)) r.player.pos = v3(0, 0, -(SLAM_R + 3));
      tick(r);
      t = (i + 1) / 120;
      if (swungAt < 0 && count(r, "swing") > 0) swungAt = t;
    }
    return { hurts: r.hurts.length, windupS: swungAt };
  };

  it("o esmagão tem preparo próprio de 1,6 s (o golpe comum, 1,0 s), e o estado diz o tipo e o raio", () => {
    expect(SLAM_WINDUP).toBe(1.6);
    expect(SLAM_WINDUP).toBeGreaterThan(ACTOR.guardiao.windup);
    const r = makeRig();
    r.player.pos = v3(0, 0, -3);
    const g = put(r, "guardiao", 0, 0, 0);
    g.alerted = true;
    g.state = "chase";
    g.swings = 2;
    tick(r, 2);
    expect(g.state).toBe("windup");
    expect(g.blow).toBe("esmagao");
    expect(g.blowR).toBe(SLAM_R);
    const w = r.events.find((e) => e.type === "windup");
    expect(w).toMatchObject({ type: "windup", kind: "guardiao", blow: "esmagao", r: SLAM_R, dur: 1.6 });
    let guard = 0;
    while (stateOf(g) === "windup" && guard++ < 1000) tick(r);
    expect(r.events.find((e) => e.type === "swing")).toMatchObject({ type: "swing", blow: "esmagao", r: SLAM_R });
    expect(g.blow).toBe("esmagao"); // ainda no golpe
    // o golpe comum: 1,0 s e raio 0
    const q = makeRig();
    q.player.pos = v3(0, 0, -2.5);
    const h = put(q, "guardiao", 0, 0, 0);
    h.alerted = true;
    h.state = "chase";
    h.swings = 0;
    tick(q, 2);
    expect(h.blow).toBe("golpe");
    expect(h.blowR).toBe(0);
    expect(q.events.find((e) => e.type === "windup")).toMatchObject({ blow: "golpe", r: 0, dur: ACTOR.guardiao.windup });
    // fora do golpe não há aviso
    tick(q, 3 * 120);
    expect(q.c.actors[0].state === "windup" || q.c.actors[0].state === "strike" || q.c.actors[0].blow === null).toBe(true);
  });

  it("a 4 m: quem sai do raio durante o preparo de 1,6 s não leva dano; quem fica leva", () => {
    const stay = slamAt(4, null);
    expect(stay.hurts).toBe(1);
    expect(stay.windupS).toBeGreaterThan(1.55);
    expect(stay.windupS).toBeLessThan(1.7);
    expect(slamAt(4, 1.0).hurts).toBe(0); // saiu aos 1,0 s (dá tempo: o golpe comum não daria)
    expect(slamAt(4, 1.4).hurts).toBe(0);
  });
});

describe("flecha do arqueiro adianta o movimento do alvo", () => {
  /** Dispara uma flecha com o alvo parado a 20 m e então correndo a `vx` m/s; devolve o x em que ela cruza o alvo. */
  const crossX = (vx: number): number => {
    const r = makeRig(9);
    const a = put(r, "arqueiro", 0, 0, 0);
    a.alerted = true;
    a.state = "aim"; // já mirando
    r.player.pos = v3(0, 0, -20);
    // a mira trava parada no alvo; só no último instante ele sai correndo
    while (a.t < ACTOR.arqueiro.windup - 3 * DT) tick(r);
    r.player.vel = v3(vx, 0, 0);
    let guard = 0;
    while (r.c.arrows.length === 0 && guard++ < 20) tick(r);
    const ar = r.c.arrows[0];
    if (!ar) throw new Error("sem flecha");
    const dz = ar.pos.z - -20;
    return ar.pos.x + ar.vel.x * (dz / Math.abs(ar.vel.z));
  };

  it("parado, a flecha vai no corpo; correndo de lado, vai à frente (meio caminho do que ele andaria)", () => {
    expect(Math.abs(crossX(0))).toBeLessThan(0.3);
    const run = 6;
    const lead = crossX(run);
    // 0,5 × 6 m/s × ~0,5 s de voo ≈ 1,5 m, do lado pra onde ele corre
    expect(lead).toBeGreaterThan(1.1);
    expect(lead).toBeLessThan(2.0);
    expect(crossX(-run)).toBeLessThan(-1.1);
  });
});

describe("quem desiste da caça fica invulnerável e se cura até chegar em casa", () => {
  /** Um bandido ferido (hp 20) já além da coleira, em fuga pra casa. */
  const leashed = (): { r: Rig; a: Actor } => {
    const r = makeRig();
    const a = put(r, "bandido", 0, 0, 0);
    a.state = "chase";
    a.alerted = true;
    a.pos.z = -75; // passou da coleira (70 m do lar)
    a.hp = 20;
    r.player.pos = v3(0, 0, -100);
    return { r, a };
  };

  it("ao desistir, vira 'returning': o virote passa, o dano some, e a vida sobe até a cheia em casa", () => {
    const { r, a } = leashed();
    tick(r, 2);
    expect(a.returning).toBe(true);
    expect(a.state).toBe("wander");
    const hp0 = a.hp;
    // um virote bem no peito não faz nada (e não vira evento de acerto)
    bolt(r, a.pos.x, ACTOR.bandido.height * 0.5, a.pos.z + 3, 12);
    tick(r, 20);
    expect(count(r, "hit")).toBe(0);
    expect(a.hp).toBeGreaterThanOrEqual(hp0);
    expect(a.state).not.toBe("dead");
    // enquanto volta, só sobe
    let last = a.hp;
    for (let i = 0; i < 200; i++) {
      tick(r, 12);
      expect(a.hp).toBeGreaterThanOrEqual(last);
      last = a.hp;
      if (!a.returning) break;
    }
    // em casa: vida cheia e pode ser ferido de novo
    tick(r, 60 * 120);
    expect(a.returning).toBe(false);
    expect(a.hp).toBe(a.maxHp);
    expect(Math.hypot(a.pos.x - a.home.x, a.pos.z - a.home.z)).toBeLessThan(13);
    r.player.pos = v3(a.pos.x, 0, a.pos.z - 10);
    bolt(r, a.pos.x, ACTOR.bandido.height * 0.5, a.pos.z + 3, 12);
    tick(r, 20);
    expect(a.hp).toBe(a.maxHp - 12);
  });

  it("quem volta pra casa ignora o besteiro e não é arrastado pelo alerta do bando", () => {
    const { r, a } = leashed();
    const mate = put(r, "bandido", 0, -76, 0);
    tick(r, 2);
    expect(a.returning).toBe(true);
    // o companheiro apanha: o alerta não acorda quem está voltando
    mate.hp = 60;
    bolt(r, mate.pos.x, 0.9, mate.pos.z + 3, 1);
    tick(r, 30);
    expect(mate.alerted).toBe(true);
    expect(a.state).toBe("wander");
    expect(a.returning).toBe(true);
    // e passando bem perto do besteiro ele não vira a caçar
    r.player.pos = v3(a.pos.x, 0, a.pos.z - 4);
    tick(r, 60);
    expect(a.state).toBe("wander");
  });

  it("atirar de além da coleira num bandido que vai e volta não o mata: ele cura de graça enquanto o besteiro gasta virote", () => {
    const r = makeRig(4);
    const a = put(r, "bandido", 0, 0, 0);
    a.state = "chase";
    a.alerted = true;
    a.pos.z = -68;
    a.hp = 30;
    r.player.pos = v3(0, 0, -95);
    r.ammo = 200;
    for (let i = 0; i < 90 * 120; i++) {
      aimAt(r, v3(a.pos.x, a.pos.y + 0.9, a.pos.z));
      r.input.aim = true;
      r.input.fire = true;
      tick(r);
      if (stateOf(a) === "dead") break;
    }
    expect(a.state).not.toBe("dead");
    expect(a.returning || a.hp > 30).toBe(true);
  });
});

describe("lobo que espreita", () => {
  const ang = (ax: number, az: number, bx: number, bz: number): number => Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz));

  it("anda de viés até o bote (0,3 a 0,5 rad da linha até o besteiro), o corpo no rumo em que anda, e chega", () => {
    for (const seed of [1, 2]) {
      const r = makeRig(seed);
      const w = put(r, "lobo", 0, -28);
      w.alerted = true;
      const seen: number[] = [];
      let reached = -1;
      for (let i = 0; i < 12 * 120 && reached < 0; i++) {
        const ox = w.pos.x;
        const oz = w.pos.z;
        tick(r);
        const d = Math.hypot(w.pos.x - r.player.pos.x, w.pos.z - r.player.pos.z);
        if (w.state === "windup") reached = i;
        else if (d > 8 && d < WOLF_RUSH_FAR - 2 && i > 100) {
          const mx = w.pos.x - ox;
          const mz = w.pos.z - oz;
          const off = ang(mx, mz, r.player.pos.x - w.pos.x, r.player.pos.z - w.pos.z);
          seen.push(off);
          // o corpo aponta pra onde anda (não pro jogador: senão é um caranguejo)
          const heading = Math.atan2(-mx, -mz);
          expect(Math.abs(Math.atan2(Math.sin(heading - w.yaw), Math.cos(heading - w.yaw)))).toBeLessThan(0.15);
        }
      }
      expect(seen.length).toBeGreaterThan(60);
      for (const off of seen) {
        expect(off).toBeGreaterThan(0.3);
        expect(off).toBeLessThan(0.5);
      }
      expect(reached).toBeGreaterThan(0);
      expect(reached / 120).toBeLessThan(5); // o viés atrasa a chegada, mas pouco
    }
  });

  it("de longe (mais de WOLF_RUSH_FAR) o lobo alertado corre reto no bote: não espreita de viés", () => {
    const r = makeRig(5);
    const w = put(r, "lobo", 0, -34);
    w.alerted = true;
    const offs: number[] = [];
    for (let i = 0; i < 90 && Math.hypot(w.pos.x, w.pos.z) > WOLF_RUSH_FAR + 2; i++) {
      const ox = w.pos.x;
      const oz = w.pos.z;
      tick(r);
      if (i > 20) offs.push(ang(w.pos.x - ox, w.pos.z - oz, r.player.pos.x - w.pos.x, r.player.pos.z - w.pos.z));
    }
    expect(offs.length).toBeGreaterThan(10);
    for (const off of offs) expect(off).toBeLessThan(0.05);
  });

  it("de perto o viés fecha: ao armar o bote o lobo está de frente pro besteiro", () => {
    const r = makeRig(3);
    const w = put(r, "lobo", 0, -9);
    w.alerted = true;
    for (let i = 0; i < 6 * 120 && w.state !== "windup"; i++) tick(r);
    expect(w.state).toBe("windup");
    const want = Math.atan2(-(r.player.pos.x - w.pos.x), -(r.player.pos.z - w.pos.z));
    expect(Math.abs(Math.atan2(Math.sin(want - w.yaw), Math.cos(want - w.yaw)))).toBeLessThan(0.6);
  });

  it("o lado da espiral depende da semente do lobo, e a espiral fecha junto do bote", () => {
    const r = makeRig(1);
    const a = put(r, "lobo", 0, -20);
    const b = put(r, "lobo", 5, -20);
    a.seed = 0;
    b.seed = 1;
    expect(flankTurn(a, 20)).toBe(1);
    expect(flankTurn(b, 20)).toBe(-1);
    expect(flankTurn(a, ACTOR.lobo.reach + 1.2)).toBe(0);
    expect(flankTurn(a, ACTOR.lobo.reach + 2.2)).toBeCloseTo(0.5);
  });
});

describe("matilhas", () => {
  it("packs em clareira: o centro de seis das sete matilhas é chão aberto, com mata a menos de 30 m (o lobo se vê antes de chegar)", () => {
    const around = (x: number, z: number, r: number): number => {
      let sum = forestAt(x, z);
      for (let k = 0; k < 8; k++) sum += forestAt(x + Math.cos(k * 0.785) * r, z + Math.sin(k * 0.785) * r);
      return sum / 9;
    };
    expect(PACKS.length).toBe(7);
    // seis das sete: a da mata do norte fica no miolo (não há clareira a menos de 30 m dali)
    const open = PACKS.filter(([x, z]) => around(x, z, 10) < 0.25);
    expect(open.length).toBe(6);
    for (const [x, z] of open) expect(around(x, z, 28), `${x},${z} orla`).toBeGreaterThan(0.3);
  });
});

describe("o uivo: a matilha que passa a caçar de longe", () => {
  const HOWL = (r: Rig): CombatEvent[] => r.events.filter((e) => e.type === "howl");
  /** Uma matilha de 3 lobos no mesmo lar, em (0, 0), olhando pro besteiro, que fica a `dist` m na frente (-z). */
  const pack = (dist: number): { r: Rig; wolves: Actor[] } => {
    const r = makeRig();
    const wolves = [0, 1, 2].map((i) => {
      const w = put(r, "lobo", i * 1.5, 0, 0);
      w.home = { x: 0, z: 0 };
      return w;
    });
    r.player.pos = v3(0, 0, -dist);
    return { r, wolves };
  };

  it("a matilha repara no besteiro a 26 m (mais que HOWL_MIN_DIST): sai UM uivo, da posição do lobo, e todos caçam", () => {
    const { r, wolves } = pack(26);
    tick(r, 120);
    expect(wolves.every((w) => w.state !== "idle" && w.state !== "wander")).toBe(true);
    expect(HOWL(r)).toHaveLength(1);
    const e = HOWL(r)[0];
    if (e.type !== "howl") throw new Error("sem uivo");
    expect(Math.hypot(e.pos.x - 0.75, e.pos.z)).toBeLessThan(5);
    tick(r, 600); // a caça segue e o uivo não repete
    expect(HOWL(r)).toHaveLength(1);
  });

  it("quando o lobo já estava perto (a 12 m, dentro de HOWL_MIN_DIST) a caça começa sem uivo, com UM rosnado", () => {
    expect(HOWL_MIN_DIST).toBe(18);
    const { r, wolves } = pack(12);
    tick(r, 120);
    expect(wolves.some((w) => w.state === "chase" || w.state === "windup" || w.state === "strike" || w.state === "recover")).toBe(true);
    expect(HOWL(r)).toHaveLength(0);
    const growls = r.events.filter((e) => e.type === "growl");
    expect(growls).toHaveLength(1);
    const g = growls[0];
    if (g.type !== "growl") throw new Error("sem rosnado");
    expect(Math.hypot(g.pos.x - 0.75, g.pos.z)).toBeLessThan(5);
    tick(r, 600); // a caça segue e o rosnado não repete
    expect(r.events.filter((e) => e.type === "growl")).toHaveLength(1);
  });

  it("caça de longe uiva e não rosna: é um aviso ou o outro, nunca os dois", () => {
    const { r } = pack(26);
    tick(r, 600);
    expect(HOWL(r)).toHaveLength(1);
    expect(r.events.filter((e) => e.type === "growl")).toHaveLength(0);
  });

  it("uma vez por perseguição: depois que a matilha desiste e volta a caçar, uiva de novo; no meio da caça, não", () => {
    const { r, wolves } = pack(26);
    tick(r, 60);
    expect(HOWL(r)).toHaveLength(1);
    // um lobo fica calmo no meio da caça e repara de novo: a matilha já caça, sem uivo novo
    wolves[0].state = "idle";
    wolves[0].t = 0;
    tick(r, 30);
    expect(HOWL(r)).toHaveLength(1);
    // a matilha toda se acalma (desistiu): a próxima caça uiva de novo
    for (const w of wolves) {
      w.state = "idle";
      w.alerted = false;
      w.t = 0;
    }
    r.player.pos = v3(0, 0, -26);
    r.player.hp = 100;
    tick(r, 120);
    expect(HOWL(r)).toHaveLength(2);
  });

  it("o lobo que apanha de um virote de longe (a 25 m) é a transição que uiva, uma vez", () => {
    const { r } = pack(25);
    for (const w of r.c.actors) w.yaw = Math.PI; // de costas: não reparam sozinhos
    r.player.yaw = 0;
    r.input.yaw = 0;
    // um virote que acerta o primeiro lobo
    const target = r.c.actors[0];
    r.c.shots.push({ pos: v3(target.pos.x, 0.6, target.pos.z - 2), vel: v3(0, 0, 30), ttl: 3, stuck: false, dmg: 1, focus: false });
    tick(r, 60);
    expect(HOWL(r)).toHaveLength(1);
  });
});
