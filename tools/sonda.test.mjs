import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

/**
 * As sondas do filtro dentro do `npm test`: o GLSL de verdade, em Chromium (SwiftShader), contra os espelhos em TS
 * (`tools/sonda.mjs --servidor`, que sobe e derruba um Vite próprio). Antes só rodavam no pre-push e à mão: regra do
 * shader mudava, o teste de unidade passava (ele só vê as constantes) e a divergência aparecia no print.
 * Precisa de um Chromium: a pasta do playwright-core e as libs vêm de `.navegador.env` (fora do git) ou do ambiente.
 * Sem ele o teste fica PULADO e aparece como pulado na saída, nunca como aprovado.
 */
function machineEnv() {
  const out = {};
  if (!existsSync(".navegador.env")) return out;
  for (const line of readFileSync(".navegador.env", "utf8").split("\n")) {
    const m = /^([A-Z_][A-Z0-9_]*)=(.*)$/.exec(line.trim());
    if (m) out[m[1]] = m[2];
  }
  return out;
}

function hasBrowser(env) {
  const dir = env.PLAYWRIGHT_CORE ?? process.env.PLAYWRIGHT_CORE;
  if (dir) return existsSync(dir);
  try {
    createRequire(import.meta.url).resolve("playwright-core");
    return true;
  } catch {
    return false;
  }
}

function runProbes(env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["tools/sonda.mjs", "--servidor"], { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d.toString()));
    child.stderr.on("data", (d) => (out += d.toString()));
    child.on("close", (code) => resolve({ code, out }));
  });
}

const env = machineEnv();

describe("sondas do filtro no navegador", () => {
  it.skipIf(!hasBrowser(env))(
    "o shader de verdade concorda com os espelhos em TS e nenhuma sonda falha",
    async () => {
      const { code, out } = await runProbes(env);
      const lines = out.split("\n");
      const failed = lines.filter((l) => l.startsWith("FALHOU") || l.includes("não rodou"));
      // sonda que não mediu nada não prova nada: tem de haver dezenas de linhas "ok"
      expect(lines.filter((l) => l.startsWith("ok")).length, out.slice(-1500)).toBeGreaterThan(30);
      expect(failed, failed.join("\n")).toEqual([]);
      expect(code, out.slice(-1500)).toBe(0);
    },
    600_000,
  );
});
