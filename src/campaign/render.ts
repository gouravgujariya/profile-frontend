/**
 * DOM rendering for the campaign page. SECURITY: website text and AI text are
 * untrusted, so everything is written with textContent, never as HTML.
 */
import type { Campaign, CampaignDraft, CampaignEmail, ResearchPage } from "./api";

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

const listOf = (items: string[]): HTMLUListElement =>
  el("ul", "", ...items.map((item) => el("li", "", item)));

// --- Status ------------------------------------------------------------------

export interface StatusAction {
  label: string;
  run: () => void;
}

export function renderStatus(
  root: HTMLElement,
  kind: "working" | "problem",
  message: string,
  action?: StatusAction,
): void {
  root.dataset.kind = kind;
  root.replaceChildren(el("p", "", message));
  if (action) {
    const button = el("button", "secondary", action.label);
    button.type = "button";
    button.addEventListener("click", action.run);
    root.append(button);
  }
  root.hidden = false;
}

// --- What the website says -----------------------------------------------------

function pageDetails(page: ResearchPage, open: boolean): HTMLDetailsElement {
  const link = el("a", "", page.url.replace(/^https:\/\/(?:www\.)?/, "").replace(/\/$/, ""));
  link.href = page.url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  const details = el(
    "details",
    "",
    el("summary", "", page.title || page.url),
    el("p", "source-link", link),
  );
  if (page.headings.length > 0) details.append(listOf(page.headings));
  if (page.text) details.append(el("p", "source-text", page.text));
  details.open = open;
  return details;
}

export function renderResearch(root: HTMLElement, campaign: Campaign): void {
  const count = campaign.pages.length;
  root.replaceChildren(
    el("h2", "", "What the website says"),
    el("p", "muted", `${String(count)} ${count === 1 ? "page" : "pages"} read. Open one to check.`),
    ...campaign.pages.map((page) => pageDetails(page, false)),
  );
}

// --- The campaign ------------------------------------------------------------

/** Shows {{placeholders}} as marked fields, so nobody sends them unfilled. */
export function withPlaceholders(text: string): (Node | string)[] {
  return text
    .split(/(\{\{[a-z_ ]{1,40}\}\})/i)
    .filter(Boolean)
    .map((part) => (part.startsWith("{{") ? el("mark", "", part.slice(2, -2)) : part));
}

/** The text to paste into a sending tool, with placeholders left as they are. */
export const emailAsText = (email: CampaignEmail): string =>
  (email.subject ? `Subject: ${email.subject}\n\n` : "") + email.body;

function copyButton(label: string, content: string): HTMLButtonElement {
  const button = el("button", "secondary", label);
  button.type = "button";
  button.addEventListener("click", () => {
    navigator.clipboard.writeText(content).then(
      () => (button.textContent = "Copied"),
      () => (button.textContent = "Copy failed: select the text"),
    );
    setTimeout(() => (button.textContent = label), 2000);
  });
  return button;
}

function facts(rows: [string, string][]): HTMLDListElement {
  const list = el("dl");
  for (const [term, value] of rows) {
    if (value) list.append(el("dt", "", term), el("dd", "", value));
  }
  return list;
}

function emailItems(emails: CampaignEmail[]): HTMLLIElement[] {
  let day = 0;
  return emails.map((email) => {
    day += email.waitDays;
    const subject = email.subject
      ? el("h4", "", ...withPlaceholders(email.subject))
      : el("h4", "same-thread", "Reply in the same thread");
    return el(
      "li",
      "email",
      el("p", "day", `Day ${String(day)}`),
      el(
        "article",
        "",
        subject,
        el("p", "email-body", ...withPlaceholders(email.body)),
        copyButton("Copy email", emailAsText(email)),
      ),
    );
  });
}

export function renderCampaign(root: HTMLElement, campaign: Campaign, draft: CampaignDraft): void {
  const { company, audience, angle, offer } = draft;
  const sections: Node[] = [
    el("h2", "", `Campaign for ${campaign.companyName}`),
    el("p", "summary", company.summary),
    facts([
      ["Sells", company.sells],
      ["Customers today", company.customers],
    ]),
    el("h3", "", "Who to contact"),
    facts([
      ["Job titles", audience.titles.join(", ")],
      ["Industries", audience.industries.join(", ")],
      ["Company size", audience.companySize],
      ["Locations", audience.locations.join(", ")],
    ]),
    el("h3", "", `Angle: ${angle.name}`),
    el("p", "", angle.pain),
    el("p", "", angle.reason),
    el("h3", "", `Offer: ${offer.headline}`),
    el("p", "", offer.description),
    el("p", "muted", offer.callToAction),
    el("h3", "", "Emails"),
    el("ol", "emails", ...emailItems(draft.emails)),
  ];
  if (draft.toConfirm.length > 0) {
    sections.push(
      el(
        "div",
        "to-confirm",
        el("h3", "", "Confirm with the company first"),
        el("p", "", "The website does not say:"),
        listOf(draft.toConfirm),
      ),
    );
  }
  sections.push(
    el(
      "p",
      "muted",
      "Before sending, fill the marked fields and add your postal address and a way to unsubscribe.",
    ),
  );
  root.replaceChildren(...sections);
}
