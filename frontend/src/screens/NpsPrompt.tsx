/**
 * ⑨ NPS "재미있나요?" widget (M1 / D7). A small opt-in self-report of fun, posting a single
 * bounded 0–10 rating to /api/nps.
 *
 * Tone is positive/neutral with no manipulation (#4); it is a self-report, never a comparison
 * to other people (#6), and renders NO absolute groomed-state score (M5/§6.3). It does not nag:
 * once answered (or dismissed) it collapses to a quiet "고마워요" ack. A5: postNps never logs
 * the body and a failed post is swallowed (the local "answered" state still resolves so the
 * widget never gets stuck pestering).
 */
import { useState } from "react";
import { postNps } from "../api";
import { copy } from "../copy";

const SCALE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

export default function NpsPrompt() {
  const [answered, setAnswered] = useState(false);

  function choose(rating: number) {
    if (answered) return;
    setAnswered(true); // resolve locally first so the UI never nags, even on a failed post (A5)
    postNps(rating).catch(() => {});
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
      <h2 style={{ fontSize: 15, fontWeight: 700 }}>{copy.nps.prompt}</h2>
      {answered ? (
        <p style={{ fontSize: 13, color: "var(--nl-text-muted)", marginTop: 6 }}>
          {copy.nps.thanks}
        </p>
      ) : (
        <>
          <p style={{ fontSize: 13, color: "var(--nl-text-muted)", marginTop: 4 }}>
            {copy.nps.hint}
          </p>
          <div
            role="group"
            aria-label={copy.nps.prompt}
            style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}
          >
            {SCALE.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => choose(n)}
                style={{
                  flex: "1 0 14%",
                  minWidth: 32,
                  padding: "10px 0",
                  borderRadius: 10,
                  border: "1px solid var(--nl-border)",
                  background: "var(--nl-surface)",
                  color: "var(--nl-text-primary)",
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: "pointer",
                  font: "inherit",
                }}
              >
                {n}
              </button>
            ))}
          </div>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              marginTop: 6,
              fontSize: 11,
              color: "var(--nl-text-muted)",
            }}
          >
            <span>{copy.nps.lowLabel}</span>
            <span>{copy.nps.highLabel}</span>
          </div>
        </>
      )}
    </section>
  );
}
