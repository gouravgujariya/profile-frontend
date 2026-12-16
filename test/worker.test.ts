import { describe, expect, it, vi } from "vitest";
import worker from "../worker/index";

/** Builds a fake Env with controllable bindings. */
function makeEnv(options: { allow?: boolean; backend?: (req: Request) => Promise<Response> } = {}) {
  const backend = vi.fn(
    options.backend ??
      (() =>
        Promise.resolve(
          Response.json(
            { fullName: "Test" },
            { headers: { "Cache-Control": "public, max-age=60", "Set-Cookie": "leak=1" } },
          ),
        )),
  );
  const limit = vi.fn(() => Promise.resolve({ success: options.allow ?? true }));
  const assets = vi.fn(() => Promise.resolve(new Response("asset")));
  const env = {
    APP_ENV: "local",
    API: { fetch: backend },
    API_RATE_LIMITER: { limit },
    ASSETS: { fetch: assets },
  } as unknown as Env;
  return { env, backend, limit, assets };
}

function call(
  env: Env,
  path: string,
  init?: RequestInit<IncomingRequestCfProperties>,
): Promise<Response> {
  const request = new Request<unknown, IncomingRequestCfProperties>(
    `https://profile-web.example.workers.dev${path}`,
    init,
  );
  return worker.fetch(request, env);
}

describe("API proxy", () => {
  it("forwards GET /api/* to the backend service binding", async () => {
    const { env, backend } = makeEnv();
    const res = await call(env, "/api/profile?x=1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ fullName: "Test" });
    const forwarded = backend.mock.calls[0]?.[0];
    expect(forwarded).toBeInstanceOf(Request);
    expect(new URL(forwarded?.url ?? "").pathname + new URL(forwarded?.url ?? "").search).toBe(
      "/api/profile?x=1",
    );
  });

  it("never forwards cookies or authorization to the backend", async () => {
    const { env, backend } = makeEnv();
    await call(env, "/api/profile", {
      headers: { Cookie: "session=secret", Authorization: "Bearer x", Accept: "application/json" },
    });
    const forwarded = backend.mock.calls[0]?.[0];
    expect(forwarded?.headers.get("cookie")).toBeNull();
    expect(forwarded?.headers.get("authorization")).toBeNull();
    expect(forwarded?.headers.get("accept")).toBe("application/json");
    expect(forwarded?.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("only passes allow-listed response headers back to the browser", async () => {
    const { env } = makeEnv();
    const res = await call(env, "/api/profile");
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
  });

  it("adds strict security headers to API responses", async () => {
    const { env } = makeEnv();
    const res = await call(env, "/api/profile");
    expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("strict-transport-security")).toContain("max-age=63072000");
  });

  it("rejects non-GET methods without calling the backend", async () => {
    const { env, backend } = makeEnv();
    const res = await call(env, "/api/profile", { method: "POST", body: "{}" });
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, HEAD");
    expect(backend).not.toHaveBeenCalled();
  });

  it("returns 429 when the rate limit is exceeded", async () => {
    const { env, backend } = makeEnv({ allow: false });
    const res = await call(env, "/api/profile", { headers: { "CF-Connecting-IP": "203.0.113.9" } });
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("60");
    expect(backend).not.toHaveBeenCalled();
  });

  it("returns 502 without leaking details when the backend throws", async () => {
    const { env } = makeEnv({ backend: () => Promise.reject(new Error("internal detail")) });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await call(env, "/api/profile");
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(text).not.toContain("internal detail");
  });

  it("serves non-API paths from static assets", async () => {
    const { env, assets, backend } = makeEnv();
    const res = await call(env, "/apiary");
    expect(await res.text()).toBe("asset");
    expect(assets).toHaveBeenCalledOnce();
    expect(backend).not.toHaveBeenCalled();
  });
});
