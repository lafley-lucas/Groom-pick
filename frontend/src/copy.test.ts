import { copy } from "./copy";

// Copy is load-bearing for the hard constraints (#1/#3/#4/#6/#10). These assertions lock
// the tone so a future reword can't silently reintroduce an appearance rating or drop the
// #10 face-only line on an analysis-adjacent screen.
describe("copy hard-constraint guards", () => {
  it("keeps the #10 face-only line on the capture screen", () => {
    expect(copy.capture.faceOnly).toContain("목 아래");
    expect(copy.capture.faceOnly).toMatch(/분석하지 않/);
  });

  it("keeps the #10 face-only line on the reject + analyzing screens", () => {
    // S-Reject and Analyzing are analysis-adjacent: the hard line must be present.
    expect(copy.reject.faceOnly).toContain("목 아래");
    expect(copy.analyzing.faceOnly).toContain("목 아래");
  });

  // --- F2 loading + error copy guards (#4 — blame-free; §9-A — no dead end) ---
  function flattenAll(obj: unknown): string {
    if (typeof obj === "string") return obj;
    if (Array.isArray(obj)) return obj.map(flattenAll).join(" ");
    if (obj && typeof obj === "object") return Object.values(obj).map(flattenAll).join(" ");
    return "";
  }

  it("analyzing copy has staged phase lines (never an empty spinner, F2.2)", () => {
    expect(Array.isArray(copy.analyzing.phases)).toBe(true);
    expect(copy.analyzing.phases.length).toBeGreaterThanOrEqual(3);
    // the 8s slow nudge is reassuring (no blame), and suggests a brighter retake.
    expect(copy.analyzing.slow).toMatch(/다시|밝/);
    expect(copy.analyzing.slow).not.toMatch(/나빠|하락|감점|실패|오류|에러/);
  });

  it("scan-error copy carries no blame / appearance / dead-end vocabulary (#4/#1/#3)", () => {
    const all = flattenAll(copy.scanError);
    // no blame, no looks rating, no scary "error/failure" framing aimed at the user.
    expect(all).not.toMatch(/잘생|매력|외모|등급|순위|나빠|하락|감점|나쁨|잘못했|당신 탓/);
  });

  it("EVERY scan-error kind offers a retake/retry CTA — no dead end (§9-A)", () => {
    for (const kind of ["network", "engine", "timeout"] as const) {
      const state = copy.scanError[kind];
      expect(state.head).toBeTruthy();
      expect(state.sub).toBeTruthy();
      // recovery action must read as a retry/retake, never a terminal message.
      expect(state.cta).toMatch(/다시|시도/);
    }
  });

  it("scan-error timeout copy nudges a brighter retake (F2.3), additive tone (#4)", () => {
    expect(copy.scanError.timeout.sub).toMatch(/밝|다시/);
  });

  // --- F1 camera + liveness tone guards (#1/#3/#10) ---
  function flattenObj(obj: unknown): string {
    if (typeof obj === "string") return obj;
    if (Array.isArray(obj)) return obj.map(flattenObj).join(" ");
    if (obj && typeof obj === "object") return Object.values(obj).map(flattenObj).join(" ");
    return "";
  }

  it("keeps the #10 face-only line on the live camera (analysis-adjacent)", () => {
    expect(copy.camera.faceOnly).toContain("목 아래");
    expect(copy.camera.faceOnly).toMatch(/분석하지 않/);
  });

  it("camera copy guides a FACE selfie, never a full-body / below-the-neck shot (#10)", () => {
    const all = flattenObj(copy.camera);
    // no full-body / below-neck framing vocabulary
    expect(all).not.toMatch(/전신|상반신|몸|가슴|배|다리|하반신/);
    // the guide explicitly mentions the face.
    expect(copy.camera.guide).toMatch(/얼굴/);
  });

  it("camera copy carries no appearance/looks rating vocabulary (#1/#3)", () => {
    const all = flattenObj(copy.camera);
    expect(all).not.toMatch(/잘생|매력|외모 점수|등급|점수가/);
  });

  it("liveness copy reads as 'is a face visible to analyze', never a looks rating (#1/#3)", () => {
    const all = flattenObj(copy.liveness);
    expect(all).not.toMatch(/잘생|매력|외모|등급|순위/);
    // it talks about the face being visible / one person, additive retake tone (#4).
    expect(copy.liveness.noFace).toMatch(/얼굴/);
    expect(all).not.toMatch(/나빠|하락|감점|나쁨/);
  });

  it("camera permission/insecure copy is never a dead end — points to the album path (§9-A)", () => {
    expect(copy.camera.permissionDenied).toMatch(/앨범/);
    expect(copy.camera.insecure).toMatch(/앨범/);
  });

  it("band labels are additive STAGE words, not grades or looks ratings (#1/#4)", () => {
    const labels = Object.values(copy.bandLabel).join(" ");
    // no grade / score / attractiveness vocabulary
    expect(labels).not.toMatch(/점수|등급|못|낮|잘생|매력|외모/);
  });

  it("S-First reframes the start band as potential, not a deficiency (#4)", () => {
    expect(copy.resultFirst.startReframe).toMatch(/잠재력/);
  });

  it("rescan before/after copy carries no score/grade/looks/blame vocabulary (#1/#3/#4)", () => {
    // Flatten every rescanValid string (incl. the per-direction map) so a future reword can't
    // sneak an appearance rating, a number/grade word, or a blame word onto the ⑥ screen.
    const { dir, ...rest } = copy.rescanValid;
    const all = [...Object.values(rest), ...Object.values(dir)].join(" ");
    // Looks/grade/blame vocabulary is forbidden. (The bare word "점수" is allowed because
    // `sub` legitimately NEGATES it — "점수가 아니라 변화가 주인공"; M5's no-number rule is
    // enforced at the screen level by the no-digit-rendered assertion, not by this word check.)
    expect(all).not.toMatch(/등급|잘생|매력|외모|나빠|하락|감점|나쁨/);
    // A dip must read neutrally — "down" is intentionally identical to the "same" wording.
    expect(dir.down).toBe(dir.same);
  });

  it("friend-share is described as OFF by default (#6)", () => {
    expect(copy.resultFirst.shareOffNote).toMatch(/꺼져|어제의 나/);
  });

  // --- ⑦ fun-mechanics tone guard (§6.2/§6.3) ---
  function flatten(obj: unknown): string {
    if (typeof obj === "string") return obj;
    if (Array.isArray(obj)) return obj.map(flatten).join(" ");
    if (obj && typeof obj === "object") return Object.values(obj).map(flatten).join(" ");
    return "";
  }

  it("routine + progress copy carries no looks/grade/blame vocabulary (#1/#3/#4)", () => {
    const all = [flatten(copy.routine), flatten(copy.progress), flatten(copy.cardName)].join(" ");
    expect(all).not.toMatch(/등급|잘생|매력|외모|나빠|하락|감점|나쁨|꼴찌|순위/);
  });

  it("fun-mechanics copy uses no gambling/manipulative framing (§6.2 긍정 톤만)", () => {
    const all = [flatten(copy.routine), flatten(copy.progress)].join(" ");
    // surprise rewards are a FIXED schedule, never sold as a gamble/loot-box.
    expect(all).not.toMatch(/도박|뽑기|랜덤|확률|당첨|복권|룰렛|운빨/);
  });

  it("the absolute-score note frames it as a personal baseline, not a rank (#1/#4/#6)", () => {
    expect(copy.progress.scoreNote).toMatch(/어제의 나|비교용이 아니/);
  });

  it("level-up + reward copy is positive/additive, never a demotion (#4)", () => {
    const all = [copy.routine.levelUp, copy.routine.newReward, copy.routine.newCard].join(" ");
    expect(all).not.toMatch(/강등|떨어|내려|차감|박탈/);
  });

  it("streak copy uses no loss-aversion / dark-pattern framing (§6.2, anxiety persona)", () => {
    // Streak is a positive habit signal, never a "don't lose it or else" threat. The persona
    // has appearance anxiety, so loss-inducing pressure is banned even in placeholder copy.
    const all = [flatten(copy.routine), flatten(copy.progress)].join(" ");
    expect(all).not.toMatch(/잃지|잃어|끊기면|놓치면|아까운|아깝|사라져/);
  });

  // --- ⑨ feedback + NPS tone guards (C1, §11) ---
  it("felt-feedback copy reads as rating OUR ANALYSIS, never the user's looks (#1/#3)", () => {
    const all = flatten(copy.feedback);
    // no appearance / rank / comparison vocabulary
    expect(all).not.toMatch(/등급|잘생|매력|외모|순위|랭킹|친구/);
    // it must frame the target as the result/analysis ("맞는", "결과", "관찰"), not the person.
    expect(`${copy.feedback.scoreQ} ${copy.feedback.obsQ} ${copy.feedback.hint}`).toMatch(
      /맞|결과|관찰|점수/,
    );
    // the two questions are genuinely DISTINCT (C1 — never one combined accuracy question).
    expect(copy.feedback.scoreQ).not.toBe(copy.feedback.obsQ);
  });

  it("NPS copy is a self-report of fun, with no looks/rank/comparison vocabulary (#1/#6)", () => {
    const all = flatten(copy.nps);
    expect(all).not.toMatch(/등급|잘생|매력|외모|순위|랭킹|친구/);
    // it asks about fun ("재미"), never about appearance or others.
    expect(copy.nps.prompt).toMatch(/재미/);
  });

  // --- F4.4 locked-axis + F4.2 quick-win copy guards (#8/#1/#3/#4) ---
  it("locked-axis copy carries no score/diagnosis/looks/bone-structure vocabulary (#8/#1/#3)", () => {
    const all = flatten(copy.lockedAxis);
    // a locked axis has NO score/analysis -> no diagnosis/grade/score word, no looks rating,
    // no bone-structure/feature word, no blame.
    expect(all).not.toMatch(/진단|점수|등급|순위|잘생|매력|외모|턱|콧대|눈 크기|나빠|하락|감점/);
    // steering tone points the beginner to the active axes (additive, never a dead end).
    expect(copy.lockedAxis.steer).toMatch(/눈썹|피부/);
  });

  it("quick-win copy is a fast additive offer, no score/looks/blame vocabulary (#8/#1/#3/#4)", () => {
    const all = flatten(copy.quickWin);
    expect(all).not.toMatch(/진단|점수|등급|순위|잘생|매력|외모|턱|콧대|나빠|하락|감점/);
    // it offers the eyebrow quick win, never forces or shames the slow track.
    expect(`${copy.quickWin.title} ${copy.quickWin.sub}`).toMatch(/눈썹/);
  });

  // --- F3 face-marker copy guards (#8/#4 — guidance, not diagnosis; no "정확한 위치" claim) ---
  it("face-marker copy implies no precise location and no diagnosis (#8, spec F3.1)", () => {
    const all = flatten(copy.faceMarker);
    // the engine knows NO coordinates — copy must not over-claim a precise/exact location, and
    // must not read as a medical diagnosis or a blame on the face.
    expect(all).not.toMatch(/정확한 위치|정밀|진단|염증|트러블|결함|문제 부위/);
    // no blame / appearance / grade vocabulary either.
    expect(all).not.toMatch(/잘생|매력|외모|등급|순위|나빠|하락|감점|나쁨/);
    // it frames the region as something to look at TOGETHER, additive tone.
    expect(copy.faceMarker.intro).toMatch(/함께|같이/);
    // the well-kept state is positive (not a blank/empty failure).
    expect(copy.faceMarker.allGood).toMatch(/유지/);
  });

  it("level names + fun copy use no military/rank vocabulary (#4 — growth journey, not a ladder)", () => {
    // levels.py is the source of truth for level names (growth-journey, not 이등병→대장).
    // Guard the frontend copy so a reword can't sneak a rank/hierarchy frame back in.
    const all = [flatten(copy.routine), flatten(copy.progress), flatten(copy.cardName)].join(" ");
    expect(all).not.toMatch(/이등병|일병|상병|병장|소위|대위|소령|대령|장군|대장|계급/);
  });
});
