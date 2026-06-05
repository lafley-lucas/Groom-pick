// Anonymous device id (v0 session identity — no auth, no age gate per decision #2).
// Persisted in localStorage; sent as the X-Device-Id header on onboarding/scan calls.

const STORAGE_KEY = "newlook_device_id";

function randomId(): string {
  // Prefer crypto.randomUUID where available; fall back to a random hex string.
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") {
    return c.randomUUID().replace(/-/g, "");
  }
  return Array.from({ length: 32 }, () =>
    Math.floor(Math.random() * 16).toString(16),
  ).join("");
}

export function getDeviceId(storage: Storage = localStorage): string {
  let id = storage.getItem(STORAGE_KEY);
  if (!id) {
    id = randomId();
    storage.setItem(STORAGE_KEY, id);
  }
  return id;
}
