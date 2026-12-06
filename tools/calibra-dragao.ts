// Calibra a curva do dragão por busca: `npx vite-node tools/calibra-dragao.ts [minutos]` (padrão 30).
// Grade sobre os números de `src/lib/tuning.ts`; cada ponto é jogado pelos três bots e julgado pelas MESMAS travas de
// `src/lib/lineage.test.ts` (número de travas violadas, depois a soma das distâncias). Poda com 8 sementes, confirma
// com 16 nas finalistas e mede o lento × mediano (64 sementes, rodadas 7 a 9) nas que fecharem. Processos em paralelo.
import { spawn } from "node:child_process";
import { cpus } from "node:os";
import { MEDIAN_BOT, PERFECT_BOT, SLOW_BOT, type BotSkill } from "../src/lib/bot";
import { createDragon, haste, strongestBlow } from "../src/lib/dragon";
import { botDuel, loadoutAt, mainOnlyLoad, measureLineage, measureLoad, measureRound, valleyXp, type RoundStats } from "../src/lib/duelBot";
import { createOverworld } from "../src/lib/overworld";
import { T } from "../src/lib/tuning";

type Knobs = { fireDamage: number; roundDamage: number; roundHp: number; maxFireHaste: number; roundTell: number; roundHaste: number; swoopDamage: number; fireLead: number; holdMax: number; holdRamp: number };
type Report = {
  knobs: Knobs;
  seeds: number;
  P: RoundStats[];
  M: RoundStats[];
  S: RoundStats[];
  mainP: RoundStats;
  mainM: RoundStats;
  mainS: RoundStats;
  maxHitRatio: number[]; // por rodada, o maior golpe do mediano / vida máxima (sementes 1 a 6)
  analyticBlow: number[]; // por rodada, o maior golpe possível / vida máxima
  lifeGrowth: number;
  hasteMax: number;
  /** Dano médio do duelo do mediano nas rodadas 1 a 3 (sementes 1 a 4), o `dragonDamage()` de `economy.test.ts`. */
  dd: number;
  sens?: { median: number; slow: number; /** por rodada 8 e 9 (64 sementes): vitórias do mediano que reage à partida e do que esquiva por contagem */ snap: number[]; count: number[] };
};
type Verdict = { violations: string[]; distance: number };

const ROUNDS = 9;
const DD_MIN = 322;
/** 4 de 16 em 64 sementes: quanto a mais o contador tem de perder por rodada (8 e 9). */
const COUNT_GOAL_64 = 16;
const BOTS: Record<"P" | "M" | "S", BotSkill> = { P: PERFECT_BOT, M: MEDIAN_BOT, S: SLOW_BOT };
const BASE_XP = (): number => valleyXp(createOverworld().combat.actors.map((a) => a.kind));

/** Joga um ponto da grade (processo filho). */
function evaluate(knobs: Knobs, seedCount: number, sens: boolean): Report {
  Object.assign(T, knobs);
  const seeds = Array.from({ length: seedCount }, (_, i) => i + 1);
  const baseXp = BASE_XP();
  const P = measureLineage(ROUNDS, seeds, baseXp, PERFECT_BOT);
  const M = measureLineage(ROUNDS, seeds, baseXp, MEDIAN_BOT);
  const S = measureLineage(ROUNDS, seeds, baseXp, SLOW_BOT);
  const main = mainOnlyLoad();
  const analyticBlow: number[] = [];
  const maxHitRatio: number[] = [];
  for (let r = 1; r <= ROUNDS; r++) {
    const load = loadoutAt(r, baseXp);
    analyticBlow.push(Math.round(strongestBlow(createDragon(r)) * load.dmgTaken) / load.stats.maxHp);
    const withDeaths = loadoutAt(r, baseXp, { deaths: Math.round(M[r - 1].deathsBefore) });
    let worst = 0;
    for (const seed of seeds.slice(0, 6)) worst = Math.max(worst, botDuel(r, seed, withDeaths, MEDIAN_BOT).maxHit);
    maxHitRatio.push(worst / withDeaths.stats.maxHp);
  }
  const report: Report = {
    knobs,
    seeds: seedCount,
    P,
    M,
    S,
    mainP: measureLoad(1, seeds, main, PERFECT_BOT),
    mainM: measureLoad(1, seeds, main, MEDIAN_BOT),
    mainS: measureLoad(1, seeds, main, SLOW_BOT),
    maxHitRatio,
    analyticBlow,
    lifeGrowth: createDragon(ROUNDS).maxHp / createDragon(1).maxHp,
    hasteMax: haste(createDragon(ROUNDS)),
    dd: [1, 2, 3].reduce((a, round) => a + [1, 2, 3, 4].reduce((b, seed) => b + botDuel(round, seed, loadoutAt(round, baseXp), MEDIAN_BOT).damage, 0) / 4, 0),
  };
  if (sens) {
    const many = Array.from({ length: 64 }, (_, i) => i + 1);
    let median = 0;
    let slow = 0;
    for (const round of [7, 8, 9]) {
      median += measureRound(round, many, baseXp, MEDIAN_BOT).wins;
      slow += measureRound(round, many, baseXp, SLOW_BOT).wins;
    }
    // o mediano que esquiva por contagem (um toque 0,2 s depois do aviso) contra o que reage à partida (A2 de `lineage.hold.test.ts`)
    const snap: number[] = [];
    const count: number[] = [];
    for (const round of [8, 9]) {
      snap.push(measureRound(round, many, baseXp, MEDIAN_BOT).wins);
      count.push(measureRound(round, many, baseXp, MEDIAN_BOT, 0, { countAfter: 0.2 }).wins);
    }
    report.sens = { median, slow, snap, count };
  }
  return report;
}

