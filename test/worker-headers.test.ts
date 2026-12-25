import { describe, expect, it } from "vitest";
import headersFile from "../public/_headers?raw";
import { API_SECURITY_HEADERS, SHARED_HEADER_NAMES } from "../worker/security-headers";

/** Parses the "/*" block of public/_headers into a name → value map. */
function staticHeaders(): Map<string, string> {
  const lines = headersFile.split("\n");
  const start = lines.findIndex((line) => line.trim() === "/*");
  const headers = new Map<string, string>();
  for (const line of lines.slice(start + 1)) {
    if (!/^\s+\S/.test(line)) break; // block ends at the first non-indented line
    const index = line.indexOf(":");
    headers.set(line.slice(0, index).trim().toLowerCase(), line.slice(index + 1).trim());
  }
  return headers;
}

describe("security headers", () => {
  it.each(SHARED_HEADER_NAMES)("%s is identical for static files and API responses", (name) => {
    expect(staticHeaders().get(name.toLowerCase())).toBe(API_SECURITY_HEADERS[name]);
  });

  it("static files never allow inline or third-party scripts", () => {
    const csp = staticHeaders().get("content-security-policy") ?? "";
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain("unsafe-inline");
    expect(csp).not.toContain("unsafe-eval");
  });
});
