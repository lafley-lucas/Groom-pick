/**
 * ⑨ Felt-accuracy feedback widget (C1). Shown on the result screens AFTER the axis list.
 *
 * Two SEPARATE questions — felt_score_ok and felt_obs_ok — each posts independently (partial
 * feedback is allowed by the server). They are NEVER collapsed into one combined "정확했나요?"
 * question (C1). This rates OUR analysis accuracy, never the user's appearance (#1/#3): the
 * copy is phrased as "점수/관찰 내용이 맞는지", not "당신이 어떤지".
 *
 * Tone is neutral and non-pestering (#4): after an answer we just show a quiet "고마워요" ack;
 * we never nag for the other answer. No comparison to anyone (#6). The widget renders NO
 * absolute groomed-state score (M5/§6.3). A5: postFeedback never logs the body, and a failed
 * post is swallowed (no detail surfaced, the question simply stays answerable).
 */
import { useState } from "react";
import { postFeedback, type FeltFeedback as FeltFeedbackKeys } from "../api";
import { copy } from "../copy";

type Answered = "yes" | "no" | null;

function Question({
  prompt,
  onAnswer,
}: {
  prompt: string;
  onAnswer: (ok: boolean) => void;
}) {
  const [answered, setAnswered] = useState<Answered>(null);

  function choose(ok: boolean) {
    if (answered) return;
    setAnswered(ok ? "yes" : "no");
    onAnswer(ok);
  }

  return (
    <div style={{ marginTop: 12 }}>
      <p style={{ fontSize: 14, color: "var(--nl-text-secondary)" }}>{prompt}</p>
      {answered ? (
        <p style={{ fontSize: 13, color: "var(--nl-text-muted)", marginTop: 6 }}>
          {copy.feedback.thanks}
        </p>
      ) : (
        <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
          <Choice label={copy.feedback.yes} onClick={() => choose(true)} />
          <Choice label={copy.feedback.no} onClick={() => choose(false)} />
        </div>
      )}
    </div>
  );
}

function Choice({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        flex: 1,
        padding: "10px 12px",
        borderRadius: "var(--nl-card-radius)",
        border: "1px solid var(--nl-border)",
        background: "var(--nl-surface)",
        color: "var(--nl-text-primary)",
        fontSize: 14,
        cursor: "pointer",
        font: "inherit",
      }}
    >
      {label}
    </button>
  );
}

export default function FeltFeedback({ scanId }: { scanId: string }) {
  // Fire-and-forget per question; a partial submit (one key) is valid (C1). A5: swallow errors.
  function send(key: keyof FeltFeedbackKeys, ok: boolean) {
    postFeedback(scanId, { [key]: ok }).catch(() => {});
  }

  return (
    <section
      style={{
        marginTop: 28,
        padding: "var(--nl-card-pad)",
        borderRadius: "var(--nl-card-radius)",
        border: "1px solid var(--nl-border)",
        background: "var(--nl-surface)",
      }}
    >
      <h2 style={{ fontSize: 15, fontWeight: 700 }}>{copy.feedback.title}</h2>
      <p style={{ fontSize: 13, color: "var(--nl-text-muted)", marginTop: 4 }}>
        {copy.feedback.hint}
      </p>
      {/* C1: two distinct questions, each posting its OWN key independently. */}
      <Question prompt={copy.feedback.scoreQ} onAnswer={(ok) => send("felt_score_ok", ok)} />
      <Question prompt={copy.feedback.obsQ} onAnswer={(ok) => send("felt_obs_ok", ok)} />
    </section>
  );
}
