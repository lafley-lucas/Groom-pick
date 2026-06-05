// Intake questionnaire (§9-A.1 step 2-B): 3 questions, then the "bridge to selfie" CTA.
// No dead end: "unsure" routes to the eyebrow safety net; every path ends at the bridge.
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { postConvert, postIntake, type IntakeAnswers, type IntakeResponse } from "../api";
import { copy } from "../copy";
import { Body, ChoiceCard, Head, Kicker, LinkButton, Notice, PrimaryButton, Screen } from "../ui";

type Phase = "q1" | "q2" | "q3" | "bridge";

export default function Intake() {
  const nav = useNavigate();
  const [phase, setPhase] = useState<Phase>("q1");
  const [q1, setQ1] = useState<IntakeAnswers["q1_concern"] | null>(null);
  const [q2, setQ2] = useState<IntakeAnswers["q2_routine"] | null>(null);
  const [result, setResult] = useState<IntakeResponse | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitFailed, setSubmitFailed] = useState(false);

  async function submit(q3: IntakeAnswers["q3_time"]) {
    if (!q1 || !q2) return;
    setSubmitting(true);
    setSubmitFailed(false); // clear any prior failure so a retry starts clean
    try {
      const res = await postIntake({ q1_concern: q1, q2_routine: q2, q3_time: q3 });
      setResult(res);
      setPhase("bridge");
    } catch {
      // §9-A "no dead end": the questionnaire is the first REQUIRED API call, so swallowing
      // this (the old behaviour) left the user stranded on q3 with no feedback. Surface a
      // calm, recoverable message instead; re-tapping an option retries. A5: nothing about
      // the error (status/body) is shown or logged — only the generic recovery copy.
      setSubmitFailed(true);
    } finally {
      setSubmitting(false);
    }
  }

  async function crossBridge() {
    if (result) {
      try {
        await postConvert(result.id);
      } catch {
        /* best-effort; still proceed to capture */
      }
    }
    // F4: carry the intake id to /capture so the scan can route the FIRST quest to the
    // user's stated concern (postScan({ intakeId })). The selfie-only path (no intake) just
    // navigates without state and scans without an intakeId (unchanged).
    nav("/capture", result ? { state: { intakeId: result.id } } : undefined);
  }

  if (phase === "q1") {
    return (
      <Question kicker="1 / 3" prompt={copy.intake.q1.prompt}>
        {copy.intake.q1.options.map((o) => (
          <ChoiceCard
            key={o.value}
            title={o.label}
            onClick={() => {
              setQ1(o.value as IntakeAnswers["q1_concern"]);
              setPhase("q2");
            }}
          />
        ))}
      </Question>
    );
  }

  if (phase === "q2") {
    return (
      <Question kicker="2 / 3" prompt={copy.intake.q2.prompt}>
        {copy.intake.q2.options.map((o) => (
          <ChoiceCard
            key={o.value}
            title={o.label}
            onClick={() => {
              setQ2(o.value as IntakeAnswers["q2_routine"]);
              setPhase("q3");
            }}
          />
        ))}
      </Question>
    );
  }

  if (phase === "q3") {
    return (
      <Question kicker="3 / 3" prompt={copy.intake.q3.prompt}>
        {submitFailed && <Notice tone="warn">{copy.intake.submitError}</Notice>}
        {copy.intake.q3.options.map((o) => (
          <ChoiceCard
            key={o.value}
            title={o.label}
            disabled={submitting}
            onClick={() => submit(o.value as IntakeAnswers["q3_time"])}
          />
        ))}
      </Question>
    );
  }

  // bridge
  const usedSafetyNet = result?.bridge_copy_key === "eyebrow_safety_net";
  return (
    <Screen>
      <Kicker>다음 단계</Kicker>
      <Head>{copy.bridge.head}</Head>
      {usedSafetyNet && <Notice tone="warn">{copy.intake.safetyNet}</Notice>}
      <Body>{copy.bridge.sub}</Body>
      <PrimaryButton onClick={crossBridge}>{copy.bridge.cta}</PrimaryButton>
      <LinkButton onClick={() => nav("/")}>{copy.bridge.later}</LinkButton>
    </Screen>
  );
}

function Question({
  kicker,
  prompt,
  children,
}: {
  kicker: string;
  prompt: string;
  children: React.ReactNode;
}) {
  return (
    <Screen>
      <Kicker>{kicker}</Kicker>
      <Head>{prompt}</Head>
      <div style={{ marginTop: 8 }}>{children}</div>
    </Screen>
  );
}
