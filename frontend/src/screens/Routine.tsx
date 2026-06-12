/**
 * Routine check-in screen (⑦, PRD §6.2, M3 — "4주 죽은 구간 살리기").
 *
 * Daily routine check-in buttons (the closed CHECKIN_TYPES set). Tapping one logs the action,
 * shows the XP gained + the current streak, and surfaces any POSITIVE celebration — a level-up
 * 진급, a new 도감 card, or a streak/주간 reward. Tone is additive (#4 — never a demotion,
 * never loss-shaming), never manipulative/gambling (the surprise schedule is fixed server-side,
 * §6.2), NEVER an appearance/looks word (#1/#3), and NEVER a comparison to anyone else (#6).
 *
 * §6.3: this screen does NOT render the absolute groomed-state score — that lives only on
 * /progress. A same-day repeat is handled gracefully ("오늘은 이미 인증했어요").
 */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Screen, Head, Body, Notice, Kicker, LinkButton } from "../ui";
import { copy } from "../copy";
import {
  postCheckin,
  CHECKIN_TYPES,
  type CheckinType,
  type CheckinResponse,
} from "../api";

function Celebration({ result }: { result: CheckinResponse }) {
  // Positive-only surfaces. Nothing here can read as a loss/penalty (#4).
  return (
    <div>
      {result.leveled_up && (
        <Notice tone="warn">
          🎉 {copy.routine.levelUp} ({result.level_name})
        </Notice>
      )}
      {result.new_cards.map((c) => (
        <Notice key={c.code} tone="warn">
          🃏 {copy.routine.newCard} {copy.cardName[c.code] ?? c.code}
        </Notice>
      ))}
      {result.new_rewards.map((r) => (
        <Notice key={`${r.kind}:${r.period_key}`} tone="warn">
          ✨ {copy.routine.newReward}
        </Notice>
      ))}
    </div>
  );
}

export default function Routine() {
  const navigate = useNavigate();
  const [result, setResult] = useState<CheckinResponse | null>(null);
  const [busy, setBusy] = useState(false);

  async function onCheckin(type: CheckinType) {
    setBusy(true);
    try {
      const res = await postCheckin(type);
      setResult(res);
    } catch {
      // A5: never surface the request/response body in an error message.
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Kicker>{copy.routine.kicker}</Kicker>
      <Head>{copy.routine.head}</Head>
      <Body>{copy.routine.sub}</Body>

      <div style={{ marginTop: 20, display: "flex", flexWrap: "wrap", gap: 10 }}>
        {CHECKIN_TYPES.map((t) => (
          <button
            key={t}
            type="button"
            disabled={busy}
            onClick={() => onCheckin(t)}
            style={{
              flex: "1 0 28%",
              padding: "14px 8px",
              borderRadius: "var(--nl-card-radius)",
              border: "none",
              boxShadow: "var(--nl-shadow-card)",
              background: "var(--nl-surface)",
              color: "var(--nl-text-primary)",
              fontSize: 15,
              fontWeight: 600,
              cursor: busy ? "default" : "pointer",
              font: "inherit",
            }}
          >
            {copy.routine.types[t] ?? t}
          </button>
        ))}
      </div>

      {result && (
        <section style={{ marginTop: 24 }}>
          {result.already_done_today ? (
            <Notice>{copy.routine.alreadyDone}</Notice>
          ) : (
            <Notice tone="warn">
              +{result.xp_awarded} XP · {copy.routine.streakLabel} {result.streak_days}
              {copy.routine.streakUnit}
            </Notice>
          )}
          <Celebration result={result} />
        </section>
      )}

      <LinkButton onClick={() => navigate("/progress")}>
        {copy.routine.progressLink}
      </LinkButton>
    </Screen>
  );
}
