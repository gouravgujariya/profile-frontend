import { readFile } from "node:fs/promises";
import { chromium, type Browser, type Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startStack, type Stack } from "./stack";

let stack: Stack;
let browser: Browser;
let page: Page;
/** Script errors and anything the content security policy blocked. */
let problems: string[];

const cleanUp: (() => Promise<void>)[] = [];

beforeAll(async () => {
  stack = await startStack();
  cleanUp.push(stack.stop);
  // The Chrome that is already installed (also on GitHub's runners): no download.
  browser = await chromium.launch({ channel: "chrome" });
  cleanUp.push(() => browser.close());
});

afterAll(async () => {
  for (const stop of cleanUp.reverse()) await stop();
});

beforeEach(async () => {
  problems = [];
  page = await browser.newPage();
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    const text = message.text();
    if (message.type() === "error" && !text.startsWith("Failed to load resource")) {
      problems.push(text);
    }
  });
});

afterEach(async () => {
  await page.close();
  expect(problems).toEqual([]);
});

const post = (path: string, origin: string, body: unknown = {}): Promise<Response> =>
  fetch(stack.url + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify(body),
  });

async function readWebsite(website: string, company = ""): Promise<void> {
  await page.goto(`${stack.url}/campaign`);
  await page.getByLabel("Website", { exact: true }).fill(website);
  await page.getByLabel("Company name").fill(company);
  await page.getByRole("button", { name: "Read website" }).click();
}

describe("profile page", () => {
  it("shows the profile stored in the database", async () => {
    await page.goto(stack.url);
    await page.getByRole("heading", { name: "Gourav Gujariya" }).waitFor();
    const link = page.getByRole("link", { name: "GitHub" });
    expect(await link.getAttribute("href")).toBe("https://github.com/gouravgujariya");
    await page.getByText("LOCAL", { exact: true }).waitFor();
  });
});

describe("website page", () => {
  it("reads and saves a website, then writes three emails and pays for the AI once", async () => {
    await readWebsite("brightchair.com");
    await page.getByText("The website exists and its data is saved").waitFor();
    await page.getByRole("heading", { name: "Brightchair", exact: true }).waitFor();
    expect(await page.locator(".research summary").allTextContents()).toEqual([
      "Brightchair: scheduling for dental clinics",
      "About Brightchair",
    ]);
    expect(stack.aiRequests).toHaveLength(0);

    await page.getByRole("button", { name: "Write a campaign from this" }).click();
    await page.getByRole("heading", { name: "Campaign for Brightchair" }).waitFor();
    expect(await page.locator(".day").allTextContents()).toEqual(["Day 0", "Day 3", "Day 7"]);
    await page.getByText("What does it cost?").waitFor();
    expect(stack.aiRequests).toHaveLength(1);
    expect(stack.aiRequests[0]).toContain("offers the slot to your waiting list");

    // The address now holds the campaign: a refresh shows it again for free.
    await page.reload();
    await page.getByRole("heading", { name: "Campaign for Brightchair" }).waitFor();
    expect(stack.aiRequests).toHaveLength(1);
  });

  it("reads a website that needs JavaScript, and gives the data back later", async () => {
    await readWebsite("kiteboard.com", "Kiteboard");
    await page.getByText("shared whiteboard for remote product teams").first().waitFor();

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: "Download the data" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("kiteboard.com.json");
    const file = await readFile(await download.path(), "utf8");
    expect(JSON.parse(file)).toMatchObject({
      companyName: "Kiteboard",
      website: "https://kiteboard.com/",
      pages: [{ title: "Kiteboard", headings: ["Plan together"] }],
    });

    await page.goto(`${stack.url}/campaign`);
    await page.getByRole("link", { name: "Kiteboard" }).click();
    await page.getByText("The website exists and its data is saved").waitFor();
  });

  it.each([
    ["does not exist", "no-such-website.com", "There is no website at no-such-website.com"],
    ["refuses to be read", "blocked-site.com", "it refused the request (HTTP 403)"],
  ])("explains a website that %s", async (_name, website, message) => {
    await readWebsite(website);
    await page.getByText(message).waitFor();
    expect(await page.locator("#result").isVisible()).toBe(false);
  });
});

