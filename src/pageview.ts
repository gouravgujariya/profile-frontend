/**
 * Tells our own Worker that a page was opened. The Worker decides whether to
 * count it (see worker/analytics.ts). Loaded by every page.
 */
const page = location.pathname.replace(/\.html$/, "").replace(/^\/index$/, "/");

fetch("/api/events", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ page, referrer: document.referrer }),
  keepalive: true,
}).catch(() => undefined);
