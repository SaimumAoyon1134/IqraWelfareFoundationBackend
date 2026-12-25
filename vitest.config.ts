import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    setupFiles: ["tests/setup.ts"],
    include: ["tests/**/*.test.ts"],
    hookTimeout: 120_000, // the in-memory MongoDB replica set needs a few seconds to start
    testTimeout: 30_000,
  },
});
