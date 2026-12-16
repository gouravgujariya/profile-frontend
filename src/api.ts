/**
 * Typed client for the backend API (same origin, via the frontend Worker).
 * Every response is validated at runtime: never trust data from the network.
 */

export interface ProfileLink {
  label: string;
  url: string;
}

export interface Profile {
  fullName: string;
  headline: string;
  bio: string;
  location: string | null;
  links: ProfileLink[];
}

export interface Health {
  status: string;
  env: string;
}

const TIMEOUT_MS = 8000;

async function getJson(path: string): Promise<unknown> {
  const res = await fetch(path, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Request to ${path} failed with ${String(res.status)}`);
  return res.json();
}

export async function fetchProfile(): Promise<Profile | null> {
  return parseProfile(await getJson("/api/profile"));
}

export async function fetchHealth(): Promise<Health | null> {
  const data = await getJson("/api/health");
  if (isRecord(data) && typeof data.status === "string" && typeof data.env === "string") {
    return { status: data.status, env: data.env };
  }
  return null;
}

/** Validates and normalises an API payload. Returns null if the shape is wrong. */
export function parseProfile(data: unknown): Profile | null {
  if (!isRecord(data)) return null;
  const { fullName, headline, bio, location, links } = data;
  if (typeof fullName !== "string" || typeof headline !== "string" || typeof bio !== "string") {
    return null;
  }
  return {
    fullName,
    headline,
    bio,
    location: typeof location === "string" ? location : null,
    links: Array.isArray(links) ? links.filter(isSafeLink) : [],
  };
}

function isSafeLink(value: unknown): value is ProfileLink {
  if (!isRecord(value) || typeof value.label !== "string" || typeof value.url !== "string") {
    return false;
  }
  try {
    return new URL(value.url).protocol === "https:";
  } catch {
    return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
