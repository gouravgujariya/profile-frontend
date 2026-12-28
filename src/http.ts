/** Calls to our own API whose error messages are written for the visitor. */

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

/** Returns what `parse` makes of the JSON answer; null from it means a wrong shape. */
export async function requestJson<T>(
  path: string,
  init: RequestInit,
  timeoutMs: number,
  parse: (data: unknown) => T | null,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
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
  const answer = parse(data);
  if (answer === null) throw new ApiError("bad_response", UNEXPECTED);
  return answer;
}

export const text = (value: unknown): string => (typeof value === "string" ? value : "");

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
