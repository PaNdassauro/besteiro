import { defineConfig } from "vitest/config";

export default defineConfig({
  server: { port: 5190 },
  // `setupFiles`: devolve a vez ao laço de eventos antes de cada teste (ver src/test/yield.ts)
  test: { environment: "node", setupFiles: ["./src/test/yield.ts"] },
});
