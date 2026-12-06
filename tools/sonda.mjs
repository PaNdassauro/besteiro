// Sondas do filtro: `node tools/sonda.mjs` com o dev rodando (http://localhost:5190).
// Roda o GLSL de verdade em Chromium (SwiftShader) e compara com os espelhos em TS (ver `src/render/obraProbe.ts`).
// Sai com erro se o shader e o espelho discordarem em qualquer célula.
//   PLAYWRIGHT_CORE=<pasta do playwright-core>  BASE=<url>  node tools/sonda.mjs
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? "playwright-core");
const BASE = process.env.BASE ?? "http://localhost:5190/";

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 240 } });
  await page.goto(`${BASE}tools/sonda.html`, { timeout: 60000 });
  await page.waitForFunction(() => window.__sonda, null, { timeout: 120000 });
  const got = await page.evaluate(() => window.__sonda);
  if (!got.ok) {
    console.error(`sonda não rodou: ${got.error}`);
    failed = true;
  } else {
    const { accent: r, strokes, farArea, prep, merge, figure, sunShade, farAir, accentCut, accentCell, accentPeak } = got.results;
    // resposta toda igual (nenhum bloco, ou só bloco) não prova nada: a textura pode nem ter chegado ao shader
    const vacuous = r.blocks === 0 || r.blocks === r.checked;
    console.log(`${r.misses.length || vacuous ? "FALHOU" : "ok    "} ${r.name}: ${r.checked} células (${r.blocks} em bloco), ${r.misses.length} divergências`);
    for (const m of r.misses.slice(0, 5)) console.log(`  (${m.x}, ${m.y}) shader ${m.glsl} · espelho ${m.ts}\n    ${m.rows.join("\n    ")}`);
    if (r.misses.length || vacuous || r.checked === 0) failed = true;
    for (const c of [...accentCut, ...accentCell, ...accentPeak, ...farArea, ...prep, ...merge, ...figure, ...sunShade, ...farAir]) {
      console.log(`${c.ok ? "ok    " : "FALHOU"} ${c.name}: ${c.detail}`);
      if (!c.ok) failed = true;
    }
    // traço reto: com o puxão ligado, toda fase desenha em toda posição; desligado, é a medida de antes (só impressa)
    const key = (s) => `${s.zone} ${s.dir} largura ${s.width}`;
    for (const pull of [false, true]) {
      const groups = new Map();
      for (const s of strokes.filter((x) => x.pull === pull)) groups.set(key(s), [...(groups.get(key(s)) ?? []), s]);
      for (const [name, list] of groups) {
        const lost = list.filter((s) => s.drawn < s.of).map((s) => s.phase);
        const dbl = list.filter((s) => s.doubled > 0).map((s) => s.phase);
        // largura 3 numa célula só passa do limite de "borrão" (flatness) e vai pelo tom de propósito: só medida
        const locked = pull && list[0].width <= 2;
        const bad = locked && lost.length > 0;
        console.log(`${bad ? "FALHOU" : locked ? "ok    " : "medida"} traço ${name}${pull ? "" : " (sem puxão)"}: some em ${lost.length} de ${list.length} fases${lost.length ? ` (${lost.join(", ")})` : ""}; dobra em ${dbl.length}${dbl.length ? ` (${dbl.join(", ")})` : ""}`);
        if (bad) failed = true;
      }
    }
  }
} finally {
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 8000))]);
}
process.exit(failed ? 1 : 0);
