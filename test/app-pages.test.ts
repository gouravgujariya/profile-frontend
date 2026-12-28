// @vitest-environment happy-dom
/** Boots each real page (its HTML + its main.ts) against a fake API. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import campaignHtml from "../campaign.html?raw";
import profileHtml from "../index.html?raw";

type Answer = () => Response | Promise<Response>;

const json = (body: unknown, status = 200): Response => Response.json(body, { status });
const failure =
  (status: number, code: string, message: string): Answer =>
  () =>
    json({ error: { code, message, requestId: "r" } }, status);

const ID = "3f8a1c52-0d5e-4c55-9a3e-0f3f1f6f7a11";
const campaign = (over: Record<string, unknown> = {}, nameFound = true) => ({
  id: ID,
  companyName: "Acme",
  website: "https://acme.com/",
  status: "researched",
  research: {
    nameFound,
    pages: [{ url: "https://acme.com/", title: "Acme home", headings: [], text: "We make tools" }],
  },
  draft: null,
  ...over,
});
const READY = campaign({
  status: "ready",
  draft: {
    company: { summary: "Acme makes tools", sells: "Tools", customers: "" },
    audience: { titles: ["Owner"], industries: [], companySize: "", locations: [] },
    angle: { name: "Lost hours", pain: "p", reason: "r" },
    offer: { headline: "Free check", description: "d", callToAction: "c" },
    emails: [{ waitDays: 0, subject: "lost hours", body: "Hi {{first_name}}" }],
    toConfirm: [],
  },
});

/** Answers per "METHOD /path"; a list is used up in order, its last one repeats. */
function fakeApi(routes: Record<string, Answer | Answer[]>): string[] {
  const calls: string[] = [];
  const used: Record<string, number> = {};
  vi.stubGlobal("fetch", (path: string, init: RequestInit = {}) => {
    const key = `${init.method ?? "GET"} ${path}`;
    if (path !== "/api/health") calls.push(key);
    const route = routes[key];
    if (!route) return Promise.reject(new TypeError(`Unexpected call: ${key}`));
    const answers = Array.isArray(route) ? route : [route];
    const index = Math.min(used[key] ?? 0, answers.length - 1);
    used[key] = index + 1;
    return Promise.resolve(answers[index]?.());
  });
  return calls;
}

async function openPage(html: string, script: () => Promise<unknown>, hash = ""): Promise<void> {
  vi.resetModules();
  history.replaceState(null, "", `/${hash}`);
  // Only the body: the simulated browser cannot load the stylesheet.
  const page = new DOMParser().parseFromString(html.slice(html.indexOf("<body>")), "text/html");
  document.body.replaceChildren(...page.body.childNodes);
  await script();
}

const find = (selector: string): HTMLElement => {
  const node = document.querySelector<HTMLElement>(selector);
  if (!node) throw new Error(`Missing ${selector}`);
  return node;
};

const health: Answer = () => json({ status: "ok", env: "dev", database: "ok" });

