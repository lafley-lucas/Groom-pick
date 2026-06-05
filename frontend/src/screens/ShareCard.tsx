/**
 * Share-card screen (⑧, PRD §6.3/§10 step 8, B5). The "개선 자랑" card.
 *
 * Reads a token from either ?token= (a shared link, opened by anyone) or router state (the
 * just-minted card, passed from the result screen). Calls GET /api/share/{token}, which
 * re-verifies the HMAC server-side (B5): a forged/tampered/expired token 404s and we render a
 * friendly "확인할 수 없어요" instead of leaking why (tamper-safe).
 *
 * What it renders (and ONLY this):
 *   * per-axis BAND-LABEL transitions (시작 단계 → 관리 중) — NEVER a number (M5/§6.3),
 *   * the growth-journey level_name + the issued date,
 *   * a #6 note that this is the user's OWN record, not a friend comparison.
 * There is no appearance/looks/bone-structure wording (#1/#3); the tone is additive (#4).
 */
import { useEffect, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { Screen, Head, Body, Notice, Kicker } from "../ui";
import { copy } from "../copy";
import { getShareCard, type ShareCardPayload, type ShareAxisDelta } from "../api";

type LoadState =
  | { phase: "loading" }
  | { phase: "ok"; card: ShareCardPayload }
  | { phase: "error" };

export default function ShareCard() {
  const [params] = useSearchParams();
  const location = useLocation();
  // Token source: ?token= (shared link) OR router state (just-minted, navigated from result).
  const stateToken = (location.state as { token?: string } | null)?.token;
  const token = params.get("token") ?? stateToken ?? "";

  const [state, setState] = useState<LoadState>({ phase: "loading" });

  useEffect(() => {
    let alive = true;
    if (!token) {
      setState({ phase: "error" });
      return;
    }
    getShareCard(token)
      .then((res) => alive && setState({ phase: "ok", card: res.card }))
      // A5: never surface the response body in an error; a verify failure is just "invalid".
      .catch(() => alive && setState({ phase: "error" }));
    return () => {
      alive = false;
    };
  }, [token]);

  if (state.phase === "loading") {
    return (
      <Screen>
        <Body>{copy.shareCard.loading}</Body>
      </Screen>
    );
  }

  if (state.phase === "error") {
    // Tamper-safe fallback (B5): friendly, no detail on why verification failed.
    return (
      <Screen>
        <Head>{copy.shareCard.invalidHead}</Head>
        <Body>{copy.shareCard.invalidSub}</Body>
      </Screen>
    );
  }

  const card = state.card;
  return (
    <Screen>
      <Kicker>{copy.shareCard.kicker}</Kicker>
      <Head>{copy.shareCard.head}</Head>
      <Body>{copy.shareCard.sub}</Body>

      {/* per-axis band-label transitions — never a number (M5/§6.3) */}
      <p style={{ marginTop: 20, fontSize: 13, fontWeight: 600, color: "var(--nl-text-muted)" }}>
        {copy.shareCard.transitionLabel}
      </p>
      {card.axes.map((d) => (
        <TransitionRow key={d.axis} delta={d} />
      ))}

      {/* growth-journey stage + the date — no score */}
      <Notice>
        {copy.shareCard.levelLabel}: <strong>{card.level_name}</strong>
        {" · "}
        {copy.shareCard.dateLabel}: {card.issued_at}
      </Notice>

      {/* #6: this is the user's OWN record, never a friend comparison/leaderboard. */}
      <Notice>{copy.shareCard.ownOnlyNote}</Notice>
    </Screen>
  );
}

// A single band-label transition (before → after). The "up" axes are highlighted; a
// non-up axis is shown neutrally (#4 — never blamed). No number is ever rendered.
function TransitionRow({ delta }: { delta: ShareAxisDelta }) {
  const before = delta.band_before ? copy.bandLabel[delta.band_before] : "—";
  const after = delta.band_after ? copy.bandLabel[delta.band_after] : "—";
  return (
    <div
      style={{
        marginTop: 12,
        padding: "var(--nl-card-pad)",
        borderRadius: "var(--nl-card-radius)",
        border: "1px solid var(--nl-border)",
        background: "var(--nl-surface)",
        display: "flex",
        justifyContent: "space-between",
        alignItems: "baseline",
      }}
    >
      <span style={{ fontSize: 14, fontWeight: 600 }}>
        {copy.resultCommon.axisName[delta.axis as "eyebrow" | "skin"] ?? delta.axis}
      </span>
      <span style={{ fontSize: 13, color: "var(--nl-text-secondary)" }}>
        {before} → {after}
        {delta.improvement && (
          <strong style={{ marginLeft: 8, color: "var(--nl-accent)" }}>
            {copy.rescanValid.dir.up}
          </strong>
        )}
      </span>
    </div>
  );
}
