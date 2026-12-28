import { afterEach, describe, expect, it, vi } from "vitest";
import { dailyVisitorId } from "../worker/analytics";
import { rateLimitKey } from "../worker/api-proxy";
import worker from "../worker/index";

/** Builds a fake Env with controllable bindings. */
function makeEnv(
  options: {
    allow?: boolean;
    allowCampaign?: boolean;
    limiterThrows?: boolean;
    posthogKey?: string;
    backend?: (req: Request) => Promise<Response>;
  } = {},
) {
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
  const limit = vi.fn<(options: { key: string }) => Promise<{ success: boolean }>>(() =>
    options.limiterThrows
      ? Promise.reject(new Error("limiter down"))
      : Promise.resolve({ success: options.allow ?? true }),
  );
  const campaignLimit = vi.fn<(options: { key: string }) => Promise<{ success: boolean }>>(() =>
    Promise.resolve({ success: options.allowCampaign ?? true }),
  );
  const assets = vi.fn(() => Promise.resolve(new Response("asset")));
  const env = {
    APP_ENV: "local",
    API: { fetch: backend },
    API_RATE_LIMITER: { limit },
    CAMPAIGN_RATE_LIMITER: { limit: campaignLimit },
    ASSETS: { fetch: assets },
    POSTHOG_HOST: "https://us.i.posthog.com",
    POSTHOG_KEY: options.posthogKey,
  } as unknown as Env;
  return { env, backend, limit, campaignLimit, assets };
}

/** Work the Worker finishes after it has answered (ctx.waitUntil). */
const background: Promise<unknown>[] = [];

function call(
  env: Env,
  path: string,
  init?: RequestInit<IncomingRequestCfProperties>,
): Promise<Response> {
  const request = new Request<unknown, IncomingRequestCfProperties>(
    `https://profile-web.example.workers.dev${path}`,
    init,
  );
  const ctx = {
    waitUntil: (work: Promise<unknown>) => background.push(work),
  } as unknown as ExecutionContext;
  return worker.fetch(request, env, ctx);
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
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
    const body = await res.json<{ error: { code: string } }>();
    expect(body.error.code).toBe("bad_gateway");
    expect(JSON.stringify(body)).not.toContain("internal detail");
  });

  it("still serves the request when the rate limiter itself fails (fail open)", async () => {
    const { env, backend } = makeEnv({ limiterThrows: true });
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await call(env, "/api/profile");
    expect(res.status).toBe(200);
    expect(backend).toHaveBeenCalledOnce();
    expect(errors.mock.calls[0]?.[0]).toContain("rate_limiter_failed");
  });

  it("passes HEAD through to the backend", async () => {
    const { env, backend } = makeEnv({
      backend: () => Promise.resolve(new Response(null, { status: 200 })),
    });
    const res = await call(env, "/api/profile", { method: "HEAD" });
    expect(res.status).toBe(200);
    expect(backend.mock.calls[0]?.[0].method).toBe("HEAD");
  });

  it("rate-limits by client address", async () => {
    const { env, limit } = makeEnv();
    await call(env, "/api/profile", { headers: { "CF-Connecting-IP": "203.0.113.9" } });
    expect(limit.mock.calls[0]?.[0]).toEqual({ key: "ip4:203.0.113.9" });
  });

  it("serves non-API paths from static assets", async () => {
    const { env, assets, backend } = makeEnv();
    const res = await call(env, "/apiary");
    expect(await res.text()).toBe("asset");
    expect(assets).toHaveBeenCalledOnce();
    expect(backend).not.toHaveBeenCalled();
  });
});

describe("campaign POST", () => {
  const ORIGIN = "https://profile-web.example.workers.dev";
  const post = (env: Env, headers: Record<string, string>, body = '{"companyName":"Acme"}') =>
    call(env, "/api/campaigns", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body,
    });

  it("forwards the body from our own page, without cookies", async () => {
    const { env, backend, limit, campaignLimit } = makeEnv();
    const res = await post(env, { Origin: ORIGIN, Cookie: "session=secret" });
    expect(res.status).toBe(200);
    const forwarded = backend.mock.calls[0]?.[0];
    expect(forwarded?.method).toBe("POST");
    expect(await forwarded?.text()).toBe('{"companyName":"Acme"}');
    expect(forwarded?.headers.get("content-type")).toBe("application/json");
    expect(forwarded?.headers.get("cookie")).toBeNull();
    expect(campaignLimit).toHaveBeenCalledOnce();
    expect(limit).not.toHaveBeenCalled();
  });

  it.each([{}, { Origin: "https://evil.example" }, { Origin: "null" }])(
    "refuses a POST that is not from our own page: %j",
    async (headers) => {
      const { env, backend } = makeEnv();
      const res = await post(env, headers);
      expect(res.status).toBe(403);
      expect(backend).not.toHaveBeenCalled();
    },
  );

  it("has its own, stricter rate limit", async () => {
    const { env, backend } = makeEnv({ allowCampaign: false });
    expect((await post(env, { Origin: ORIGIN })).status).toBe(429);
    expect(backend).not.toHaveBeenCalled();
    expect((await call(env, "/api/campaigns/abc")).status).toBe(200);
  });

  it("refuses a large body", async () => {
    const { env, backend } = makeEnv();
    expect((await post(env, { Origin: ORIGIN }, "x".repeat(5000))).status).toBe(413);
    expect(backend).not.toHaveBeenCalled();
  });

  it("does not open POST on similar paths", async () => {
    const { env } = makeEnv();
    const res = await call(env, "/api/campaigns-old", {
      method: "POST",
      headers: { Origin: ORIGIN },
      body: "{}",
    });
    expect(res.status).toBe(405);
  });
});