/** As travas de `lineage.test.ts`, em escala de `seeds` (os limites de 16 sementes viram proporção). */
function judge(r: Report): Verdict {
  const f = r.seeds / 16;
  const up = (n: number): number => Math.ceil(n * f); // limite que não pode ficar abaixo do ruído
  const v: string[] = [];
  let dist = 0;
  const fail = (msg: string, excess: number): void => {
    v.push(msg);
    dist += Math.max(0, excess);
  };
  const w = (rows: RoundStats[]): number[] => rows.map((m) => m.wins);
  r.P.forEach((m, i) => m.wins < r.seeds && fail(`perfeito r${i + 1} ${m.wins}/${r.seeds}`, (r.seeds - m.wins) / f));
  if (r.M[0].wins < up(14)) fail(`mediano r1 ${r.M[0].wins}`, (up(14) - r.M[0].wins) / f);
  if (r.M[0].seconds < 30) fail(`mediano r1 ${r.M[0].seconds.toFixed(0)}s`, (30 - r.M[0].seconds) / 10);
  if (r.M[0].lifeLost < 0.25) fail(`mediano r1 vida perdida ${(r.M[0].lifeLost * 100).toFixed(0)}%`, (0.25 - r.M[0].lifeLost) * 10);
  if (r.S[0].wins < up(12)) fail(`lento r1 ${r.S[0].wins}`, (up(12) - r.S[0].wins) / f);
  const wm = w(r.M);
  const ws = w(r.S);
  for (let i = 1; i < ROUNDS; i++) {
    if (wm[i] - wm[i - 1] > 1) fail(`mediano sobe r${i + 1} (${wm[i - 1]}→${wm[i]})`, (wm[i] - wm[i - 1] - 1) / f);
    if (wm[i - 1] - wm[i] > up(6)) fail(`mediano cai demais r${i + 1}`, (wm[i - 1] - wm[i] - up(6)) / f);
    if (ws[i] - ws[i - 1] > 2) fail(`lento sobe r${i + 1} (${ws[i - 1]}→${ws[i]})`, (ws[i] - ws[i - 1] - 2) / f);
    if (ws[i - 1] - ws[i] > up(6)) fail(`lento cai demais r${i + 1}`, (ws[i - 1] - ws[i] - up(6)) / f);
  }
  if (ws[ROUNDS - 1] < up(2)) fail(`lento r9 ${ws[ROUNDS - 1]}`, (up(2) - ws[ROUNDS - 1]) / f);
  for (const [name, rows] of [["perfeito", r.P], ["mediano", r.M], ["lento", r.S]] as const) {
    rows.forEach((m, i) => m.longestWin > 150 && fail(`${name} r${i + 1} luta de ${m.longestWin.toFixed(0)}s`, (m.longestWin - 150) / 10));
  }
  if (r.mainP.wins < r.seeds) fail(`só missão principal: perfeito ${r.mainP.wins}`, (r.seeds - r.mainP.wins) / f);
  if (r.mainM.wins < Math.floor(8 * f)) fail(`só missão principal: mediano ${r.mainM.wins} (< 8)`, (Math.floor(8 * f) - r.mainM.wins) / f);
  if (r.mainM.wins > up(13)) fail(`só missão principal: mediano ${r.mainM.wins} (> 13)`, (r.mainM.wins - up(13)) / f);
  for (const [n, m] of [["perfeito", r.mainP], ["mediano", r.mainM], ["lento", r.mainS]] as const) {
    if (m.longestWin > 110) fail(`só missão principal: ${n} vitória de ${m.longestWin.toFixed(0)}s (> 110)`, (m.longestWin - 110) / 10);
  }
  if (r.mainM.wins >= r.M[0].wins) fail("só missão principal não é mais difícil que o vale fechado", r.mainM.wins - r.M[0].wins + 1);
  if (r.mainM.seconds <= r.M[0].seconds) fail("só missão principal não dura mais", (r.M[0].seconds - r.mainM.seconds) / 10 + 0.1);
  r.analyticBlow.forEach((b, i) => {
    const cap = i + 1 <= 2 ? 0.4 : 0.6;
    if (b > cap) fail(`golpe máximo r${i + 1} ${(b * 100).toFixed(0)}%`, (b - cap) * 10);
  });
  r.maxHitRatio.forEach((b, i) => {
    const cap = i + 1 <= 2 ? 0.4 : 0.6;
    if (b > cap) fail(`golpe visto r${i + 1} ${(b * 100).toFixed(0)}%`, (b - cap) * 10);
  });
  // economia (`economy.test.ts`): o dano do dragão nas rodadas 1 a 3 sustenta as poções que o modelo compra (medido: 335 passa, 296 não)
  if (r.dd < DD_MIN) fail(`dano do duelo nas rodadas 1 a 3 ${r.dd.toFixed(0)} (< ${DD_MIN}): a economia de poções não fecha`, (DD_MIN - r.dd) / 20);
  if (r.lifeGrowth >= r.hasteMax) fail("a vida cresce mais que a pressa", r.lifeGrowth - r.hasteMax);
  // desenho (cabeçalho do teste): rodada 9 do mediano entre 1 e 8; entra só na distância
  if (wm[ROUNDS - 1] > up(8)) dist += (wm[ROUNDS - 1] - up(8)) / f / 10;
  // objetivo da rodada 14: quem esquiva por contagem perde ao menos 4 de 16 duelos a mais, em cada uma das rodadas 8 e 9
  if (r.sens) {
    r.sens.snap.forEach((w, i) => {
      const gap = w - r.sens!.count[i];
      if (gap < COUNT_GOAL_64) fail(`contador r${8 + i}: perde só ${gap} a mais de 64 (meta ${COUNT_GOAL_64})`, (COUNT_GOAL_64 - gap) / 4);
    });
  }
  if (r.sens && r.sens.slow > r.sens.median - 8) fail(`lento × mediano: ${r.sens.slow} contra ${r.sens.median} (de 192)`, (r.sens.slow - (r.sens.median - 8)) / 8);
  return { violations: v, distance: dist };
}

