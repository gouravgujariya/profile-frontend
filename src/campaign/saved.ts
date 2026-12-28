/**
 * The websites read in this browser. The data itself is saved on the server;
 * this only remembers its addresses, because the site has no accounts and must
 * not show one visitor what another one saved.
 */
export interface SavedWebsite {
  id: string;
  name: string;
  website: string;
}

const KEY = "saved-websites";
const MAX_SAVED = 30;

/** Browsers can refuse storage (private mode, full): the page works without it. */
export function loadSaved(): SavedWebsite[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(data) ? data.filter(isSaved) : [];
  } catch {
    return [];
  }
}

export function remember({ id, name, website }: SavedWebsite): SavedWebsite[] {
  const others = loadSaved().filter((saved) => saved.id !== id);
  const list = [{ id, name, website }, ...others].slice(0, MAX_SAVED);
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Not remembered; the address in the bar still opens it.
  }
  return list;
}

function isSaved(value: unknown): value is SavedWebsite {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof value.id === "string" &&
    "name" in value &&
    typeof value.name === "string" &&
    "website" in value &&
    typeof value.website === "string"
  );
}
