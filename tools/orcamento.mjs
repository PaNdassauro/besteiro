// Orçamento de desenho por pose: `node tools/orcamento.mjs` com o dev rodando (http://localhost:5190).
// Conta chamadas de desenho e triângulos de um quadro inteiro (cor + geometria + filtro), sem e com o passe de
// sombra, em cinco poses fixas, e sai com erro se alguma passar do teto. O tempo absoluto não diz nada em Chromium
// sem GPU (SwiftShader), então os tetos são de chamada e triângulo; o CUSTO RELATIVO por passe (cor, sombra,
// geometria, contratroca, PREP, MATCH, MERGE, FINAL) sai por cena como fração do quadro, só como número (sem teto):
// a fração em CPU de software não é a de uma GPU, mas diz qual passe é o dono do quadro e quanto cada mudança move.
//   PLAYWRIGHT_CORE=<pasta do playwright-core>  BASE=<url>  [POSE=<nome>]  node tools/orcamento.mjs [--medir] [--sem-passes]
// `--medir` só imprime os números (pra refazer os tetos depois de uma mudança de propósito); `--sem-passes` pula a
// tabela de tempo. `PASS_FRAMES=n` muda os quadros medidos por modo (padrão 20, mais 2 de aquecimento).
//
// Como mede por passe: se `view.obra.onPass` existir (gancho opcional do filtro, chamado DEPOIS de cada passe com o
// nome dele: "cor" | "geometria" | "contratroca" | "prep" | "match" | "merge" | "final"), usa o gancho. Sem ele,
// embrulha por fora os métodos do filtro e o `renderer.render`. Nos dois casos o fim de cada passe é sincronizado
// com um `readPixels` de 1 pixel do alvo ligado (`gl.finish()` não espera em SwiftShader). A sombra é o que o passe de
// cor custa a mais num quadro com o mapa refeito (cor com sombra − cor sem sombra), medida em dois lotes de quadros.
//
// Pose "bando" (pior caso da contratroca): 10 lobos hostis entre 25 e 60 m, de dia, postos por cima do mundo da pose
// (como o laboratório do lobo: `ActorModel` + `HOSTILE_GEO_MATERIAL`, sem mexer em `src/`). Além dos tetos de chamada e
// triângulo, essa pose tem um TETO DE TEMPO: o passe "contratroca" não passa de `CONTRA_TETO_PCT` % do quadro na tabela
// por passe. Esse teto só é cobrado com a tabela ligada (`npm run orcamento` completo ou `npm run navegador`); o
// pre-push roda com `--sem-passes` e por isso só cobra chamadas e triângulos. Com a tabela ligada, pose com teto de
// tempo que não mediu a tabela, ou em que a contratroca não rodou (sem figura no quadro), FALHA: teto sem medida
// não é teto.
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? "playwright-core");
const BASE = process.env.BASE ?? "http://localhost:5190/";
const ONLY_MEASURE = process.argv.includes("--medir");
const WITH_PASSES = !process.argv.includes("--sem-passes");
const PASS_FRAMES = Number(process.env.PASS_FRAMES ?? 20);
const PASS_WARMUP = 2;
/** Teto da contratroca na pose "bando", em % do quadro com sombra. */
const CONTRA_TETO_PCT = 6;
/** Os 10 lobos do "bando": [ângulo da câmera em rad (+ = direita), distância em m, rumo em múltiplos de π]. Fixos, sem sorte. */
const BANDO = [
  [-0.3, 25, 1],
  [0.25, 28, 0.72],
  [-0.1, 32, 1.3],
  [0.35, 36, 0.5],
  [-0.25, 40, 1],
  [0.1, 44, 0.75],
  [0.3, 48, 1.25],
  [-0.35, 52, 0.6],
  [0.05, 56, 1],
  [-0.15, 60, 0.8],
];

/** Os passes do filtro, na ordem em que rodam (a sombra é tirada da cor: ver `passTable`). */
const PASS_ORDER = ["cor", "sombra", "geometria", "contratroca", "prep", "match", "merge", "final"];