// happy-dom fires "hashchange" on history.replaceState; real browsers do not.
window.addEventListener("hashchange", (event) => {
  event.stopImmediatePropagation();
});

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("campaign page", () => {
  const CREATE = "POST /api/campaigns";
  const WRITE = `POST /api/campaigns/${ID}/write`;
  const READ = `GET /api/campaigns/${ID}`;
  const open = (hash = ""): Promise<void> =>
    openPage(campaignHtml, () => import("../src/campaign/main"), hash);

  function submit(company = "Acme", website = "acme.com"): void {
    (find("[name=companyName]") as HTMLInputElement).value = company;
    (find("[name=website]") as HTMLInputElement).value = website;
    find("#company-form").dispatchEvent(new Event("submit", { cancelable: true }));
  }

  it("reads the website, writes the campaign and shows both", async () => {
    const calls = fakeApi({
      "GET /api/health": health,
      [CREATE]: () => json(campaign(), 201),
      [WRITE]: () => json(READY),
    });
    await open();
    submit();
    expect((find("#company-form button") as HTMLButtonElement).disabled).toBe(true);
    await vi.waitFor(() => {
      expect(find("#campaign").textContent).toContain("Campaign for Acme");
    });
    expect(calls).toEqual([CREATE, WRITE]);
    expect(find("#research").textContent).toContain("We make tools");
    expect(find("#status").hidden).toBe(true);
    expect((find("#company-form button") as HTMLButtonElement).disabled).toBe(false);
    expect(location.hash).toBe(`#${ID}`);
    expect(find("#env-badge").textContent).toBe("DEV");
  });

  it("asks before paying for the AI when the company is not on that website", async () => {
    const calls = fakeApi({
      "GET /api/health": health,
      [CREATE]: () => json(campaign({}, false), 201),
      [WRITE]: () => json(READY),
    });
    await open();
    submit("Globex");
    await vi.waitFor(() => {
      expect(find("#status").textContent).toContain("“Globex” does not appear on acme.com");
    });
    expect(calls).toEqual([CREATE]);
    find("#status button").click();
    await vi.waitFor(() => {
      expect(find("#campaign").textContent).toContain("Campaign for Acme");
    });
    expect(calls).toEqual([CREATE, WRITE]);
  });

  it("explains a website that cannot be read and lets the visitor try again", async () => {
    const calls = fakeApi({
      "GET /api/health": health,
      [CREATE]: failure(422, "website_unreachable", "It refused the request (HTTP 403)."),
    });
    await open();
    submit();
    await vi.waitFor(() => {
      expect(find("#status").textContent).toContain("HTTP 403");
    });
    expect(calls).toEqual([CREATE]);
    expect(find("#result").hidden).toBe(true);
    expect((find("#company-form button") as HTMLButtonElement).disabled).toBe(false);
  });

  it("keeps the research when the AI step fails, and retries only that step", async () => {
    const calls = fakeApi({
      "GET /api/health": health,
      [CREATE]: () => json(campaign(), 201),
      [WRITE]: [failure(502, "ai_failed", "Could not be written."), () => json(READY)],
    });
    await open();
    submit();
    await vi.waitFor(() => {
      expect(find("#status").textContent).toContain("Could not be written.");
    });
    expect(find("#research").textContent).toContain("We make tools");
    find("#status button").click();
    await vi.waitFor(() => {
      expect(find("#campaign").textContent).toContain("Campaign for Acme");
    });
    expect(calls).toEqual([CREATE, WRITE, WRITE]);
  });

  it("opens a saved campaign from the address without paying again", async () => {
    const calls = fakeApi({ "GET /api/health": health, [READ]: () => json(READY) });
    await open(`#${ID}`);
    await vi.waitFor(() => {
      expect(find("#campaign").textContent).toContain("Campaign for Acme");
    });
    expect(calls).toEqual([READ]);
    expect((find("[name=companyName]") as HTMLInputElement).value).toBe("Acme");
  });

  it("waits for a campaign that is already being written elsewhere", async () => {
    const calls = fakeApi({
      "GET /api/health": health,
      [CREATE]: () => json(campaign(), 201),
      [WRITE]: failure(409, "already_writing", "Already being written."),
      [READ]: [() => json(campaign({ status: "writing" })), () => json(READY)],
    });
    await open();
    submit();
    await vi.waitFor(() => {
      expect(calls).toContain(WRITE);
    });
    await vi.advanceTimersByTimeAsync(7000);
    expect(find("#campaign").textContent).toContain("Campaign for Acme");
    expect(calls).toEqual([CREATE, WRITE, READ, READ]);
  });

  it.each([
    [
      "the connection drops",
      () => Promise.reject(new TypeError("offline")),
      "No answer from the server",
    ],
    [
      "the answer is not JSON",
      () => new Response("<html>", { status: 502 }),
      "Something went wrong",
    ],
    ["the answer has the wrong shape", () => json({ hello: 1 }), "Something went wrong"],
  ])("shows a readable message when %s", async (_name, answer: Answer, message) => {
    fakeApi({ "GET /api/health": health, [CREATE]: answer });
    await open();
    submit();
    await vi.waitFor(() => {
      expect(find("#status").textContent).toContain(message);
    });
  });
});

describe("profile page", () => {
  const PROFILE = "GET /api/profile";
  const open = (): Promise<void> => openPage(profileHtml, () => import("../src/main"));
  const profile: Answer = () =>
    json({
      fullName: "Gourav Gujariya",
      headline: "Engineer",
      bio: "Hello",
      location: null,
      links: [{ label: "GitHub", url: "https://github.com/gouravgujariya" }],
    });

  const loaded = (): Promise<void> =>
    vi.waitFor(() => {
      expect(find("#app").getAttribute("aria-busy")).toBe("false");
    });

  it("shows the profile, its links and the environment badge", async () => {
    fakeApi({ "GET /api/health": health, [PROFILE]: profile });
    await open();
    await loaded();
    expect(find("#app h1").textContent).toBe("Gourav Gujariya");
    expect(find("#app a").getAttribute("href")).toBe("https://github.com/gouravgujariya");
    await vi.waitFor(() => {
      expect(find("#env-badge").textContent).toBe("DEV");
    });
  });

  it("still shows the profile when the health check fails", async () => {
    fakeApi({ [PROFILE]: profile });
    await open();
    await loaded();
    expect(find("#app h1").textContent).toBe("Gourav Gujariya");
    expect(find("#env-badge").hidden).toBe(true);
  });

  it.each([
    ["the API is down", failure(502, "backend_unavailable", "x")],
    ["the connection drops", () => Promise.reject(new TypeError("offline"))],
    ["the answer has the wrong shape", () => json({ name: "x" })],
  ])("shows a message instead of a blank page when %s", async (_name, answer: Answer) => {
    fakeApi({ "GET /api/health": health, [PROFILE]: answer });
    await open();
    await loaded();
    expect(find("#app").textContent).toContain("could not be loaded");
  });
});
