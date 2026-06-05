import { beforeEach, describe, expect, it } from "vitest";
import { getDeviceId } from "./device";

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(k: string) {
    return this.map.has(k) ? this.map.get(k)! : null;
  }
  key(i: number) {
    return Array.from(this.map.keys())[i] ?? null;
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
}

describe("getDeviceId", () => {
  let store: MemoryStorage;
  beforeEach(() => {
    store = new MemoryStorage();
  });

  it("generates and persists an id on first call", () => {
    const id = getDeviceId(store);
    expect(id).toBeTruthy();
    expect(store.getItem("newlook_device_id")).toBe(id);
  });

  it("returns the same id on subsequent calls (stable session identity)", () => {
    const a = getDeviceId(store);
    const b = getDeviceId(store);
    expect(a).toBe(b);
  });

  it("produces a non-trivial opaque id", () => {
    const id = getDeviceId(store);
    expect(id.length).toBeGreaterThanOrEqual(16);
    // no dashes (we strip them) — a flat token
    expect(id).not.toContain("-");
  });
});
