/**
 * DOM rendering. SECURITY: all API data is written with textContent /
 * attributes on created elements — never innerHTML — so it can't inject markup.
 */
import type { Profile } from "./api";

function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function initials(fullName: string): string {
  return fullName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

export function renderProfile(root: HTMLElement, profile: Profile): void {
  const doc = root.ownerDocument;
  const header = el(doc, "header", "profile-header");
  const avatar = el(doc, "div", "avatar", initials(profile.fullName));
  avatar.setAttribute("aria-hidden", "true");
  const titles = el(doc, "div");
  titles.append(
    el(doc, "h1", "name", profile.fullName),
    el(doc, "p", "headline", profile.headline),
  );
  if (profile.location) titles.append(el(doc, "p", "muted", profile.location));
  header.append(avatar, titles);

  const bio = el(doc, "p", "bio", profile.bio);

  const nav = el(doc, "nav", "links");
  nav.setAttribute("aria-label", "Links");
  for (const link of profile.links) {
    const a = el(doc, "a", "link", link.label);
    a.href = link.url;
    a.rel = "noopener noreferrer";
    a.target = "_blank";
    nav.append(a);
  }

  root.replaceChildren(header, bio, nav);
  doc.title = profile.fullName;
}

export function renderError(root: HTMLElement, message: string): void {
  root.replaceChildren(el(root.ownerDocument, "p", "error", message));
}

/** Shows a DEV / UAT badge so testers always know which environment they are on. */
export function renderEnvBadge(badge: HTMLElement, env: string | null): void {
  if (!env || env === "release") {
    badge.hidden = true;
    return;
  }
  badge.textContent = env.toUpperCase();
  badge.dataset.env = env;
  badge.hidden = false;
}
