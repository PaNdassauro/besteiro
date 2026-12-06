// Orçamento de desenho por pose: `node tools/orcamento.mjs` com o dev rodando (http://localhost:5190).
// Conta chamadas de desenho e triângulos de um quadro inteiro (cor + geometria + filtro), sem e com o passe de
// sombra, em cinco poses fixas, e sai com erro se alguma passar do teto. Não mede tempo: em Chromium sem GPU
// (SwiftShader) o tempo não diz nada; chamada e triângulo são o que dá pra travar daqui.
//   PLAYWRIGHT_CORE=<pasta do playwright-core>  BASE=<url>  node tools/orcamento.mjs [--medir]
// `--medir` só imprime os números (pra refazer os tetos depois de uma mudança de propósito).
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? "playwright-core");
const BASE = process.env.BASE ?? "http://localhost:5190/";
const ONLY_MEASURE = process.argv.includes("--medir");

// tetos = medida de 2026-12 mais ~8% de folga (chamadas) e ~15% (triângulos: variam com o LOD em volta da pose)
// medido: vila 836 (990 com sombra) · campo 820 (945) · mata 381 (512) · cripta 488 (488) · dragão 330 (551)
const POSES = [
  { name: "vila", query: "go&new&hour=10&at=-60,163&yaw=0", calls: 910, callsShadow: 1070, tris: 1020000 },
  { name: "campo", query: "go&new&mid&hour=11&at=-1,52&yaw=0", calls: 890, callsShadow: 1030, tris: 930000 },
  { name: "mata", query: "go&new&mid&hour=11&at=240,-15&yaw=-0.785", calls: 420, callsShadow: 560, tris: 660000 },
  { name: "cripta", query: "go&new&mid&crypt", calls: 530, callsShadow: 530, tris: 120000 },
  { name: "dragao", query: "go&new&duel&hour=16&yaw=-2.54&pitch=0.5", calls: 360, callsShadow: 600, tris: 660000 },
];

async function measure(pose) {
  const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(`${BASE}?${pose.query}`, { timeout: 60000 });
    await page.waitForFunction(() => window.__fps, null, { timeout: 240000 });
    await page.waitForTimeout(1500);
    return await page.evaluate(async () => {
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
  } finally {
    await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 8000))]);
  }
}

let failed = false;
for (const pose of POSES) {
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
  console.log(`${pose.name.padEnd(7)} chamadas ${got.calls} (com sombra ${got.callsShadow}) · triângulos ${got.tris}${over.length ? `  ESTOUROU: ${over.join("; ")}` : ""}`);
  if (over.length) failed = true;
}
process.exit(failed ? 1 : 0);