// tetos = medida de 2026-12 mais ~8% de folga (chamadas) e ~15% (triângulos: variam com o LOD em volta da pose)
// medido: vila 836 (990 com sombra) · campo 820 (945) · mata 381 (512) · cripta 488 (488) · dragão 330 (551)
const POSES = [
  { name: "vila", query: "go&new&hour=10&at=-60,163&yaw=0", calls: 910, callsShadow: 1070, tris: 1020000 },
  { name: "campo", query: "go&new&mid&hour=11&at=-1,52&yaw=0", calls: 890, callsShadow: 1030, tris: 930000 },
  { name: "mata", query: "go&new&mid&hour=11&at=240,-15&yaw=-0.785", calls: 420, callsShadow: 560, tris: 660000 },
  { name: "cripta", query: "go&new&mid&crypt", calls: 530, callsShadow: 530, tris: 120000 },
  { name: "dragao", query: "go&new&duel&hour=16&yaw=-2.54&pitch=0.5", calls: 360, callsShadow: 600, tris: 660000 },
  // pior caso da contratroca: 10 lobos entre 25 e 60 m, de dia, no campo da galeria dos bichos (ver `BANDO`)
  { name: "bando", query: "go&new&mid&hour=11&at=-146,68&yaw=0&pitch=-0.16", calls: 0, callsShadow: 0, tris: 0, figures: BANDO, passCeil: { contratroca: CONTRA_TETO_PCT } },
];

async function measure(pose) {
  const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(`${BASE}?${pose.query}`, { timeout: 60000 });
    await page.waitForFunction(() => window.__fps, null, { timeout: 240000 });
    await page.waitForTimeout(1500);
    if (pose.figures) await placeFigures(page, pose.figures);
    const counts = await page.evaluate(async () => {
      const view = window.__view;
      const info = view.renderer.info;
      const obra = view.obra;
      info.autoReset = false;
      const orig = obra.render.bind(obra);
      const frames = [];
      let force = false;
      obra.render = (renderer, scene, camera, frame) => {
        const shadow = force || frame.shadow !== false;
        if (force) {
          frame.shadow = true;
          force = false;
        }
        info.reset();
        orig(renderer, scene, camera, frame);
        frames.push({ calls: info.render.calls, tris: info.render.triangles, shadow });
      };
      const until = (n) =>
        new Promise((done) => {
          const t = setInterval(() => {
            if (frames.length >= n) {
              clearInterval(t);
              done();
            }
          }, 100);
        });
      await until(4);
      force = true; // um quadro com o mapa de sombra refeito, pra medir o pior caso
      await until(7);
      obra.render = orig;
      const plain = frames.filter((f) => !f.shadow);
      const shadowed = frames.filter((f) => f.shadow);
      return {
        calls: plain.length ? Math.max(...plain.map((f) => f.calls)) : null,
        tris: plain.length ? Math.max(...plain.map((f) => f.tris)) : null,
        callsShadow: shadowed.length ? Math.max(...shadowed.map((f) => f.calls)) : null,
      };
    });
    if (WITH_PASSES) {
      // a tabela de tempo é informação, sem teto: se ela falhar, o orçamento de chamadas e triângulos segue valendo
      try {
        const plain = await measurePasses(page, PASS_FRAMES, false, PASS_WARMUP);
        const shadowed = await measurePasses(page, PASS_FRAMES, true, PASS_WARMUP);
        counts.passes = { table: passTable(plain.frames, shadowed.frames), hook: plain.hook, n: Math.min(plain.frames.length, shadowed.frames.length) };
      } catch (e) {
        console.error(`${pose.name}: tempo por passe não mediu (${String(e instanceof Error ? e.message : e).slice(0, 160)})`);
      }
    }
    return counts;
  } finally {
    await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 8000))]);
  }
}

/**
 * Põe lobos hostis na cena viva (como `bichos17-lab`): a contratroca e o teatro de sombras só rodam com figura no quadro.
 * `view.figures` é privado e só liga quando o jogo vê um ator; aqui é forçado, que é o pior caso. Roda dentro da página.
 */
