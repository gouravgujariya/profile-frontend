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
 * Forwards an /api/* request to the backend Worker through the private
 * service binding, after method checks and per-IP rate limiting.
 */
export async function handleApiRequest(request: Request, env: Env): Promise<Response> {
  const requestId = crypto.randomUUID();
  const url = new URL(request.url);

  if (!ALLOWED_METHODS.has(request.method)) {
    return jsonError(405, "method_not_allowed", "Method not allowed", requestId, {
      Allow: "GET, HEAD",
    });
  }

  const clientIp = request.headers.get("CF-Connecting-IP") ?? "unknown";
  const { success } = await env.API_RATE_LIMITER.limit({ key: clientIp });
  if (!success) {
    log("warn", "rate_limited", { requestId, path: url.pathname });
    return jsonError(429, "rate_limited", "Too many requests", requestId, { "Retry-After": "60" });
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

  try {
    const backendResponse = await env.API.fetch(backendRequest);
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
  } catch (error) {
    log("error", "backend_unreachable", {
      requestId,
      path: url.pathname,
      error: error instanceof Error ? error.message : String(error),
    });
    return jsonError(502, "bad_gateway", "Service temporarily unavailable", requestId);
  }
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
