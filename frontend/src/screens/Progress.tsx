/**
 * Progress screen — the "내 진행" tab (⑦, PRD §6.3).
 *
 * This is the ONLY surface allowed to render the absolute groomed-state number (total_score).
 * Everywhere else (result/quest/routine) it is suppressed (M5/§6.3). Even here it is framed as
 * a personal baseline, never a grade/rank (#1/#4), and there is NO comparison to anyone else
 * (#6 — no leaderboard/percentile; the only comparison is "어제의 나"). NO appearance/looks or
 * bone-structure wording (#1/#3); no image/PII (#9/A5 — cards are opaque codes).
 *
 * The 도감 shows earned cards plus locked silhouettes for the codes not yet earned (the user
 * fills their OWN collection — again, no cross-user surface).
 */
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Screen, Head, Notice, Kicker } from "../ui";
import { copy, rewardLabel } from "../copy";
import { getProgress, type ProgressResponse } from "../api";
import NpsPrompt from "./NpsPrompt";

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div
      style={{
        flex: 1,
        padding: "14px 12px",
        borderRadius: "var(--nl-card-radius)",
        border: "1px solid var(--nl-border)",
        background: "var(--nl-surface)",
        textAlign: "center",
      }}
    >
      <div style={{ fontSize: 12, color: "var(--nl-text-muted)" }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }}>{value}</div>
    </div>
  );
}

function Collection({ data }: { data: ProgressResponse }) {
  const earned = new Map(data.collection.map((c) => [c.code, c]));
  return (
    <section style={{ marginTop: 28 }}>
      <h2 style={{ fontSize: 16, fontWeight: 700 }}>{copy.progress.collectionTitle}</h2>
      <Notice>{copy.progress.collectionHint}</Notice>
      <ul style={{ padding: 0, margin: "8px 0 0", display: "flex", flexWrap: "wrap", gap: 10 }}>
        {data.all_card_codes.map((code) => {
          const got = earned.has(code);
          return (
            <li
              key={code}
              style={{
                listStyle: "none",
                flex: "1 0 28%",
                padding: "16px 8px",
                textAlign: "center",
                borderRadius: "var(--nl-card-radius)",
                border: got ? "1px solid var(--nl-accent)" : "1px dashed var(--nl-border-strong)",
                color: got ? "var(--nl-text-primary)" : "var(--nl-text-muted)",
                background: got ? "var(--nl-surface)" : "transparent",
              }}
            >
              <div style={{ fontSize: 22 }}>{got ? "🃏" : "🔒"}</div>
              <div style={{ fontSize: 12, marginTop: 6 }}>
                {got ? (copy.cardName[code] ?? code) : copy.progress.lockedCard}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function Progress() {
  const navigate = useNavigate();
  const [data, setData] = useState<ProgressResponse | null>(null);

  useEffect(() => {
    getProgress()
      .then(setData)
      .catch(() => setData(null));
  }, []);

  if (data === null) {
    return (
      <Screen>
        <Head>{copy.progress.loading}</Head>
      </Screen>
    );
  }

  return (
    <Screen>
      <Kicker>{copy.progress.kicker}</Kicker>
      <Head>{copy.progress.head}</Head>

      <div style={{ marginTop: 20, display: "flex", gap: 10 }}>
        <Stat label={copy.progress.levelLabel} value={data.level_name} />
        <Stat
          label={copy.progress.streakLabel}
          value={`${data.streak_days}${copy.progress.streakUnit}`}
        />
      </div>

      {/* §6.3: the absolute groomed-state score — allowed HERE and only here. */}
      <section style={{ marginTop: 16 }}>
        <Stat label={copy.progress.scoreLabel} value={String(data.total_score)} />
        <Notice>{copy.progress.scoreNote}</Notice>
      </section>

      <Collection data={data} />

      <section style={{ marginTop: 28 }}>
        <h2 style={{ fontSize: 16, fontWeight: 700 }}>{copy.progress.rewardsTitle}</h2>
        {data.rewards.length === 0 ? (
          <Notice>{copy.progress.rewardsEmpty}</Notice>
        ) : (
          <ul style={{ padding: 0, margin: "8px 0 0" }}>
            {data.rewards.map((r) => (
              <li
                key={`${r.kind}:${r.period_key}`}
                style={{
                  listStyle: "none",
                  padding: "12px 14px",
                  marginTop: 8,
                  borderRadius: "var(--nl-card-radius)",
                  border: "1px solid var(--nl-border)",
                }}
              >
                ✨ {rewardLabel(r.kind, r.period_key)}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ⑨ NPS "재미있나요?" (M1 / D7) — self-report only, no comparison/score (#6/M5). */}
      <NpsPrompt />

      <button
        type="button"
        onClick={() => navigate("/routine")}
        style={{
          width: "100%",
          marginTop: 24,
          padding: 8,
          border: "none",
          background: "transparent",
          color: "var(--nl-accent)",
          fontSize: 14,
          cursor: "pointer",
          font: "inherit",
        }}
      >
        {copy.progress.routineLink}
      </button>
    </Screen>
  );
}