describe("about and pricing", () => {
  it("can be reached from the profile, and lead to the tool", async () => {
    await page.goto(stack.url);
    await page.getByRole("link", { name: "See what I’m building" }).click();
    await page.getByRole("heading", { name: "10 steps from a website" }).waitFor();
    await page.getByRole("navigation").getByRole("link", { name: "Pricing" }).click();
    await page.getByRole("heading", { name: "Pricing", level: 1 }).waitFor();
    expect(await page.locator(".price strong").allTextContents()).toEqual(["$0", "$5", "$25"]);
    await page.getByRole("link", { name: "Read a website" }).click();
    await page.getByRole("button", { name: "Read website" }).waitFor();
  });

  it("uses its own font, not one from another website", async () => {
    await page.goto(`${stack.url}/about`);
    const loaded = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].map((font) => `${font.family} ${font.status}`);
    });
    expect(loaded).toEqual(["Manrope loaded"]);
  });

  it("lets visitors stop the moving balls, and has none for less motion", async () => {
    await page.goto(`${stack.url}/about`);
    const picture = (): Promise<string> =>
      page.locator("canvas").evaluate((canvas) => (canvas as HTMLCanvasElement).toDataURL());
    const moves = async (): Promise<boolean> => {
      const before = await picture();
      await page.waitForTimeout(300);
      return (await picture()) !== before;
    };
    expect(await moves()).toBe(true);
    await page.getByRole("button", { name: "Pause motion" }).click();
    await page.getByRole("button", { name: "Play motion" }).waitFor();
    expect(await moves()).toBe(false);
    await page.getByRole("button", { name: "Play motion" }).click();
    expect(await moves()).toBe(true);

    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.getByRole("button", { name: "Pause motion" }).waitFor({ state: "hidden" });
    expect(await moves()).toBe(false);
  });

  it("says a plan isn't ready and signs the visitor up for it", async () => {
    await page.goto(`${stack.url}/pricing`);
    await page.getByRole("button", { name: "Choose Starter" }).click();
    const dialog = page.getByRole("dialog", { name: "The Starter plan isn’t ready yet" });
    await dialog.waitFor();
    // The browser accepts this address; the backend does not.
    await dialog.getByLabel("Email").fill("asha@acme");
    await dialog.getByRole("button", { name: "Sign up" }).click();
    await page.getByText("Enter an email address like name@company.com.").waitFor();
    await page.getByLabel("Email").fill("asha@acme.com");
    await page.getByRole("button", { name: "Sign up" }).click();
    await page.getByText("We’ll email asha@acme.com when the Starter plan opens.").waitFor();
    await page.getByRole("button", { name: "Done" }).click();
    expect(await page.locator("#waitlist").isVisible()).toBe(false);

    const list = await fetch(`${stack.url}/api/waitlist`);
    expect(list.status).toBe(405);
    expect((await post("/api/waitlist", "https://evil.example")).status).toBe(403);
  });

  it("closes with the Escape key, without signing up", async () => {
    await page.goto(`${stack.url}/pricing`);
    await page.getByRole("button", { name: "Choose Free" }).click();
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
  });
});

describe("whole site", () => {
  it.each(["/", "/campaign", "/about", "/pricing"])("%s fits a phone screen", async (path) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(stack.url + path);
    await page.getByRole("heading", { level: 1 }).waitFor();
    const extra = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(extra).toBeLessThanOrEqual(0);
  });

  it("lets only our own page create campaigns, and nothing else accept writes", async () => {
    expect((await post("/api/campaigns", "https://evil.example")).status).toBe(403);
    expect((await post("/api/profile", stack.url)).status).toBe(405);
    const unknown = await fetch(`${stack.url}/api/campaigns/${crypto.randomUUID()}`);
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toMatchObject({ error: { message: "Campaign not found" } });
  });

  // Keep this test last: it uses up the limit for a minute.
  it("stops someone who submits the form again and again", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 12; i += 1) {
      statuses.push((await post("/api/campaigns", stack.url)).status);
    }
    expect(statuses[0]).toBe(400);
    expect(statuses.at(-1)).toBe(429);
    expect((await fetch(`${stack.url}/api/profile`)).status).toBe(200);
    expect((await post("/api/waitlist", stack.url)).status).toBe(400);
  });
});
