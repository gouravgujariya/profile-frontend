import { log } from "./logger";

/**
 * Sends product events to PostHog from the Worker, so the browser loads no
 * third-party script and gets no cookie. Off until POSTHOG_KEY is set.
 *
 * Privacy: no IP address, user agent or name is sent. A visitor is a random-looking
 * id that changes every day, so visits can be counted but not followed over time.
 */

const TIMEOUT_MS = 5_000;
/** Pages the browser may report; anything else is ignored. */
const PAGES = new Set(["/", "/campaign", "/about", "/pricing"]);

type Properties = Record<string, string | number | boolean | null>;

/** Global Privacy Control and Do Not Track are browser settings that say "no". */
const optedOut = (request: Request): boolean =>
  request.headers.get("Sec-GPC") === "1" || request.headers.get("DNT") === "1";

/** Same visitor + same day → same id. The key makes it impossible to recompute. */
export async function dailyVisitorId(request: Request, key: string, now: Date): Promise<string> {
  const parts = [
    now.toISOString().slice(0, 10),
    request.headers.get("CF-Connecting-IP") ?? "",
    request.headers.get("User-Agent") ?? "",
    key,
  ];
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(parts.join("\n")));
  return [...new Uint8Array(digest).slice(0, 16)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** Never throws: monitoring must not be able to break the site. */
export async function capture(
  request: Request<unknown, IncomingRequestCfProperties>,
  env: Env,
  event: string,
  properties: Properties,
): Promise<void> {
  const key = env.POSTHOG_KEY;
  if (!key || optedOut(request)) return;
  try {
    const response = await fetch(`${env.POSTHOG_HOST}/i/v0/e/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      body: JSON.stringify({
        api_key: key,
        event,
        distinct_id: await dailyVisitorId(request, key, new Date()),
        properties: {
          ...properties,
          environment: env.APP_ENV,
          $geoip_country_code: request.cf?.country ?? null,
          // Without these PostHog would locate our Worker and create a person.
          $geoip_disable: true,
          $process_person_profile: false,
        },
      }),
    });
    await response.body?.cancel();
    if (!response.ok) log("warn", "analytics_rejected", { event, status: response.status });
  } catch (error) {
    log("warn", "analytics_failed", {
      event,
      error: error instanceof Error ? error.name : "unknown",
    });
  }
}

/** The page view sent by src/pageview.ts, or null when it is not one of our pages. */
export function pageView(body: string, origin: string): Properties | null {
  const data = parseRecord(body);
  if (typeof data?.page !== "string" || !PAGES.has(data.page)) return null;
  const referrer = typeof data.referrer === "string" ? URL.parse(data.referrer) : null;
  return {
    $current_url: origin + data.page,
    $pathname: data.page,
    // Only the site someone came from, never the full address.
    $referring_domain: referrer && referrer.origin !== origin ? referrer.hostname : null,
  };
}

/** Describes what happened to a website read or a campaign, from the API's answer. */
export function campaignEvent(
  path: string,
  requestBody: string,
  status: number,
  responseBody: string,
  durationMs: number,
): { event: string; properties: Properties } {
  const answer = parseRecord(responseBody);
  const research = isRecord(answer?.research) ? answer.research : {};
  const website = answer?.website ?? parseRecord(requestBody)?.website;
  return {
    event: path.endsWith("/write") ? "campaign_written" : "website_read",
    properties: {
      outcome: outcome(status, answer),
      status,
      duration_ms: durationMs,
      website: typeof website === "string" ? hostname(website) : null,
      pages: Array.isArray(research.pages) ? research.pages.length : 0,
    },
  };
}

/**
 * Describes a sign-up for a plan. The plan is taken from the API's answer and the
 * request is not even looked at, because it holds the visitor's email address.
 */
export function waitlistEvent(
  status: number,
  responseBody: string,
): { event: string; properties: Properties } {
  const answer = parseRecord(responseBody);
  return {
    event: "waitlist_joined",
    properties: {
      outcome: outcome(status, answer),
      status,
      plan: status < 400 && typeof answer?.plan === "string" ? answer.plan : null,
    },
  };
}

function outcome(status: number, answer: Record<string, unknown> | null): string {
  if (status < 400) return "ok";
  const code = isRecord(answer?.error) ? answer.error.code : null;
  return typeof code === "string" ? code : "unknown";
}

function hostname(website: string): string | null {
  const url = URL.parse(website) ?? URL.parse(`https://${website}`);
  return url?.hostname ? url.hostname.slice(0, 253) : null;
}

function parseRecord(json: string): Record<string, unknown> | null {
  try {
    const data: unknown = JSON.parse(json);
    return isRecord(data) ? data : null;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
