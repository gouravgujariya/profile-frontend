/** Shows which environment this is (DEV, UAT). Cosmetic, so it fails silently. */
import { fetchHealth } from "./api";
import { renderEnvBadge } from "./render";

const badge = document.getElementById("env-badge");
if (badge) {
  fetchHealth()
    .then((health) => {
      renderEnvBadge(badge, health?.env ?? null);
    })
    .catch(() => undefined);
}
