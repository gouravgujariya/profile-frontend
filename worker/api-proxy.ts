import { campaignEvent, capture, pageView, waitlistEvent } from "./analytics";
import { log } from "./logger";
import { withSecurityHeaders } from "./security-headers";

/**
 * Methods the public site may use. The backend enforces its own list too.
 * A POST must come from our own page. Campaigns cost money to create and
 * sign-ups fill a list, so both also have a stricter rate limit.
 */
const READ_METHODS: readonly string[] = ["GET", "HEAD"];
const CAMPAIGN_METHODS: readonly string[] = ["GET", "HEAD", "POST"];
const POST_ONLY: readonly string[] = ["POST"];
const EVENTS_PATH = "/api/events";
const WAITLIST_PATH = "/api/waitlist";
const CAMPAIGN_PATH = /^\/api\/campaigns(?:\/|$)/;
const MAX_BODY_CHARS = 4096;

/** Only these request headers are forwarded to the backend (no cookies, no auth). */
const FORWARDED_HEADERS = ["accept", "accept-language", "content-type", "if-none-match"] as const;

/** Only these response headers are passed back from the backend to the browser. */
const RETURNED_HEADERS = [
  "content-type",
  "cache-control",
  "etag",
  "x-request-id",
  "allow",
] as const;

/**
 * Rate-limit key for a client IP. IPv6 clients usually control a whole /64,
 * so they are limited per /64 prefix; IPv4 clients per address.
 */
export function rateLimitKey(ip: string | null): string {
  if (!ip) return "ip:unknown";
  if (!ip.includes(":")) return `ip4:${ip}`;
  const [head = ""] = ip.split("::");
  const groups = head.split(":").filter(Boolean);
  // Pad the leading groups that precede "::" so the /64 is always 4 groups.
  const prefix = [...groups, "0", "0", "0", "0"].slice(0, 4).join(":").toLowerCase();
  return `ip6:${prefix}::/64`;
}

/**
 * Forwards an /api/* request to the backend Worker through the private
 * service binding, after method checks and per-client rate limiting.
 */
export async function handleApiRequest(
  request: Request<unknown, IncomingRequestCfProperties>,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> {
  const requestId = crypto.randomUUID();
  const url = new URL(request.url);

  const isEvent = url.pathname === EVENTS_PATH;
  const isCampaign = CAMPAIGN_PATH.test(url.pathname);
  const isWaitlist = url.pathname === WAITLIST_PATH;
  const methods = isEvent || isWaitlist ? POST_ONLY : isCampaign ? CAMPAIGN_METHODS : READ_METHODS;
  if (!methods.includes(request.method)) {
    return jsonError(405, "method_not_allowed", "Method not allowed", requestId, {
      Allow: methods.join(", "),
    });
  }
  const isPost = request.method === "POST";
  // Browsers always send Origin with a POST, so another site can't submit for a visitor.
  if (isPost && request.headers.get("Origin") !== url.origin) {
    return jsonError(403, "forbidden_origin", "Use the form on this website", requestId);
  }

  // Fail open: if the rate limiter itself errors, serve the request rather
  // than take the site down, and log it so it can be investigated.
  try {
    const strict = isPost && (isCampaign || isWaitlist);
    const limiter = strict ? env.CAMPAIGN_RATE_LIMITER : env.API_RATE_LIMITER;
    const client = rateLimitKey(request.headers.get("CF-Connecting-IP"));
    // Sign-ups are counted apart, so reading websites never blocks signing up.
    const { success } = await limiter.limit({ key: isWaitlist ? `waitlist:${client}` : client });
    if (!success) {
      log("warn", "rate_limited", { requestId, path: url.pathname });
      return jsonError(429, "rate_limited", "Too many requests. Wait a minute.", requestId, {
        "Retry-After": "60",
      });
    }
  } catch (error) {
    log("error", "rate_limiter_failed", { requestId, error: errorMessage(error) });
  }

  let body: string | null = null;
  if (isPost) {
    const tooLarge = Number(request.headers.get("Content-Length") ?? 0) > MAX_BODY_CHARS;
    body = tooLarge ? null : await request.text();
    if (body === null || body.length > MAX_BODY_CHARS) {
      return jsonError(413, "too_large", "The request is too large", requestId);
    }
  }

  // Page views stop here: the backend never sees them.
  if (isEvent) {
    const view = pageView(body ?? "", url.origin);
    if (view) ctx.waitUntil(capture(request, env, "$pageview", view));
    return withSecurityHeaders(
      new Response(null, { status: 204, headers: { "X-Request-Id": requestId } }),
    );
  }

  const startedAt = Date.now();
  const headers = new Headers({ "X-Request-Id": requestId });
  for (const name of FORWARDED_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  // The hostname is ignored by service bindings; only path + query matter.
  const backendRequest = new Request(`https://profile-api.internal${url.pathname}${url.search}`, {
    method: request.method,
    headers,
    body,
  });

  let backendResponse: Response;
  try {
    backendResponse = await env.API.fetch(backendRequest);
  } catch (error) {
    log("error", "backend_unreachable", {
      requestId,
      path: url.pathname,
      error: errorMessage(error),
    });
    return jsonError(502, "bad_gateway", "Service temporarily unavailable", requestId);
  }

  let responseBody: string | ReadableStream | null = backendResponse.body;
  if (isPost) {
    const { status } = backendResponse;
    responseBody = await backendResponse.text();
    const { event, properties } = isWaitlist
      ? waitlistEvent(status, responseBody)
      : campaignEvent(url.pathname, body ?? "", status, responseBody, Date.now() - startedAt);
    ctx.waitUntil(capture(request, env, event, properties));
  }

  const responseHeaders = new Headers();
  for (const name of RETURNED_HEADERS) {
    const value = backendResponse.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }
  responseHeaders.set("X-Request-Id", requestId);
  return withSecurityHeaders(
    new Response(responseBody, {
      status: backendResponse.status,
      headers: responseHeaders,
    }),
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function jsonError(
  status: number,
  code: string,
  message: string,
  requestId: string,
  extraHeaders: Record<string, string> = {},
): Response {
  return withSecurityHeaders(
    Response.json(
      { error: { code, message, requestId } },
      {
        status,
        headers: { "Cache-Control": "no-store", "X-Request-Id": requestId, ...extraHeaders },
      },
    ),
  );
}