describe("waitlist POST", () => {
  const ORIGIN = "https://profile-web.example.workers.dev";
  const join = (env: Env, origin = ORIGIN) =>
    call(env, "/api/waitlist", {
      method: "POST",
      headers: { Origin: origin, "CF-Connecting-IP": "203.0.113.9" },
      body: '{"email":"asha@acme.com","plan":"free"}',
    });

  it("is forwarded, with a strict limit that is counted apart from campaigns", async () => {
    const { env, backend, limit, campaignLimit } = makeEnv();
    expect((await join(env)).status).toBe(200);
    expect(await backend.mock.calls[0]?.[0].text()).toContain("asha@acme.com");
    expect(campaignLimit).toHaveBeenCalledWith({ key: "waitlist:ip4:203.0.113.9" });
    expect(limit).not.toHaveBeenCalled();
    expect((await join(makeEnv({ allowCampaign: false }).env)).status).toBe(429);
  });

  it("is refused from other websites, and can't be read", async () => {
    const { env, backend } = makeEnv();
    expect((await join(env, "https://evil.example")).status).toBe(403);
    const read = await call(env, "/api/waitlist");
    expect(read.status).toBe(405);
    expect(read.headers.get("allow")).toBe("POST");
    expect(backend).not.toHaveBeenCalled();
  });
});

