import { log } from "./logger";
import { withSecurityHeaders } from "./security-headers";

/** Methods the public site may use. The backend enforces its own list too. */
const ALLOWED_METHODS = new Set(["GET", "HEAD"]);

/** Only these request headers are forwarded to the backend (no cookies, no auth). */
const FORWARDED_HEADERS = ["accept", "accept-language", "if-none-match"] as const;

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
export async function handleApiRequest(request: Request, env: Env): Promise<Response> {
  const requestId = crypto.randomUUID();
  const url = new URL(request.url);

  if (!ALLOWED_METHODS.has(request.method)) {
    return jsonError(405, "method_not_allowed", "Method not allowed", requestId, {
      Allow: "GET, HEAD",
    });
  }

  // Fail open: if the rate limiter itself errors, serve the request rather
  // than take the site down, and log it so it can be investigated.
  try {
    const { success } = await env.API_RATE_LIMITER.limit({
      key: rateLimitKey(request.headers.get("CF-Connecting-IP")),
    });
    if (!success) {
      log("warn", "rate_limited", { requestId, path: url.pathname });
      return jsonError(429, "rate_limited", "Too many requests", requestId, {
        "Retry-After": "60",
      });
    }
  } catch (error) {
    log("error", "rate_limiter_failed", { requestId, error: errorMessage(error) });
  }

  const headers = new Headers({ "X-Request-Id": requestId });
  for (const name of FORWARDED_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  // The hostname is ignored by service bindings; only path + query matter.
  const backendRequest = new Request(`https://profile-api.internal${url.pathname}${url.search}`, {
    method: request.method,
    headers,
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

  const responseHeaders = new Headers();
  for (const name of RETURNED_HEADERS) {
    const value = backendResponse.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }
  responseHeaders.set("X-Request-Id", requestId);
  return withSecurityHeaders(
    new Response(backendResponse.body, {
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
