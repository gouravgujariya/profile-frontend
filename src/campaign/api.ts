/**
 * Typed client for /api/campaigns. Every response is validated at runtime
 * before use: never trust data from the network.
 */
import { isRecord, requestJson, text } from "../http";

export interface ResearchPage {
  url: string;
  title: string;
  description: string;
  headings: string[];
  text: string;
}

export interface CampaignEmail {
  waitDays: number;
  subject: string;
  body: string;
}

export interface CampaignDraft {
  company: { summary: string; sells: string; customers: string };
  audience: { titles: string[]; industries: string[]; companySize: string; locations: string[] };
  angle: { name: string; pain: string; reason: string };
  offer: { headline: string; description: string; callToAction: string };
  emails: CampaignEmail[];
  toConfirm: string[];
}

export interface Campaign {
  id: string;
  companyName: string;
  website: string;
  status: string;
  nameFound: boolean;
  pages: ResearchPage[];
  draft: CampaignDraft | null;
  createdAt: string;
}

/** Reading several pages or waiting for the AI takes much longer than a normal call. */
const TIMEOUT_MS = 150_000;

const request = (path: string, init: RequestInit = {}): Promise<Campaign> =>
  requestJson(`/api/campaigns${path}`, init, TIMEOUT_MS, parseCampaign);

export const createCampaign = (companyName: string, website: string): Promise<Campaign> =>
  request("", { method: "POST", body: JSON.stringify({ companyName, website }) });

export const writeCampaign = (id: string): Promise<Campaign> =>
  request(`/${encodeURIComponent(id)}/write`, { method: "POST" });

export const fetchCampaign = (id: string): Promise<Campaign> =>
  request(`/${encodeURIComponent(id)}`);

/** Validates and normalises an API payload. Returns null if the shape is wrong. */
export function parseCampaign(data: unknown): Campaign | null {
  if (!isRecord(data) || !isRecord(data.research)) return null;
  const { id, companyName, website, status, research } = data;
  if (typeof id !== "string" || typeof companyName !== "string" || typeof status !== "string") {
    return null;
  }
  return {
    id,
    companyName,
    website: text(website),
    status,
    nameFound: research.nameFound !== false,
    pages: records(research.pages)
      .filter((page) => isHttps(page.url))
      .map((page) => ({
        url: text(page.url),
        title: text(page.title),
        description: text(page.description),
        headings: texts(page.headings),
        text: text(page.text),
      })),
    draft: parseDraft(data.draft),
    createdAt: text(data.createdAt),
  };
}

function parseDraft(data: unknown): CampaignDraft | null {
  if (!isRecord(data)) return null;
  const { company, audience, angle, offer } = data;
  if (!isRecord(company) || !isRecord(audience) || !isRecord(angle) || !isRecord(offer)) {
    return null;
  }
  return {
    company: {
      summary: text(company.summary),
      sells: text(company.sells),
      customers: text(company.customers),
    },
    audience: {
      titles: texts(audience.titles),
      industries: texts(audience.industries),
      companySize: text(audience.companySize),
      locations: texts(audience.locations),
    },
    angle: { name: text(angle.name), pain: text(angle.pain), reason: text(angle.reason) },
    offer: {
      headline: text(offer.headline),
      description: text(offer.description),
      callToAction: text(offer.callToAction),
    },
    emails: records(data.emails).map((email) => ({
      waitDays: typeof email.waitDays === "number" ? email.waitDays : 0,
      subject: text(email.subject),
      body: text(email.body),
    })),
    toConfirm: texts(data.toConfirm),
  };
}

const texts = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

const records = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter(isRecord) : [];

const isHttps = (value: unknown): boolean =>
  typeof value === "string" && URL.parse(value)?.protocol === "https:";
