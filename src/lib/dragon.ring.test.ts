import { describe, expect, it } from "vitest";
import { createDragon, ringClearance, swoopTellSeconds, type Dragon, type DragonMode } from "./dragon";
import { createGame, step } from "./game";
import { NO_INPUT } from "./player";
import { T } from "./tuning";
import { v3 } from "./vec";
import { LINTEL_H, peakRing, PORTAL_H } from "./world/peakRing";

const DT = 1 / 120;

/** Se um ponto (coordenadas do duelo, y acima do chão do cume) está dentro da pedra ou do lintel. */
function insideStone(x: number, y: number, z: number): string | null {
  const ring = peakRing();
  const wx = x + ring.cx;
  const wz = z + ring.cz;
  const local = (cx: number, cz: number, yaw: number): { lx: number; lz: number } => {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const dx = wx - cx;
    const dz = wz - cz;
    return { lx: dx * c - dz * s, lz: dx * s + dz * c };
  };
  for (const [i, st] of ring.stones.entries()) {
    const { lx, lz } = local(st.x, st.z, st.yaw);
    if (Math.abs(lx) <= st.w / 2 && Math.abs(lz) <= st.d / 2 && y < st.h) return `pedra ${i} (topo ${st.h.toFixed(1)} m)`;
  }
  const li = ring.lintel;
  const { lx, lz } = local(li.x, li.z, li.yaw);
  const base = li.y - ring.floor;
  if (Math.abs(lx) <= li.len / 2 && Math.abs(lz) <= li.d / 2 && y >= base && y < base + li.thick) return "lintel";
  return null;
}

type Pass = { hit: { t: number; dmg: number } | null; clash: string | null; peakR: number; maxVy: number; playerR: number };

/** O jogador corre de lado (`side`) e esquiva `dashAfter` s depois do fim do aviso (null = não esquiva). */
type Move = { side: -1 | 0 | 1; dashAfter: number | null };

/** Um rasante com o jogador parado em (px, pz): devolve o primeiro golpe e se algum ponto da espinha entrou numa pedra. */
function swoopAt(level: number, seed: number, px: number, pz: number, move: Move = { side: 0, dashAfter: null }): Pass {
  const s = createGame(seed);
  s.dragon = createDragon(level);
  s.player.hp = Infinity;
  s.player.pos.x = px;
  s.player.pos.z = pz;
  const head = s.dragon.spine[0];
  s.dragon.mode = "swoopTell";
  s.dragon.t = 0;
  s.dragon.anchor = v3(head.x, head.y + 4, head.z);
  const out: Pass = { hit: null, clash: null, peakR: 0, maxVy: 0, playerR: 0 };
  const d: Dragon = s.dragon;
  const total = swoopTellSeconds(d) + 6;
  let left = false;
  let prevY = d.spine[0].y;
  const tell = swoopTellSeconds(d);
  for (let t = 0; t < total; t += DT) {
    const wasSwoop = (s.dragon.mode as DragonMode) === "swoop";
    const dash = move.dashAfter !== null && t >= tell + move.dashAfter && t < tell + move.dashAfter + DT;
    step(s, { ...NO_INPUT, yaw: Math.atan2(-px, -pz), moveX: move.side, dash }, DT);
    const hurt = s.events.find((e) => e.type === "hurt");
    // só o golpe do rasante conta pro dano (o que vem depois já é outro ataque, de outro estado)
    if (wasSwoop && hurt && !out.hit && hurt.type === "hurt") out.hit = { t, dmg: hurt.dmg };
    s.events.length = 0;
    // a subida é suave (o estalo da descida no começo do voo, 0,1 s depois do aviso, é anterior e não conta)
    if ((s.dragon.mode as DragonMode) === "swoop" && t > tell + 0.1) out.maxVy = Math.max(out.maxVy, Math.abs(s.dragon.spine[0].y - prevY) / DT);
    prevY = s.dragon.spine[0].y;
    if (wasSwoop) out.playerR = Math.max(out.playerR, Math.hypot(s.player.pos.x, s.player.pos.z));
    for (const v of s.dragon.spine) {
      out.peakR = Math.max(out.peakR, Math.hypot(v.x, v.z));
      const c = insideStone(v.x, v.y, v.z);
      if (c && !out.clash) out.clash = `${c} em (${v.x.toFixed(1)}, ${v.y.toFixed(1)}, ${v.z.toFixed(1)}) t=${t.toFixed(2)}`;
    }
    if ((s.dragon.mode as DragonMode) !== "swoop" && (s.dragon.mode as DragonMode) !== "swoopTell") left = true;
    if (left && t > swoopTellSeconds(d) + 4) break;
  }
  return out;
}

/** O jogador em: centro, 0,7 R e na borda (a regra o segura em `T.arenaR`), em rumos variados. */
const SPOTS: ReadonlyArray<readonly [number, number]> = (() => {
  const pts: Array<[number, number]> = [[0, 0]];
  for (const a of [0, 1.1, 2.3, 3.9, 5.2]) {
    pts.push([Math.cos(a) * 0.7 * T.arenaR, Math.sin(a) * 0.7 * T.arenaR]);
    pts.push([Math.cos(a) * (T.arenaR - 0.5), Math.sin(a) * (T.arenaR - 0.5)]);
  }
  return pts;
})();

