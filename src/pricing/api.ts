/** Typed client for /api/waitlist. */
import { isRecord, requestJson } from "../http";

const TIMEOUT_MS = 15_000;

/** Signs someone up to hear when a plan opens. */
export const joinWaitlist = (email: string, plan: string): Promise<true> =>
  requestJson(
    "/api/waitlist",
    { method: "POST", body: JSON.stringify({ email, plan }) },
    TIMEOUT_MS,
    (data) => (isRecord(data) && data.plan === plan ? true : null),
  );