async function placeFigures(page, spots) {
  await page.evaluate(async (list) => {
    const am = await import("/src/render/actorModels.ts");
    const ob = await import("/src/render/obra.ts");
    const fd = await import("/src/lib/world/field.ts");
    const v = window.__view;
    Object.defineProperty(v, "figures", { get: () => true, set: () => {} });
    const cam = v.camera.position;
    for (const [ang, dist, yaw] of list) {
      const m = new am.ActorModel("lobo");
      const x = cam.x + dist * Math.sin(ang);
      const z = cam.z - dist * Math.cos(ang);
      m.group.position.set(x, fd.groundAt(x, z), z);
      m.group.rotation.y = Math.PI * yaw;
      m.group.scale.setScalar(am.wolfDrawScale(dist));
      m.group.traverse((o) => {
        if (o.isMesh && o.userData.geoMaterial) o.userData.geoMaterial = ob.HOSTILE_GEO_MATERIAL;
      });
      v.scene.add(m.group);
      m.pose({ ...am.REST, moving: 1, stride: 1.3, dist: dist / am.wolfDrawScale(dist), wide: am.wolfWide(dist) });
    }
  }, spots);
}

/**
 * Roda `frames` quadros com a sombra forçada (`shadow` true ou false) e devolve, por quadro, os ms de cada passe e o total.
 * Roda dentro da página: nada de closure do Node aqui dentro.
 */
