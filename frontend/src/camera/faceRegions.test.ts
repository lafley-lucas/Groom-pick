import { describe, expect, it } from "vitest";
import {
  buildRegions,
  EYEBROW_IDX,
  SKIN_TZONE_IDX,
  REGION_SCORE_THRESHOLD,
  type LandmarkPoint,
} from "./faceRegions";
import type { AxisView } from "../api";

// A dense fake mesh: index i -> deterministic (x, y) so we can assert exact coordinate mapping.
// 468 points covers every index the region builders reference.
function fakeLandmarks(count = 468): LandmarkPoint[] {
  return Array.from({ length: count }, (_, i) => ({
    x: (i % 100) / 100,
    y: (i % 50) / 50,
  }));
}

function axis(name: string, score: number): AxisView {
  return {
    axis: name,
    score,
    band_label_key: "ongoing",
    observations: "",
    quest: "",
  };
}

describe("buildRegions", () => {
  const lm = fakeLandmarks();

  it("emits both regions when both axes are below the band threshold", () => {
    const regions = buildRegions(lm, [axis("eyebrow", 40), axis("skin", 50)]);
    expect(regions.map((r) => r.axis)).toEqual(["eyebrow", "skin"]);
    expect(regions.map((r) => r.label)).toEqual(["눈썹 영역", "피부 관리 포인트"]);
  });

  it("emits only the one axis that is below threshold", () => {
    const eyebrowOnly = buildRegions(lm, [axis("eyebrow", 40), axis("skin", 70)]);
    expect(eyebrowOnly.map((r) => r.axis)).toEqual(["eyebrow"]);

    const skinOnly = buildRegions(lm, [axis("eyebrow", 80), axis("skin", 54)]);
    expect(skinOnly.map((r) => r.axis)).toEqual(["skin"]);
  });

  it("emits no region when both axes are at or above threshold", () => {
    expect(buildRegions(lm, [axis("eyebrow", 55), axis("skin", 90)])).toEqual([]);
    // exactly-at-threshold is NOT flagged (strict <), so a 55 axis gets no marker.
    expect(buildRegions(lm, [axis("eyebrow", REGION_SCORE_THRESHOLD), axis("skin", REGION_SCORE_THRESHOLD)])).toEqual([]);
  });

  it("ignores axes the engine did not return", () => {
    // only skin present and low -> only skin region; a missing eyebrow axis must not throw.
    const regions = buildRegions(lm, [axis("skin", 30)]);
    expect(regions.map((r) => r.axis)).toEqual(["skin"]);
  });

  it("maps the spec's exact landmark index groups to coordinates", () => {
    const regions = buildRegions(lm, [axis("eyebrow", 40), axis("skin", 40)]);
    const eyebrow = regions.find((r) => r.axis === "eyebrow")!;
    const skin = regions.find((r) => r.axis === "skin")!;

    // index group identity (regression guard against accidental edits to the spec arrays).
    expect(EYEBROW_IDX).toEqual([70, 63, 105, 66, 107, 9, 336, 296, 334, 293, 300, 168]);
    expect(SKIN_TZONE_IDX).toEqual([10, 338, 297, 1, 2, 98, 327, 50, 280]);

    // coordinate mapping: region point N == landmark at the Nth index of that axis's group.
    expect(eyebrow.points).toEqual(EYEBROW_IDX.map((i) => ({ x: lm[i].x, y: lm[i].y })));
    expect(skin.points).toEqual(SKIN_TZONE_IDX.map((i) => ({ x: lm[i].x, y: lm[i].y })));
  });

  it("returns empty for null / empty landmarks (detection gap degrades gracefully)", () => {
    expect(buildRegions(null, [axis("eyebrow", 10), axis("skin", 10)])).toEqual([]);
    expect(buildRegions([], [axis("eyebrow", 10), axis("skin", 10)])).toEqual([]);
  });

  it("skips a region when its landmark indices are out of range (partial mesh)", () => {
    // a 10-point mesh can satisfy no axis group (all reference indices >= 50) -> no regions.
    const tiny = fakeLandmarks(10);
    expect(buildRegions(tiny, [axis("eyebrow", 10), axis("skin", 10)])).toEqual([]);
  });

  it("uses only guidance-toned labels (no blame/diagnosis wording — #4/#8)", () => {
    const regions = buildRegions(lm, [axis("eyebrow", 10), axis("skin", 10)]);
    const labels = regions.map((r) => r.label).join(" ");
    expect(labels).not.toMatch(/문제|진단|빨강|나쁜|결함/);
  });
});