describe("PostHog events", () => {
  const ORIGIN = "https://profile-web.example.workers.dev";
  const VISITOR = { "CF-Connecting-IP": "203.0.113.7", "User-Agent": "Mozilla/5.0 Test" };

  interface SentEvent {
    api_key: string;
    event: string;
    distinct_id: string;
    properties: Record<string, unknown>;
  }

  /** Records what would be sent to PostHog. */
  function fakePostHog(
    answer: () => Promise<Response> = () => Promise.resolve(new Response("{}")),
  ) {
    const sent: { url: string; body: SentEvent }[] = [];
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      sent.push({ url, body: JSON.parse(init.body as string) as SentEvent });
      return answer();
    });
    return sent;
  }
  const post = async (env: Env, path: string, body: unknown, headers = {}): Promise<Response> => {
    const res = await call(env, path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, ...VISITOR, ...headers },
      body: JSON.stringify(body),
    });
    await Promise.all(background.splice(0));
    return res;
  };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("counts a page view without any personal data, and without the backend", async () => {
    const sent = fakePostHog();
    const { env, backend, limit, campaignLimit } = makeEnv({ posthogKey: "phc_test" });
    const res = await post(env, "/api/events", {
      page: "/campaign",
      referrer: "https://www.google.com/search?q=private+words",
    });
    expect(res.status).toBe(204);
    expect(backend).not.toHaveBeenCalled();
    expect(limit).toHaveBeenCalledOnce();
    expect(campaignLimit).not.toHaveBeenCalled();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toBe("https://us.i.posthog.com/i/v0/e/");
    expect(sent[0]?.body).toMatchObject({
      api_key: "phc_test",
      event: "$pageview",
      properties: {
        environment: "local",
        $current_url: `${ORIGIN}/campaign`,
        $referring_domain: "www.google.com",
        $process_person_profile: false,
        $geoip_disable: true,
      },
    });
    expect(JSON.stringify(sent)).not.toMatch(/203\.0\.113|Mozilla|private/);
  });

  it("reports a website that was read, with its result", async () => {
    const sent = fakePostHog();
    const answer = { website: "https://acme.com/", research: { pages: [{}, {}] } };
    const { env } = makeEnv({
      posthogKey: "phc_test",
      backend: () => Promise.resolve(Response.json(answer, { status: 201 })),
    });
    const res = await post(env, "/api/campaigns", { website: "acme.com", companyName: "Acme" });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual(answer);
    expect(sent[0]?.body.event).toBe("website_read");
    expect(sent[0]?.body.properties).toMatchObject({
      outcome: "ok",
      status: 201,
      website: "acme.com",
      pages: 2,
    });
  });

  it("reports why something failed", async () => {
    const sent = fakePostHog();
    const { env } = makeEnv({
      posthogKey: "phc_test",
      backend: () =>
        Promise.resolve(Response.json({ error: { code: "ai_not_configured" } }, { status: 503 })),
    });
    await post(env, "/api/campaigns/abc/write", {});
    expect(sent[0]?.body).toMatchObject({
      event: "campaign_written",
      properties: { outcome: "ai_not_configured", status: 503, website: null },
    });
  });

  it.each([
    [201, { plan: "pro" }, { outcome: "ok", plan: "pro" }],
    [400, { error: { code: "invalid_email" } }, { outcome: "invalid_email", plan: null }],
  ])("reports a sign-up (%i) without the email address", async (status, answer, expected) => {
    const sent = fakePostHog();
    const { env } = makeEnv({
      posthogKey: "phc_test",
      backend: () => Promise.resolve(Response.json(answer, { status })),
    });
    // Whatever is in the request stays out, even an address in the wrong field.
    await post(env, "/api/waitlist", { email: "asha@acme.com", plan: "asha@acme.com" });
    expect(sent[0]?.body).toMatchObject({ event: "waitlist_joined", properties: expected });
    expect(JSON.stringify(sent)).not.toMatch(/asha|acme/);
  });

  it.each(["/", "/campaign", "/about", "/pricing"])("counts visits to %s", async (page) => {
    const sent = fakePostHog();
    await post(makeEnv({ posthogKey: "phc_test" }).env, "/api/events", { page });
    expect(sent[0]?.body.properties.$pathname).toBe(page);
  });

  it.each([
    ["no key is set", {}, {}],
    ["the visitor uses Global Privacy Control", { posthogKey: "phc_test" }, { "Sec-GPC": "1" }],
    ["the visitor uses Do Not Track", { posthogKey: "phc_test" }, { DNT: "1" }],
  ])("sends nothing when %s", async (_name, options, headers) => {
    const sent = fakePostHog();
    const { env } = makeEnv(options);
    expect((await post(env, "/api/events", { page: "/" }, headers)).status).toBe(204);
    expect((await post(env, "/api/campaigns", { website: "a.com" }, headers)).status).toBe(200);
    expect(sent).toEqual([]);
  });

  it.each([{ page: "/admin" }, { page: 1 }, "text", null])(
    "ignores a page view we do not know: %j",
    async (body) => {
      const sent = fakePostHog();
      const { env } = makeEnv({ posthogKey: "phc_test" });
      expect((await post(env, "/api/events", body)).status).toBe(204);
      expect(sent).toEqual([]);
    },
  );

  it("refuses events from other websites and other methods", async () => {
    const sent = fakePostHog();
    const { env } = makeEnv({ posthogKey: "phc_test" });
    const foreign = await post(
      env,
      "/api/events",
      { page: "/" },
      { Origin: "https://evil.example" },
    );
    expect(foreign.status).toBe(403);
    expect((await call(env, "/api/events")).status).toBe(405);
    expect(sent).toEqual([]);
  });

  it.each([
    ["is down", () => Promise.reject(new TypeError("offline"))],
    ["rejects the key", () => Promise.resolve(new Response("", { status: 401 }))],
  ])("keeps the site working when PostHog %s", async (_name, answer) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    fakePostHog(answer);
    const { env } = makeEnv({ posthogKey: "phc_test" });
    const res = await post(env, "/api/campaigns", { website: "acme.com" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ fullName: "Test" });
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0]?.[0])).not.toContain("phc_test");
  });

  it("recognises a visitor for one day only", async () => {
    const id = (day: string, ip = "203.0.113.7"): Promise<string> =>
      dailyVisitorId(
        new Request(ORIGIN, { headers: { ...VISITOR, "CF-Connecting-IP": ip } }),
        "phc_test",
        new Date(day),
      );
    const monday = await id("2026-12-28T01:00:00Z");
    expect(await id("2026-12-28T23:00:00Z")).toBe(monday);
    expect(await id("2026-12-29T01:00:00Z")).not.toBe(monday);
    expect(await id("2026-12-28T01:00:00Z", "203.0.113.8")).not.toBe(monday);
    expect(monday).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe("rateLimitKey", () => {
  it.each([
    [null, "ip:unknown"],
    ["203.0.113.9", "ip4:203.0.113.9"],
    ["2001:db8:abcd:12:1:2:3:4", "ip6:2001:db8:abcd:12::/64"],
    ["2001:DB8:abcd:12::5", "ip6:2001:db8:abcd:12::/64"],
    ["2001:db8::1", "ip6:2001:db8:0:0::/64"],
  ])("%s -> %s", (ip, expected) => {
    expect(rateLimitKey(ip)).toBe(expected);
  });

  it("puts every address of one IPv6 /64 in the same bucket", () => {
    expect(rateLimitKey("2001:db8:1:2:aaaa::1")).toBe(
      rateLimitKey("2001:db8:1:2:ffff:ffff:ffff:ffff"),
    );
  });
});
