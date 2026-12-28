/**
 * Typed client for /api/campaigns. Every response is validated at runtime
 * before use: never trust data from the network.
 */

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

/** A failure with a message that can be shown to the visitor. */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const UNEXPECTED = "Something went wrong. Please try again.";
/** Reading several pages or waiting for the AI takes much longer than a normal call. */
const TIMEOUT_MS = 150_000;

async function request(path: string, init: RequestInit = {}): Promise<Campaign> {
  let res: Response;
  try {
    res = await fetch(`/api/campaigns${path}`, {
      ...init,
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new ApiError(
      "network",
      "No answer from the server. Check your connection and try again.",
    );
  }
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const error = isRecord(data) && isRecord(data.error) ? data.error : {};
    throw new ApiError(text(error.code) || "unknown", text(error.message) || UNEXPECTED);
  }
  const campaign = parseCampaign(data);
  if (!campaign) throw new ApiError("bad_response", UNEXPECTED);
  return campaign;
}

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

const text = (value: unknown): string => (typeof value === "string" ? value : "");

const texts = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

const records = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter(isRecord) : [];

const isHttps = (value: unknown): boolean =>
  typeof value === "string" && URL.parse(value)?.protocol === "https:";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
