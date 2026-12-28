// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { parseCampaign, type Campaign, type CampaignDraft } from "../src/campaign/api";
import {
  emailAsText,
  renderCampaign,
  renderResearch,
  withPlaceholders,
} from "../src/campaign/render";

const XSS = "<img src=x onerror=alert(1)>";

const draft: CampaignDraft = {
  company: { summary: XSS, sells: "Software", customers: "" },
  audience: { titles: ["Owner", "Manager"], industries: [], companySize: "1-20", locations: [] },
  angle: { name: "Empty chairs", pain: "No-shows", reason: "Reminders" },
  offer: { headline: "Free audit", description: "We check it", callToAction: "Worth a look?" },
  emails: [
    { waitDays: 0, subject: "empty chairs", body: `Hi {{first_name}} ${XSS}` },
    { waitDays: 3, subject: "", body: "Following up" },
    { waitDays: 4, subject: "last note", body: "Final one" },
  ],
  toConfirm: ["What does it cost?"],
};

const payload = {
  id: "abc",
  companyName: "Acme",
  website: "https://acme.com/",
  status: "ready",
  research: {
    nameFound: true,
    pages: [{ url: "https://acme.com/", title: XSS, headings: ["Hello"], text: XSS }],
  },
  draft,
};

const parsed = (): Campaign => {
  const campaign = parseCampaign(payload);
  if (!campaign) throw new Error("payload should parse");
  return campaign;
};

describe("parseCampaign", () => {
  it("accepts the API shape, with and without a draft", () => {
    expect(parsed().draft).toEqual(draft);
    expect(parseCampaign({ ...payload, draft: null })?.draft).toBeNull();
  });

  it("rejects other shapes and drops links that are not https", () => {
    expect(parseCampaign(null)).toBeNull();
    expect(parseCampaign({ id: "abc" })).toBeNull();
    const pages = [{ url: "javascript:alert(1)", title: "x", text: "x" }];
    expect(parseCampaign({ ...payload, research: { pages } })?.pages).toEqual([]);
  });
});

describe("rendering", () => {
  it("shows website and AI text as text, never as HTML", () => {
    const root = document.createElement("div");
    renderResearch(root, parsed());
    expect(root.querySelector("img")).toBeNull();
    expect(root.textContent).toContain(XSS);
    expect(root.querySelector("a")?.rel).toBe("noopener noreferrer");
    renderCampaign(root, parsed(), draft);
    expect(root.querySelector("img")).toBeNull();
    expect(root.textContent).toContain(XSS);
  });

  it("adds up the days and marks what still has to be filled in", () => {
    const root = document.createElement("div");
    renderCampaign(root, parsed(), draft);
    const days = [...root.querySelectorAll(".day")].map((node) => node.textContent);
    expect(days).toEqual(["Day 0", "Day 3", "Day 7"]);
    expect(root.querySelector("mark")?.textContent).toBe("first_name");
    expect(root.textContent).toContain("Reply in the same thread");
    expect(root.textContent).toContain("What does it cost?");
    expect(root.textContent).not.toContain("Customers today");
  });

  it("copies emails with their placeholders intact", () => {
    expect(emailAsText({ waitDays: 0, subject: "hi", body: "Hi {{first_name}}" })).toBe(
      "Subject: hi\n\nHi {{first_name}}",
    );
    expect(emailAsText({ waitDays: 3, subject: "", body: "Again" })).toBe("Again");
    expect(withPlaceholders("no fields")).toEqual(["no fields"]);
  });
});
