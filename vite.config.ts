import { defineConfig } from "vite";

// Vite builds only the browser pages (*.html + src/) into dist/client.
// Static Assets serves campaign.html at /campaign, and so on.
// The Worker in worker/ is bundled separately by Wrangler.
export default defineConfig({
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
    sourcemap: false,
    target: "es2022",
    rolldownOptions: { input: ["index.html", "campaign.html", "about.html", "pricing.html"] },
  },
  server: {
    // `npm run dev` proxies /api to the local Wrangler dev server (see README).
    proxy: { "/api": "http://localhost:8787" },
  },
});
