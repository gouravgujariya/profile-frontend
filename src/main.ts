/**
 * Browser entry point. Fetches the profile from the same-origin /api (which the
 * frontend Worker proxies to the backend) and renders it.
 */
import { fetchHealth, fetchProfile } from "./api";
import { renderEnvBadge, renderError, renderProfile } from "./render";

async function start(): Promise<void> {
  const root = document.getElementById("app");
  const badge = document.getElementById("env-badge");
  if (!root) return;

  // The environment badge is cosmetic; never let it block the page.
  if (badge) {
    fetchHealth()
      .then((health) => {
        renderEnvBadge(badge, health?.env ?? null);
      })
      .catch(() => undefined);
  }

  try {
    const profile = await fetchProfile();
    if (profile) renderProfile(root, profile);
    else renderError(root, "The profile could not be loaded. Please try again later.");
  } catch {
    renderError(root, "The profile could not be loaded. Please try again later.");
  } finally {
    root.setAttribute("aria-busy", "false");
  }
}

void start();
