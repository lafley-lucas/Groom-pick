import { describe, expect, it } from "vitest";
import { AXIS_LAUNCH_DATES, launchCopy } from "./axisLaunch";

// F4.4 — the launch line is graceful: a concrete date before launch, "막바지 준비 중" once the
// date passes but the axis still isn't validated (never a lie), and "" once validated (the card
// is gone). `now` is injected so all three branches are deterministic without faking the clock.
describe("launchCopy (F4.4)", () => {
  it("before the launch date -> a concrete 'M월 D일 출시 예정' promise", () => {
    const now = new Date("2026-06-01T00:00:00");
    const c = launchCopy("shave", false, now);
    expect(c).toMatch(/6월 11일 출시 예정/);
  });

  it("on/after the launch date but still unvalidated -> graceful '막바지 준비 중' (never a lie)", () => {
    const now = new Date("2026-06-12T00:00:00"); // past 6/11, still not validated
    const c = launchCopy("shave", false, now);
    expect(c).toMatch(/막바지 준비 중/);
    // it must NOT claim it shipped.
    expect(c).not.toMatch(/출시 예정/);
    expect(c).not.toMatch(/출시했|출시됐|출시 완료/);
  });

  it("validated -> empty string (the card itself must not render)", () => {
    const now = new Date("2026-06-01T00:00:00");
    expect(launchCopy("shave", true, now)).toBe("");
    // even past the date, validated short-circuits to "".
    expect(launchCopy("shave", true, new Date("2026-07-01T00:00:00"))).toBe("");
  });

  it("the date is a config value, not hardcoded copy (slip only edits the config)", () => {
    expect(AXIS_LAUNCH_DATES.shave).toBe("2026-06-11");
    expect(AXIS_LAUNCH_DATES.sideburn).toBe("2026-06-11");
  });

  it("carries no score / diagnosis / looks vocabulary (#8/#1/#3)", () => {
    const before = launchCopy("sideburn", false, new Date("2026-06-01T00:00:00"));
    const after = launchCopy("sideburn", false, new Date("2026-06-20T00:00:00"));
    for (const c of [before, after]) {
      expect(c).not.toMatch(/점|점수|진단|등급|잘생|매력|외모|턱|콧대|눈 크기/);
    }
  });
});
