/** Guards the files that decide what gets deployed: wrangler.jsonc and the pages. */
import { describe, expect, it } from "vitest";
import { experimental_readRawConfig } from "wrangler";
import aboutPage from "../about.html?raw";
import campaignPage from "../campaign.html?raw";
import profilePage from "../index.html?raw";
import pricingPage from "../pricing.html?raw";
import viteConfig from "../vite.config";

const { rawConfig } = experimental_readRawConfig({ config: "wrangler.jsonc" });
const environments = Object.entries(rawConfig.env ?? {});

describe("wrangler.jsonc", () => {
  it("has exactly the three environments", () => {
    expect(environments.map(([name]) => name).sort()).toEqual(["dev", "release", "uat"]);
  });

  it.each(environments)("%s talks to its own backend only", (name, config) => {
    expect(config.vars?.APP_ENV).toBe(name);
    expect(config.services).toEqual([
      expect.objectContaining({ binding: "API", service: `profile-api-${name}` }),
    ]);
  });

  it.each(environments)("%s limits normal calls, and paid ones more strictly", (_name, config) => {
    const limits = new Map(config.ratelimits?.map((limit) => [limit.name, limit.simple.limit]));
    const api = limits.get("API_RATE_LIMITER") ?? 0;
    const campaign = limits.get("CAMPAIGN_RATE_LIMITER") ?? 0;
    expect(campaign).toBeGreaterThan(0);
    expect(campaign).toBeLessThanOrEqual(20);
    expect(api).toBeGreaterThan(campaign);
  });

  it("sends events to a PostHog cloud region, with the key kept out of the file", () => {
    for (const [, config] of environments) {
      expect(config.vars?.POSTHOG_HOST).toMatch(/^https:\/\/(?:us|eu)\.i\.posthog\.com$/);
      expect(Object.keys(config.vars ?? {})).not.toContain("POSTHOG_KEY");
    }
  });

  it("gives every rate limiter its own counter", () => {
    const ids = [rawConfig, ...environments.map(([, config]) => config)].flatMap(
      (config) => config.ratelimits?.map((limit) => limit.namespace_id) ?? [],
    );
    expect(ids).toHaveLength(8);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("pages", () => {
  const pages = [
    ["index.html", profilePage],
    ["campaign.html", campaignPage],
    ["about.html", aboutPage],
    ["pricing.html", pricingPage],
  ] as const;

  it("are all part of the build", () => {
    expect(viteConfig.build?.rolldownOptions?.input).toEqual(pages.map(([name]) => name));
  });

  // The CSP blocks these in production only, so a mistake would pass `npm run dev`.
  it.each(pages)("%s has nothing the content security policy would block", (_name, page) => {
    expect(page).not.toMatch(/<style|\sstyle=|\son[a-z]+=/i);
    expect(page).not.toMatch(/<script(?![^>]*\ssrc="\/)/i);
    expect(page).not.toMatch(/(?:src|href)="(?:https?:)?\/\//i);
  });

  it.each(pages)("%s reports its page views", (_name, page) => {
    expect(page).toContain('src="/src/pageview.ts"');
  });

  it("keeps the campaign tool out of search engines, and the other pages in", () => {
    const hidden = pages.filter(([, page]) => page.includes('content="noindex"'));
    expect(hidden.map(([name]) => name)).toEqual(["campaign.html"]);
  });

  it("have the same footer", () => {
    const footer = (page: string): string => /<footer[^]*<\/footer>/.exec(page)?.[0] ?? "";
    expect(footer(aboutPage)).toContain("A for Analytics");
    expect(footer(campaignPage)).toBe(footer(aboutPage));
    expect(footer(pricingPage)).toBe(footer(aboutPage));
  });

  it("say honestly how many of the 10 steps work", () => {
    const states = [...aboutPage.matchAll(/class="state (\w+)">([^<]+)</g)];
    expect(states).toHaveLength(10);
    // When a step opens, change its label and the heading together.
    expect(states.filter(([, state]) => state === "now")).toHaveLength(1);
    expect(aboutPage).toContain("<span>One works today.</span>");
    const labels = states.map(([, state = "", label = ""]) => `${state}: ${label}`);
    expect(new Set(labels)).toEqual(
      new Set(["now: Works today", "testing: In testing", "planned: Planned"]),
    );
  });

  it("have the same menu, with the current page marked", () => {
    const menu = (page: string): string => /<header[^]*<\/header>/.exec(page)?.[0] ?? "";
    const current = ' aria-current="page"';
    for (const [path, page] of [
      ["/campaign", campaignPage],
      ["/about", aboutPage],
      ["/pricing", pricingPage],
    ] as const) {
      expect(menu(page)).toContain(`href="${path}"${current}`);
      expect(menu(page).replace(current, "")).toBe(menu(aboutPage).replace(current, ""));
    }
    expect(profilePage).toContain('href="/about"');
  });
});
