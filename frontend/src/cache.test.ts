/** 화면 즉시 렌더용 로컬 캐시(stale-while-revalidate). 마지막 데이터를 localStorage에 보관해
 *  다음 방문 때 네트워크를 기다리지 않고 바로 그린다. 깨진 값/스토리지 불가 시 안전하게 null. */
import { describe, it, expect, beforeEach } from "vitest";
import { readCache, writeCache } from "./cache";

beforeEach(() => localStorage.clear());

describe("cache", () => {
  it("빈 캐시는 null", () => {
    expect(readCache<{ x: number }>("k")).toBeNull();
  });

  it("write 후 read 라운드트립", () => {
    writeCache("k", { x: 42, name: "lv" });
    expect(readCache<{ x: number; name: string }>("k")).toEqual({ x: 42, name: "lv" });
  });

  it("깨진 JSON이면 null(안전)", () => {
    localStorage.setItem("gp_cache_bad", "{not json");
    expect(readCache("bad")).toBeNull();
  });

  it("키는 다른 데이터와 격리된다", () => {
    writeCache("progress", { level: 3 });
    writeCache("quest", { id: "q1" });
    expect(readCache<{ level: number }>("progress")).toEqual({ level: 3 });
    expect(readCache<{ id: string }>("quest")).toEqual({ id: "q1" });
  });
});
