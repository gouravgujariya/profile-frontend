/**
 * profile-web — frontend Worker entry point.
 *
 * Static files are served directly by Workers Static Assets (this code does
 * not run for them). Only /api/* reaches this Worker (see `run_worker_first`
 * in wrangler.jsonc), and it is forwarded to the backend over the private
 * `API` service binding.
 */
import { handleApiRequest } from "./api-proxy";

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      return handleApiRequest(request, env, ctx);
    }
    // Not normally reached (assets are matched first), but never fail open.
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