describe("o rasante não atravessa os menires do cume", () => {
  it("a altura mínima é 0 dentro da arena, sobe só depois do raio e passa do lintel mais o corpo", () => {
    expect(ringClearance(0)).toBe(0);
    expect(ringClearance(T.arenaR)).toBe(0);
    expect(ringClearance(T.arenaR + 100)).toBe(T.ringClearY);
    expect(ringClearance(T.arenaR + 0.25)).toBeGreaterThan(0);
    // acima do topo do lintel mais o raio do corpo mais grosso (`spineRadius` máx. 1,5 m)
    expect(T.ringClearY).toBeGreaterThan(PORTAL_H + LINTEL_H + 1.5);
    // a rampa termina antes da face de dentro da pedra mais próxima
    const inner = Math.min(...peakRing().stones.map((st) => Math.hypot(st.x - peakRing().cx, st.z - peakRing().cz) - st.d / 2));
    expect(ringClearance(inner)).toBe(T.ringClearY);
  });

  it("em rasantes semeados (várias rodadas, jogador no centro, a 0,7 R e na borda) nenhum ponto da espinha cai dentro de uma pedra", () => {
    let passes = 0;
    let farthest = 0;
    for (const level of [1, 5, 9]) {
      for (const seed of [1, 2, 3]) {
        for (const [px, pz] of SPOTS) {
          const r = swoopAt(level, seed, px, pz);
          passes++;
          farthest = Math.max(farthest, r.peakR);
          expect(r.clash, `rodada ${level} semente ${seed} jogador (${px.toFixed(1)}, ${pz.toFixed(1)})`).toBeNull();
        }
      }
    }
    expect(passes).toBe(3 * 3 * SPOTS.length);
    // o teste só vale se o rasante realmente chega ao anel: sem a rampa ele passaria do raio das pedras
    expect(farthest).toBeGreaterThan(T.arenaR);
  }, 60000);

  it("com o jogador no centro (longe do anel) a cabeça sobe sem estalo; perto do anel a subida é a de uma vez só, depois do golpe", () => {
    const saved = T.ringClearY;
    for (const level of [1, 9]) {
      const com = swoopAt(level, 3, 0, 0).maxVy;
      Object.assign(T, { ringClearY: 0 });
      let sem: number;
      try {
        sem = swoopAt(level, 3, 0, 0).maxVy;
      } finally {
        Object.assign(T, { ringClearY: saved });
      }
      expect(com, `rodada ${level}`).toBeLessThanOrEqual(Math.max(sem, 60));
    }
  });

  it("sem a subida o mesmo teste pega o atravessamento (a trava não é decorativa)", () => {
    const saved = T.ringClearY;
    Object.assign(T, { ringClearY: 0 });
    try {
      let clashes = 0;
      for (const [px, pz] of SPOTS) if (swoopAt(5, 1, px, pz).clash) clashes++;
      expect(clashes).toBeGreaterThan(0);
    } finally {
      Object.assign(T, { ringClearY: saved });
    }
  });

  it("o dano dentro da arena não muda: mesmo golpe, no mesmo instante, com e sem a subida (parado, correndo de lado e esquivando)", () => {
    const saved = T.ringClearY;
    const moves: Move[] = [
      { side: 0, dashAfter: null },
      { side: 1, dashAfter: null },
      { side: -1, dashAfter: null },
      { side: 1, dashAfter: 0.15 },
      { side: -1, dashAfter: 0.3 },
      { side: 1, dashAfter: 0.55 },
      { side: 0, dashAfter: 0.05 },
    ];
    let hits = 0;
    let total = 0;
    let rimLost = 0;
    for (const level of [1, 5, 9]) {
      for (const seed of [1]) {
        for (const [px, pz] of SPOTS) {
          for (const move of moves) {
            const whole = swoopAt(level, seed, px, pz, move);
            Object.assign(T, { ringClearY: 0 });
            let plain: Pass;
            try {
              plain = swoopAt(level, seed, px, pz, move);
            } finally {
              Object.assign(T, { ringClearY: saved });
            }
            total++;
            if (plain.hit) hits++;
            const why = `rodada ${level} semente ${seed} jogador (${px.toFixed(1)}, ${pz.toFixed(1)}) ${JSON.stringify(move)}`;
            if (whole.playerR < T.arenaR - 3) {
              expect(whole.hit, why).toEqual(plain.hit);
            } else {
              // colado na borda, com o dragão passando por fora do anel: a subida só pode TIRAR um golpe (o que vinha do outro lado das pedras), nunca criar um
              if (whole.hit) expect(whole.hit, why).toEqual(plain.hit);
              else if (plain.hit) rimLost++;
            }
          }
        }
      }
    }
    // o teste só diz algo se há golpes e esquivas nele, e quase nenhum golpe se perde na borda
    expect(hits).toBeGreaterThan(total * 0.2);
    expect(hits).toBeLessThan(total);
    expect(rimLost).toBeLessThanOrEqual(Math.ceil(total * 0.15));
  }, 60000);
});
