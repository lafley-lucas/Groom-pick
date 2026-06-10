import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { Screen, Head, Body, Notice, Kicker } from "../ui";
import { copy } from "../copy";

// Analyzing screen (§9.3 / §9.3.2, F2.2). NEVER an empty spinner — the staged phase copy
// rotates on a ~900ms timer so the user is not left anxious. This is a CALM reassurance UX,
// NOT real per-step progress (the engine call is a single request); the phases are honest
// theater while we wait. #10 is restated here (analysis-adjacent).
//
// Capture.tsx drives the actual scan and flips `slow` true once the 8s threshold fires (then
// navigates away on the result / to an error). When `slow` is set we add a gentle, blame-free
// line nudging a brighter retake (#4) — never a spinner-of-doom.
//
// The copy contract (the phase lines, the slow line, and the #10 line) is what matters and is
// asserted in copy.test.ts + Analyzing.test.tsx.
export default function Analyzing({ slow }: { slow?: boolean }) {
  const location = useLocation();
  // Capture re-navigates to /analyzing with state.slow=true once the 8s threshold fires; honor
  // either the explicit prop (tests) or the router state. Default false (fresh, not slow).
  const isSlow = slow ?? (location.state as { slow?: boolean } | null)?.slow ?? false;
  const [i, setI] = useState(0);
  const phases = copy.analyzing.phases;

  useEffect(() => {
    // Advance through the phases, clamping at the last one (it holds until the result lands).
    const id = setInterval(
      () => setI((p) => Math.min(p + 1, phases.length - 1)),
      900,
    );
    return () => clearInterval(id);
  }, [phases.length]);

  return (
    <Screen>
      <Kicker>GROOM·PICK</Kicker>
      <Head>{copy.capture.analyzing}</Head>

      {/* Calm pulse — §6: S-First-adjacent surfaces never get a flashy reveal. */}
      <div
        aria-hidden
        style={{
          marginTop: 24,
          width: 48,
          height: 48,
          borderRadius: "50%",
          background: "var(--nl-accent-soft)",
          animation: "nl-pulse 1.6s ease-in-out infinite",
        }}
      />

      {/* The current phase line — aria-live so screen readers announce the rotation calmly. */}
      <p
        aria-live="polite"
        style={{ marginTop: 20, fontSize: 16, fontWeight: 600, color: "var(--nl-text-primary)" }}
      >
        {phases[i]}…
      </p>

      {/* 8s threshold: gentle "taking a bit longer" nudge toward a brighter retake (#4). */}
      {isSlow && <Notice>{copy.analyzing.slow}</Notice>}

      <Notice tone="warn">{copy.analyzing.faceOnly}</Notice>
      <Body>잠시만 기다려 주세요.</Body>
    </Screen>
  );
}
