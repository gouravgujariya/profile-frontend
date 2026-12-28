/**
 * Stands in for every outside server the backend talks to, so the tests are
 * free, repeatable and never touch a real company website or the paid AI.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

const page = (title: string, body: string): string =>
  `<!doctype html><html><head><title>${title}</title></head><body>
   <nav><a href="/about">About</a><a href="/pricing">Pricing</a></nav>${body}</body></html>`;

const WEBSITES: Record<string, string> = {
  "https://brightchair.com/": page(
    "Brightchair: scheduling for dental clinics",
    `<h1>Keep every chair filled</h1>
     <p>Brightchair is scheduling software for dental clinics. When a patient cancels, it offers the slot to your waiting list by WhatsApp and SMS.</p>
     <p>Reception staff see today&rsquo;s gaps on one screen and fill them without phone calls.</p>`,
  ),
  "https://brightchair.com/about": page("About Brightchair", "<h1>We started in Pune</h1>"),
};

/** What a real browser would show for the website that needs JavaScript. */
const APP_SHELL = `<html><head><title>Kiteboard</title></head><body><div id="root"></div></body></html>`;
const APP_RENDERED = `<html><head><title>Kiteboard</title></head><body><h1>Plan together</h1>
  <p>${"Kiteboard is a shared whiteboard for remote product teams. ".repeat(5)}</p></body></html>`;
WEBSITES["https://kiteboard.com/"] = APP_SHELL;

const DRAFT = {
  company: {
    summary: "Brightchair refills cancelled dental slots.",
    sells: "Software",
    customers: "Clinics",
  },
  audience: {
    titles: ["Clinic owner"],
    industries: ["Dental"],
    companySize: "2-10",
    locations: ["India"],
  },
  angle: { name: "The empty 11 am chair", pain: "Idle staff", reason: "Built by a clinic" },
  offer: {
    headline: "Free cancellation check",
    description: "A count",
    callToAction: "Worth a look?",
  },
  emails: [
    { waitDays: 0, subject: "cancelled this morning", body: "Hi {{first_name}},\n\nFirst email." },
    { waitDays: 3, subject: "", body: "Second email." },
    { waitDays: 4, subject: "waiting list", body: "Third email." },
  ],
  toConfirm: ["What does it cost?"],
};

export interface FakeInternet {
  port: number;
  /** Bodies of the requests sent to the AI: each one would have cost money. */
  aiRequests: string[];
  close: () => void;
}

/** The backend's fetch calls arrive here with their real target in "x-url". */
export async function startFakeInternet(): Promise<FakeInternet> {
  const aiRequests: string[] = [];
  const server: Server = createServer((request, response) => {
    const url = String(request.headers["x-url"]);
    let body = "";
    request.on("data", (chunk: Buffer) => (body += chunk.toString()));
    request.on("end", () => {
      if (url === "https://api.anthropic.com/v1/messages") {
        aiRequests.push(body);
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(
          JSON.stringify({
            stop_reason: "end_turn",
            content: [{ type: "text", text: JSON.stringify(DRAFT) }],
          }),
        );
        return;
      }
      if (url.startsWith("https://cloudflare-dns.com/dns-query")) {
        const NO_SUCH_DOMAIN = 3;
        const exists = !url.includes("no-such-website");
        response.writeHead(200, { "Content-Type": "application/dns-json" });
        response.end(JSON.stringify({ Status: exists ? 0 : NO_SUCH_DOMAIN }));
        return;
      }
      if (request.headers["x-browser"]) {
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ success: true, result: APP_RENDERED }));
        return;
      }
      const website = WEBSITES[url];
      response.writeHead(website ? 200 : 403, { "Content-Type": "text/html" });
      response.end(website ?? "blocked");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: (server.address() as AddressInfo).port,
    aiRequests,
    close: () => server.close(),
  };
}
