import { defineConfig } from "vite";

// Vite builds only the browser app (index.html + src/) into dist/client.
// The Worker in worker/ is bundled separately by Wrangler.
export default defineConfig({
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
    sourcemap: false,
    target: "es2022",
  },
  server: {
    // `npm run dev` proxies /api to the local Wrangler dev server (see README).
    proxy: { "/api": "http://localhost:8787" },
  },
});
