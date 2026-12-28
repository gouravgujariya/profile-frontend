/**
 * Website page: check and read a website → save it → optionally write a
 * campaign from it. The id is kept in the URL (#id), so a refresh or a shared
 * link opens the same data without reading or paying for it again.
 */
import { fetchHealth } from "../api";
import { renderEnvBadge } from "../render";
import { ApiError, createCampaign, fetchCampaign, writeCampaign, type Campaign } from "./api";
import {
  renderCampaign,
  renderResearch,
  renderSavedList,
  renderSavedWebsite,
  renderStatus,
  type StatusAction,
} from "./render";
import { loadSaved, remember } from "./saved";

const POLL_MS = 3000;
const MAX_POLLS = 50;

function byId(id: string): HTMLElement {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node;
}

const form = byId("company-form") as HTMLFormElement;
const submit = form.querySelector("button");
const status = byId("status");
const result = byId("result");
const campaignRoot = byId("campaign");
const savedRoot = byId("saved");

const working = (message: string): void => {
  renderStatus(status, "working", message);
};
const problem = (message: string, action?: StatusAction): void => {
  renderStatus(status, "problem", message, action);
};

/** Runs one task at a time and turns any failure into a message on the page. */
async function run<T>(task: () => Promise<T>, retry?: StatusAction): Promise<T | undefined> {
  if (submit) submit.disabled = true;
  try {
    return await task();
  } catch (error) {
    problem(error instanceof ApiError ? error.message : "Something went wrong.", retry);
    return undefined;
  } finally {
    if (submit) submit.disabled = false;
  }
}

function show(campaign: Campaign): void {
  const { id, companyName: name, website } = campaign;
  history.replaceState(null, "", `#${id}`);
  renderResearch(byId("research"), campaign);
  if (campaign.draft) renderCampaign(campaignRoot, campaign, campaign.draft);
  else renderSavedWebsite(campaignRoot, campaign, () => void write(id));
  renderSavedList(savedRoot, remember({ id, name, website }));
  status.hidden = true;
  result.hidden = false;
}

/** Another tab or a dropped connection may already have the AI working on it. */
async function waitForDraft(id: string): Promise<Campaign> {
  for (let i = 0; i < MAX_POLLS; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    const campaign = await fetchCampaign(id);
    if (campaign.status !== "writing") return campaign;
  }
  throw new ApiError("timeout", "This is taking too long. Refresh the page in a few minutes.");
}

const writeAction = (id: string): StatusAction => ({
  label: "Write the campaign",
  run: () => void write(id),
});

function write(id: string): Promise<void> {
  return run(async () => {
    working("Writing the campaign. This can take a minute or two.");
    let campaign: Campaign;
    try {
      campaign = await writeCampaign(id);
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== "already_writing") throw error;
      campaign = await waitForDraft(id);
    }
    show(campaign);
    if (!campaign.draft) problem("The campaign was not written.", writeAction(id));
  }, writeAction(id));
}

function start(website: string, companyName: string): Promise<void> {
  return run(async () => {
    result.hidden = true;
    working(`Checking and reading ${website}`);
    show(await createCampaign(companyName, website));
  });
}

/** Opens the website or campaign named in the URL, if there is one. */
function openFromUrl(): Promise<void> {
  const id = location.hash.slice(1);
  if (!id) return Promise.resolve();
  return run(async () => {
    working("Opening the saved website");
    let campaign = await fetchCampaign(id);
    show(campaign);
    if (campaign.status === "writing") {
      working("The campaign is still being written.");
      campaign = await waitForDraft(id);
      show(campaign);
    }
    const fields = form.elements;
    (fields.namedItem("website") as HTMLInputElement).value = campaign.website;
    (fields.namedItem("companyName") as HTMLInputElement).value = campaign.companyName;
  });
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const field = (name: string): string => {
    const value = data.get(name);
    return typeof value === "string" ? value.trim() : "";
  };
  void start(field("website"), field("companyName"));
});
window.addEventListener("hashchange", () => void openFromUrl());

fetchHealth()
  .then((health) => {
    renderEnvBadge(byId("env-badge"), health?.env ?? null);
  })
  .catch(() => undefined);
renderSavedList(savedRoot, loadSaved());
void openFromUrl();
