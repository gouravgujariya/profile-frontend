import { defineConfig } from "vitest/config";

// Both Workers together, driven through a real browser. See e2e/stack.ts.
export default defineConfig({
  test: {
    include: ["e2e/**/*.test.ts"],
    environment: "node",
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