function runChild(knobs: Knobs, seeds: number, sens: boolean): Promise<Report> {
  return new Promise((resolve, reject) => {
    const child = spawn("node_modules/.bin/vite-node", ["tools/calibra-dragao.ts"], {
      env: { ...process.env, CALIBRA_JOB: JSON.stringify({ knobs, seeds, sens }) },
      stdio: ["ignore", "pipe", "inherit"],
    });
    let out = "";
    child.stdout.on("data", (c: Buffer) => (out += c.toString()));
    child.on("close", (code) => {
      const line = out.split("\n").find((l) => l.startsWith("REPORT "));
      if (code === 0 && line) resolve(JSON.parse(line.slice(7)) as Report);
      else reject(new Error(`filho falhou (${code}) ${JSON.stringify(knobs)}`));
    });
  });
}

/** Roda `jobs` com `width` processos ao mesmo tempo, parando de abrir novos quando o prazo acaba. */
async function pool<A, B>(items: A[], width: number, deadline: number, fn: (a: A) => Promise<B>): Promise<B[]> {
  const out: B[] = [];
  let next = 0;
  const lane = async (): Promise<void> => {
    while (next < items.length && Date.now() < deadline) out.push(await fn(items[next++]));
  };
  await Promise.all(Array.from({ length: width }, lane));
  return out;
}

