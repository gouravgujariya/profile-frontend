/**
 * Pricing page: no plan is open yet, so choosing one says so and offers to sign
 * up to be first. The dialog and all its texts are in pricing.html.
 */
import "../env-badge";
import { ApiError } from "../http";
import { joinWaitlist } from "./api";

function byId(id: string): HTMLElement {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node;
}

const dialog = byId("waitlist") as HTMLDialogElement;
const form = byId("waitlist-form") as HTMLFormElement;
const email = form.elements.namedItem("email") as HTMLInputElement;
const submit = form.querySelector("button");
const problem = byId("waitlist-problem");
const joined = byId("waitlist-joined");
let plan = { id: "", name: "" };

function open(id: string, name: string): void {
  plan = { id, name };
  byId("waitlist-title").textContent = `The ${name} plan isn’t ready yet`;
  problem.hidden = true;
  joined.hidden = true;
  form.hidden = false;
  dialog.showModal();
}

async function join(): Promise<void> {
  const { id, name } = plan;
  const address = email.value.trim();
  if (submit) submit.disabled = true;
  problem.hidden = true;
  try {
    await joinWaitlist(address, id);
    byId("waitlist-title").textContent = "You’re on the list";
    byId("waitlist-message").textContent = `We’ll email ${address} when the ${name} plan opens.`;
    form.hidden = true;
    joined.hidden = false;
    // The button that had the focus is gone, so move it to the next one.
    joined.querySelector("button")?.focus();
  } catch (error) {
    problem.textContent = error instanceof ApiError ? error.message : "Something went wrong.";
    problem.hidden = false;
  } finally {
    if (submit) submit.disabled = false;
  }
}

for (const button of document.querySelectorAll<HTMLButtonElement>("button[data-plan]")) {
  button.addEventListener("click", () => {
    open(button.dataset.plan ?? "", button.dataset.name ?? "");
  });
}
for (const button of dialog.querySelectorAll("button[data-close]")) {
  button.addEventListener("click", () => {
    dialog.close();
  });
}
form.addEventListener("submit", (event) => {
  event.preventDefault();
  void join();
});
