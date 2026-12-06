// Sondas do filtro: `node tools/sonda.mjs` com o dev rodando (http://localhost:5190).
// Roda o GLSL de verdade em Chromium (SwiftShader) e compara com os espelhos em TS (ver `src/render/obraProbe.ts`).
// Sai com erro se o shader e o espelho discordarem em qualquer célula.
//   PLAYWRIGHT_CORE=<pasta do playwright-core>  BASE=<url>  node tools/sonda.mjs
// `--servidor`: sobe um Vite próprio numa porta livre e o derruba no fim (é assim que o `npm test` roda as sondas:
// ver `tools/sonda.test.mjs`; não depende do dev de ninguém nem da porta 5190).
import { createServer as netServer } from "net";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? "playwright-core");
let BASE = process.env.BASE ?? "http://localhost:5190/";
let vite = null;
if (process.argv.includes("--servidor")) {
  const port = await new Promise((resolve, reject) => {
    const s = netServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
  const { createServer } = await import("vite");
  // cache de dependências próprio: dois Vite na mesma pasta de cache se atropelam (o dev passa a servir duas cópias do three)
  vite = await createServer({ cacheDir: "node_modules/.vite-sonda", server: { port, strictPort: true, host: "127.0.0.1" }, logLevel: "error", clearScreen: false });
  await vite.listen();
  BASE = `http://127.0.0.1:${port}/`;
}

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 240 } });
  // (com a máquina cheia, na suíte inteira, a primeira carga do Vite passa de 60 s)
  await page.goto(`${BASE}tools/sonda.html`, { timeout: 240000 });
  await page.waitForFunction(() => window.__sonda, null, { timeout: 300000, polling: 1000 });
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
} catch (e) {
  console.error(`sonda não rodou: ${String(e?.message ?? e).slice(0, 400)}`);
  failed = true;
} finally {
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 8000))]);
  if (vite) await Promise.race([vite.close(), new Promise((r) => setTimeout(r, 8000))]);
}
process.exit(failed ? 1 : 0);
