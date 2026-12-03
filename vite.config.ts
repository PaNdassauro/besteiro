import { defineConfig } from "vitest/config";

export default defineConfig({
  server: { port: 5190 },
  test: { environment: "node" },
});
