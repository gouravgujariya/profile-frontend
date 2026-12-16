import { defineConfig } from "vitest/config";

// Worker tests run in Node (fetch/Request/Response are built in) with fake
// bindings; browser tests opt in to a DOM with `// @vitest-environment happy-dom`.
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    restoreMocks: true,
  },
});