async function measurePasses(page, frames, shadow, warmup) {
  return page.evaluate(
    async ([n, sh, skip]) => {
      const view = window.__view;
      const renderer = view.renderer;
      const obra = view.obra;
      const gl = renderer.getContext();
      const bytes = new Uint8Array(4);
      const floats = new Float32Array(4);
      // lê 1 pixel do alvo ligado, no tipo certo (alvo de float exige leitura em float): é isso que espera a GPU
      const sync = () => {
        const rt = renderer.getRenderTarget();
        try {
          if (!rt) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
          else renderer.readRenderTargetPixels(rt, 0, 0, 1, 1, rt.texture.type === 1009 ? bytes : floats);
        } catch {
          gl.finish();
        }
      };
      const out = [];
      let cur = null;
      let t = 0;
      const mark = (name) => {
        sync();
        const now = performance.now();
        cur[name] = (cur[name] ?? 0) + (now - t);
        t = now;
      };
      const hook = "onPass" in obra;
      const origRender = obra.render.bind(obra);
      const saved = { render: renderer.render, pass: obra.pass, counterchange: obra.counterchange, onPass: obra.onPass };
      // sem o gancho: embrulha por fora. `depth` > 0 = dentro de um passe composto (contratroca, merge), que conta como um só
      let depth = 0;
      let phase = "cor";
      if (hook) obra.onPass = (name) => mark(name);
      else {
        const rr = saved.render.bind(renderer);
        renderer.render = (...a) => {
          rr(...a);
          if (depth === 0) {
            mark(phase);
            phase = "geometria";
          }
        };
        const names = new Map([[obra.prepMat, "prep"], [obra.matchMat, "match"], [obra.finalMat, "final"]]);
        obra.pass = (r, mat, target) => {
          const top = depth === 0;
          depth++;
          saved.pass.call(obra, r, mat, target);
          depth--;
          if (top) mark(names.get(mat) ?? "outro");
        };
        obra.counterchange = (r) => {
          depth++;
          saved.counterchange.call(obra, r);
          depth--;
          mark("contratroca");
        };
        const mergeOrig = obra.merge;
        obra.merge = (...a) => {
          depth++;
          mergeOrig.apply(obra, a);
          depth--;
          mark("merge");
        };
      }
      let count = 0;
      obra.render = (r, scene, camera, frame) => {
        frame.shadow = sh;
        cur = {};
        phase = "cor";
        sync();
        t = performance.now();
        const t0 = t;
        origRender(r, scene, camera, frame);
        cur.total = performance.now() - t0;
        if (count++ >= skip) out.push(cur);
      };
      await new Promise((done) => {
        const iv = setInterval(() => {
          if (out.length >= n) {
            clearInterval(iv);
            done();
          }
        }, 200);
      });
      obra.render = origRender;
      renderer.render = saved.render;
      if (!hook) {
        delete obra.pass;
        delete obra.counterchange;
        delete obra.merge;
      } else obra.onPass = saved.onPass;
      return { frames: out, hook };
    },
    [frames, shadow, warmup],
  );
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** Média de cada passe nos quadros de cada lote e a tabela em fração do quadro com sombra (a sombra = a cor a mais). */
function passTable(plain, shadowed) {
  const avg = (runs, k) => mean(runs.map((f) => f[k] ?? 0));
  const colorPlain = avg(plain, "cor");
  const colorShadow = avg(shadowed, "cor");
  const total = avg(shadowed, "total");
  const ms = {
    cor: Math.min(colorPlain, colorShadow),
    sombra: Math.max(0, colorShadow - colorPlain),
    geometria: avg(shadowed, "geometria"),
    contratroca: avg(shadowed, "contratroca"),
    prep: avg(shadowed, "prep"),
    match: avg(shadowed, "match"),
    merge: avg(shadowed, "merge"),
    final: avg(shadowed, "final"),
  };
  const resto = Math.max(0, total - Object.values(ms).reduce((a, b) => a + b, 0));
  return { ms, resto, total };
}

function printTable(name, tbl, hook, n) {
  console.log(`  passes de ${name} (média de ${n} quadros por lote, ${hook ? "gancho onPass" : "medido por fora"}; quadro com sombra = ${tbl.total.toFixed(0)} ms em CPU de software)`);
  for (const k of PASS_ORDER) console.log(`    ${k.padEnd(12)} ${((100 * tbl.ms[k]) / tbl.total).toFixed(1).padStart(5)}%   ${tbl.ms[k].toFixed(0).padStart(6)} ms`);
  console.log(`    ${"resto".padEnd(12)} ${((100 * tbl.resto) / tbl.total).toFixed(1).padStart(5)}%   ${tbl.resto.toFixed(0).padStart(6)} ms`);
}

let failed = false;
for (const pose of POSES) {
  if (process.env.POSE && process.env.POSE !== pose.name) continue; // `POSE=vila`: uma pose só
  let got;
  try {
    got = await measure(pose);
  } catch (e) {
    console.error(`${pose.name}: não mediu (${String(e instanceof Error ? e.message : e).slice(0, 160)})`);
    failed = true;
    continue;
  }
  const over = [];
  for (const k of ["calls", "callsShadow", "tris"]) {
    if (got[k] === null) over.push(`${k} sem quadro medido`);
    else if (!ONLY_MEASURE && got[k] > pose[k]) over.push(`${k} ${got[k]} > teto ${pose[k]}`);
  }
  // teto de tempo por passe (só com a tabela ligada): `passCeil` = { passe: % do quadro com sombra }
  if (pose.passCeil && WITH_PASSES) {
    const tbl = got.passes?.table;
    for (const [pass, ceil] of Object.entries(pose.passCeil)) {
      if (!tbl) over.push(`${pass}: tabela por passe sem medida (teto sem medida não é teto)`);
      else if (!(tbl.ms[pass] > 0)) over.push(`${pass}: o passe não rodou (pose sem figura no quadro?)`);
      else {
        const pct = (100 * tbl.ms[pass]) / tbl.total;
        if (!ONLY_MEASURE && pct > ceil) over.push(`${pass} ${pct.toFixed(1)}% do quadro > teto ${ceil}%`);
      }
    }
  }
  console.log(`${pose.name.padEnd(7)} chamadas ${got.calls} (com sombra ${got.callsShadow}) · triângulos ${got.tris}${over.length ? `  ESTOUROU: ${over.join("; ")}` : ""}`);
  if (got.passes) printTable(pose.name, got.passes.table, got.passes.hook, got.passes.n);
  if (over.length) failed = true;
}
process.exit(failed ? 1 : 0);
