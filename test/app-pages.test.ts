// @vitest-environment happy-dom
/** Boots each real page (its HTML + its main.ts) against a fake API. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import campaignHtml from "../campaign.html?raw";
import profileHtml from "../index.html?raw";
import pricingHtml from "../pricing.html?raw";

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
    pages: [
      {
        url: "https://acme.com/",
        title: "Acme home",
        headings: [],
        text: "We make tools. ".repeat(20),
      },
    ],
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
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("campaign page", () => {
  const CREATE = "POST /api/campaigns";
  const WRITE = `POST /api/campaigns/${ID}/write`;
  const READ = `GET /api/campaigns/${ID}`;
  const open = (hash = ""): Promise<void> =>
    openPage(campaignHtml, () => import("../src/campaign/main"), hash);

  function submit(website = "acme.com", company = ""): void {
    (find("[name=website]") as HTMLInputElement).value = website;
    (find("[name=companyName]") as HTMLInputElement).value = company;
    find("#company-form").dispatchEvent(new Event("submit", { cancelable: true }));
  }
  const button = (label: string): HTMLElement => {
    const all = [...document.querySelectorAll<HTMLElement>("#campaign button, #status button")];
    const match = all.find((node) => node.textContent === label);
    if (!match) throw new Error(`No button "${label}"`);
    return match;
  };
  const saved = (): Promise<void> =>
    vi.waitFor(() => {
      expect(find("#campaign").textContent).toContain("its data is saved");
    });

  it("reads a website from its address alone, saves it and never starts the AI by itself", async () => {
    const calls = fakeApi({
      "GET /api/health": health,
      [CREATE]: () => json(campaign(), 201),
    });
    await open();
    expect(find("#saved").hidden).toBe(true);
    submit();
    expect((find("#company-form button") as HTMLButtonElement).disabled).toBe(true);
    await saved();
    expect(calls).toEqual([CREATE]);
    expect(find("#research").textContent).toContain("We make tools");
    expect(find("#status").hidden).toBe(true);
    expect((find("#company-form button") as HTMLButtonElement).disabled).toBe(false);
    expect(location.hash).toBe(`#${ID}`);
    expect(find("#env-badge").textContent).toBe("DEV");
    expect(find("#campaign a").getAttribute("download")).toBe("acme.com.json");
    expect(find("#saved").hidden).toBe(false);
    expect(find("#saved a").getAttribute("href")).toBe(`#${ID}`);
  });

  it("writes the campaign when asked", async () => {
    const calls = fakeApi({
      "GET /api/health": health,
      [CREATE]: () => json(campaign(), 201),
      [WRITE]: () => json(READY),
    });
    await open();
    submit();
    await saved();
    button("Write a campaign from this").click();
    await vi.waitFor(() => {
      expect(find("#campaign").textContent).toContain("Campaign for Acme");
    });
    expect(calls).toEqual([CREATE, WRITE]);
    expect(document.querySelectorAll("#saved li")).toHaveLength(1);
  });

  it("warns when the company is not on that website", async () => {
    fakeApi({
      "GET /api/health": health,
      [CREATE]: () => json(campaign({ companyName: "Globex" }, false), 201),
    });
    await open();
    submit("acme.com", "Globex");
    await saved();
    expect(find("#campaign").textContent).toContain("“Globex” does not appear on acme.com");
  });

  it("does not offer a campaign when the website says too little", async () => {
    const pages = [{ url: "https://acme.com/", title: "Soon", headings: [], text: "" }];
    fakeApi({
      "GET /api/health": health,
      [CREATE]: () => json(campaign({ research: { nameFound: true, pages } }), 201),
    });
    await open();
    submit();
    await saved();
    expect(find("#campaign").textContent).toContain("too little text");
    expect(() => button("Write a campaign from this")).toThrow();
  });

  it("remembers saved websites for the next visit, and survives blocked storage", async () => {
    fakeApi({ "GET /api/health": health, [CREATE]: () => json(campaign(), 201) });
    await open();
    submit();
    await saved();
    await open();
    expect(find("#saved").textContent).toContain("Acme acme.com");

    localStorage.setItem("saved-websites", "{broken");
    await open();
    expect(find("#saved").hidden).toBe(true);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    submit();
    await saved();
  });

  it("explains a website that cannot be read and lets the visitor try again", async () => {
    const calls = fakeApi({
      "GET /api/health": health,
      [CREATE]: failure(422, "website_not_found", "There is no website at acme.com."),
    });
    await open();
    submit();
    await vi.waitFor(() => {
      expect(find("#status").textContent).toContain("There is no website at acme.com.");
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
    await saved();
    button("Write a campaign from this").click();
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
    await saved();
    button("Write a campaign from this").click();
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

describe("pricing page", () => {
  const JOIN = "POST /api/waitlist";
  const open = (): Promise<void> => openPage(pricingHtml, () => import("../src/pricing/main"));
  const dialog = (): HTMLDialogElement => find("#waitlist") as HTMLDialogElement;
  function signUp(address: string): void {
    (find("[name=email]") as HTMLInputElement).value = address;
    find("#waitlist-form").dispatchEvent(new Event("submit", { cancelable: true }));
  }

  it("has a $0, a $5 and a $25 plan, and shows the environment", async () => {
    fakeApi({ "GET /api/health": health });
    await open();
    const plans = [...document.querySelectorAll<HTMLElement>(".plans li")].map((plan) => [
      plan.querySelector("h2")?.textContent,
      plan.querySelector(".price strong")?.textContent,
      plan.querySelector("button")?.dataset.plan,
      plan.querySelector("button")?.dataset.name,
    ]);
    expect(plans).toEqual([
      ["Free", "$0", "free", "Free"],
      ["Starter", "$5", "starter", "Starter"],
      ["Pro", "$25", "pro", "Pro"],
    ]);
    expect(dialog().open).toBe(false);
    await vi.waitFor(() => {
      expect(find("#env-badge").textContent).toBe("DEV");
    });
  });

  it.each([
    ["free", "Free"],
    ["starter", "Starter"],
    ["pro", "Pro"],
  ])("says that %s isn't ready and signs people up for it", async (plan, name) => {
    const calls = fakeApi({ "GET /api/health": health, [JOIN]: () => json({ plan }, 201) });
    await open();
    find(`[data-plan=${plan}]`).click();
    expect(dialog().open).toBe(true);
    expect(find("#waitlist-title").textContent).toBe(`The ${name} plan isn’t ready yet`);
    expect(calls).toEqual([]);

    signUp(" asha@acme.com ");
    await vi.waitFor(() => {
      expect(find("#waitlist-joined").hidden).toBe(false);
    });
    expect(calls).toEqual([JOIN]);
    expect(find("#waitlist-title").textContent).toBe("You’re on the list");
    expect(find("#waitlist-message").textContent).toBe(
      `We’ll email asha@acme.com when the ${name} plan opens.`,
    );
    expect(find("#waitlist-form").hidden).toBe(true);
    find("#waitlist-joined [data-close]").click();
    expect(dialog().open).toBe(false);
  });

  it("explains a refused address, and works when it is corrected", async () => {
    const calls = fakeApi({
      "GET /api/health": health,
      [JOIN]: [
        failure(400, "invalid_email", "Enter an email address like name@company.com."),
        () => json({ plan: "pro" }, 201),
      ],
    });
    await open();
    find("[data-plan=pro]").click();
    signUp("asha@acme");
    await vi.waitFor(() => {
      expect(find("#waitlist-problem").textContent).toContain("Enter an email address");
    });
    expect(find("#waitlist-problem").hidden).toBe(false);
    expect((find("#waitlist-form button") as HTMLButtonElement).disabled).toBe(false);
    signUp("asha@acme.com");
    await vi.waitFor(() => {
      expect(find("#waitlist-joined").hidden).toBe(false);
    });
    expect(calls).toEqual([JOIN, JOIN]);
  });

  it("starts fresh when another plan is chosen afterwards", async () => {
    fakeApi({ "GET /api/health": health, [JOIN]: () => json({ plan: "free" }, 201) });
    await open();
    find("[data-plan=free]").click();
    signUp("asha@acme.com");
    await vi.waitFor(() => {
      expect(find("#waitlist-joined").hidden).toBe(false);
    });
    find("#waitlist-joined [data-close]").click();
    find("[data-plan=pro]").click();
    expect(find("#waitlist-title").textContent).toBe("The Pro plan isn’t ready yet");
    expect(find("#waitlist-form").hidden).toBe(false);
    expect(find("#waitlist-joined").hidden).toBe(true);
  });

  it.each([
    ["the connection drops", () => Promise.reject(new TypeError("offline")), "No answer"],
    ["the answer has the wrong shape", () => json({ hello: 1 }), "Something went wrong"],
  ])("never claims success when %s", async (_name, answer: Answer, message) => {
    fakeApi({ "GET /api/health": health, [JOIN]: answer });
    await open();
    find("[data-plan=starter]").click();
    signUp("asha@acme.com");
    await vi.waitFor(() => {
      expect(find("#waitlist-problem").textContent).toContain(message);
    });
    expect(find("#waitlist-joined").hidden).toBe(true);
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