const rank = (a: { v: Verdict }, b: { v: Verdict }): number => a.v.violations.length - b.v.violations.length || a.v.distance - b.v.distance;
const show = (r: Report, v: Verdict): string => {
  const c = (rows: RoundStats[]): string => rows.map((m) => m.wins).join(",");
  return `${JSON.stringify(r.knobs)} P ${c(r.P)} M ${c(r.M)} S ${c(r.S)} main ${r.mainP.wins}/${r.mainM.wins}/${r.mainS.wins} (${r.mainM.longestWin.toFixed(0)}s)${r.sens ? ` sens M${r.sens.median} S${r.sens.slow} reage ${r.sens.snap.join("/")} conta ${r.sens.count.join("/")}` : ""} → ${v.violations.length} travas, dist ${v.distance.toFixed(2)} ${v.violations.slice(0, 4).join("; ")}`;
};

async function main(): Promise<void> {
  const minutes = Number(process.argv[2] ?? 30);
  const start = Date.now();
  const deadline = start + minutes * 60_000;
  const width = Math.max(1, Math.min(10, cpus().length - 2));
  // ponto de partida = o tuning de hoje; a grade varre ao redor dele (os eixos mudam de leva pra leva)
  const base: Knobs = { fireDamage: T.fireDamage, roundDamage: T.roundDamage, roundHp: T.roundHp, maxFireHaste: T.maxFireHaste, roundTell: T.roundTell, roundHaste: T.roundHaste, swoopDamage: T.swoopDamage, fireLead: T.fireLead, holdMax: T.holdMax, holdRamp: T.holdRamp };
  const axes: { [K in keyof Knobs]?: number[] } = JSON.parse(process.env.CALIBRA_AXES ?? "{}");
  const grid: Knobs[] = Object.keys(axes).reduce<Knobs[]>(
    (acc, key) => acc.flatMap((k) => (axes[key as keyof Knobs] ?? [base[key as keyof Knobs]]).map((v) => ({ ...k, [key]: v }))),
    [base],
  );
  const d = (k: Knobs): number => (Object.keys(axes) as (keyof Knobs)[]).reduce((a, key) => a + Math.abs(k[key] - base[key]) / Math.max(1e-9, Math.abs(base[key])), 0);
  grid.sort((a, b) => d(a) - d(b));
  console.log(`grade de ${grid.length} pontos, ${width} processos, ${minutes} min`);

  const coarse = await pool(grid, width, deadline, async (k) => {
    const r = await runChild(k, 8, false);
    const v = judge(r);
    console.log(`[8] ${show(r, v)}`);
    return { r, v };
  });
  coarse.sort(rank);
  const finalists = coarse.slice(0, 12);
  const fine = await pool(finalists, width, deadline + 10 * 60_000, async ({ r }) => {
    const r16 = await runChild(r.knobs, 16, false);
    const v = judge(r16);
    console.log(`[16] ${show(r16, v)}`);
    return { r: r16, v };
  });
  fine.sort(rank);
  const closers = fine.filter((x) => x.v.violations.length === 0).slice(0, 4);
  const best = await pool(closers.length ? closers : fine.slice(0, 2), 4, deadline + 20 * 60_000, async ({ r }) => {
    const rs = await runChild(r.knobs, 16, true);
    const v = judge(rs);
    console.log(`[sens] ${show(rs, v)}`);
    return { r: rs, v };
  });
  best.sort(rank);
  console.log(`\nMELHOR (${((Date.now() - start) / 60_000).toFixed(1)} min): ${best[0] ? show(best[0].r, best[0].v) : "nenhum"}`);
  console.log(`ZERO_TRAVAS_16=${closers.length}`);
}

const job = process.env.CALIBRA_JOB;
if (job) {
  const { knobs, seeds, sens } = JSON.parse(job) as { knobs: Knobs; seeds: number; sens: boolean };
  console.log(`REPORT ${JSON.stringify(evaluate(knobs, seeds, sens))}`);
} else {
  main().catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  });
}
