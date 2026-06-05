// F4.4 — locked-axis launch schedule. The date is a CONFIG VALUE, never hardcoded into a
// component, so a slip only edits this file. And because a date is a *goal* not a *promise*,
// `launchCopy` degrades gracefully once the date passes but the axis still isn't validated
// (graceful — never a lie that "it shipped").
//
// v0: shave/sideburn are both unvalidated (Axis.is_validated=false, gate ①). The backend does
// NOT surface these in /api/quest/current's locked_axes (only VALIDATED axes go there), so the
// locked card is driven by this front-end config — exactly as F4.4 designs it.

export const AXIS_LAUNCH_DATES: Record<string, string> = {
  shave: "2026-06-11",
  sideburn: "2026-06-11",
};

// Date-string -> copy. `now` is injectable (default = current time) so the three branches are
// testable without faking the clock. NEVER calls `new Date()` for the comparison except via the
// default arg.
//
// Branches (F4.4):
//   - isValidated true        -> "" (card must not render; the axis is real now)
//   - before the launch date  -> a concrete "M월 D일 출시 예정이에요" promise
//   - on/after but unvalidated -> "막바지 준비 중이에요. 거의 다 왔어요" (graceful, never a lie)
export function launchCopy(
  axis: string,
  isValidated: boolean,
  now: Date = new Date(),
): string {
  if (isValidated) return ""; // validated -> the card is gone, no launch copy
  const dateStr = AXIS_LAUNCH_DATES[axis];
  if (!dateStr) return "곧 추가될 영역이에요";
  const launch = new Date(`${dateStr}T00:00:00`);
  if (now < launch) {
    const m = launch.getMonth() + 1;
    const d = launch.getDate();
    return `${m}월 ${d}일 출시 예정이에요`;
  }
  // date arrived but the axis still isn't validated -> graceful, honest (no false "shipped").
  return "막바지 준비 중이에요. 거의 다 왔어요";
}
