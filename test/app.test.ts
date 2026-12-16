// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { parseProfile } from "../src/api";
import { initials, renderEnvBadge, renderProfile } from "../src/render";

describe("parseProfile", () => {
  it("rejects payloads with the wrong shape", () => {
    expect(parseProfile(null)).toBeNull();
    expect(parseProfile({ fullName: 1 })).toBeNull();
    expect(parseProfile([])).toBeNull();
  });

  it("drops links that are not https", () => {
    const profile = parseProfile({
      fullName: "A B",
      headline: "h",
      bio: "b",
      links: [
        { label: "ok", url: "https://example.com" },
        { label: "js", url: "javascript:alert(1)" },
        { label: "http", url: "http://example.com" },
        "junk",
      ],
    });
    expect(profile?.links).toEqual([{ label: "ok", url: "https://example.com" }]);
  });
});

describe("renderProfile", () => {
  it("renders untrusted text as text, never as HTML", () => {
    const root = document.createElement("main");
    renderProfile(root, {
      fullName: "<img src=x onerror=alert(1)>",
      headline: "Engineer",
      bio: "<script>alert(1)</script>",
      location: null,
      links: [{ label: "GitHub", url: "https://github.com/x" }],
    });
    expect(root.querySelector("img")).toBeNull();
    expect(root.querySelector("script")).toBeNull();
    expect(root.querySelector("h1")?.textContent).toBe("<img src=x onerror=alert(1)>");
    const link = root.querySelector("a");
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link?.getAttribute("href")).toBe("https://github.com/x");
  });
});

describe("helpers", () => {
  it("computes initials", () => {
    expect(initials("Gourav Gujariya")).toBe("GG");
    expect(initials("  single  ")).toBe("S");
  });

  it("shows the environment badge everywhere except release", () => {
    const badge = document.createElement("div");
    renderEnvBadge(badge, "uat");
    expect(badge.hidden).toBe(false);
    expect(badge.textContent).toBe("UAT");
    renderEnvBadge(badge, "release");
    expect(badge.hidden).toBe(true);
  });
});
