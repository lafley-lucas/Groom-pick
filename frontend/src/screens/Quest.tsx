/**
 * S-Quest screen (⑤, PRD §6.2/§7.2/§7.3).
 *
 * - Shows the single open quest (always the eyebrow instant win — §6.2). The how-to guide
 *   is rendered INLINE as an expandable accordion (§7.2 — NO separate tab); expanding it
 *   reveals the full 6-step guide built from our OWN GuideSteps (#7 — no external embed,
 *   no iframe; only first-party text).
 * - Up to two verified product cards (#5: no sponsored/ad weight anywhere). Each card shows
 *   the 30-second edu_note, the price_band (§7.3 — a coarse band, NEVER an exact price), and
 *   a link-out to source_url ("올리브영에서 확인 →").
 * - "완료했어요" completes the quest (+50 XP server-side) and pushes the user back to
 *   re-capture — the critical path that closes the scan->improve->rescan loop.
 * - Other validated axes appear as locked "다음에 도전" cards (M5 — one quest at a time).
 * - NO absolute score is shown anywhere (M5/§6.3).
 */
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Screen, Head, Body, Notice, Kicker, PrimaryButton, LinkButton } from "../ui";
import { copy } from "../copy";
import {
  getCurrentQuest,
  completeQuest,
  markGuideViewed,
  postAxisNotify,
  postProductAction,
  type CurrentQuestResponse,
  type GuideStep,
  type NotifiableAxis,
  type ProductCard,
  type ScanResponse,
} from "../api";
import LockedAxisCard from "./LockedAxisCard";
import FaceMarkerOverlay from "./FaceMarkerOverlay";
import EduNote from "./EduNote";
import ProductThumb from "./ProductThumb";
import XpToast from "./XpToast";
import { PHOTO_ENABLED } from "../config/photo";

// F4.4: the locked (not-yet-validated) axes the engine does not have yet. The backend does NOT
// surface these in locked_axes (only VALIDATED axes go there), so the cards are driven from this
// front-end list — exactly as F4.4 designs it. v0: both are unvalidated (isValidated=false).
const LOCKED_AXES: NotifiableAxis[] = ["shave", "sideburn"];

function Accordion({ questId, steps }: { questId: string; steps: GuideStep[] }) {
  const [open, setOpen] = useState(false);
  // Gate-④ instrumentation: fire markGuideViewed exactly ONCE, on the first open. The ref
  // guards against repeat calls (re-open/re-render). Fire-and-forget — never blocks the UI;
  // the server is idempotent (first view wins) and errors are swallowed (A5).
  const fired = useRef(false);

  function toggle() {
    setOpen((v) => {
      const next = !v;
      if (next && !fired.current) {
        fired.current = true;
        markGuideViewed(questId).catch(() => {});
      }
      return next;
    });
  }

  if (!steps.length) return null;
  return (
    <section style={{ marginTop: 20 }}>
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        style={{
          width: "100%",
          textAlign: "left",
          padding: "14px 16px",
          fontSize: 15,
          fontWeight: 600,
          border: "none", // 라이트 리프레시 — 구분선 대신 섀도 위계
          borderRadius: "var(--nl-card-radius)",
          background: "var(--nl-surface)",
          boxShadow: "var(--nl-shadow-card)",
          color: "var(--nl-text-primary)",
          cursor: "pointer",
          font: "inherit",
        }}
      >
        {copy.quest.guideTitle} {open ? "▲" : "▼"}
      </button>
      {open && (
        <ol style={{ margin: "12px 0 0", paddingLeft: 20 }}>
          {steps.map((st) => (
            <li key={st.step_no} style={{ marginBottom: 12 }}>
              <div style={{ fontWeight: 600 }}>{st.title}</div>
              <div style={{ fontSize: 14, color: "var(--nl-text-secondary)", marginTop: 2 }}>
                {st.body}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function ProductCardView({ product, axis }: { product: ProductCard; axis: string }) {
  // 구매 루프(§6.1): 링크아웃 시 link_clicked 적재(fire-and-forget). 실패 무시(A5).
  function onLinkOut() {
    postProductAction({ productId: product.id, action: "link_clicked", axis }).catch(() => {});
  }
  return (
    <li
      style={{
        listStyle: "none",
        background: "var(--nl-surface)",
        boxShadow: "var(--nl-shadow-card)",
        borderRadius: "var(--nl-card-radius)",
        padding: "var(--nl-card-pad)",
        marginTop: 12,
        display: "flex",
        gap: 12,
      }}
    >
      {/* 썸네일(있을 때만) — 없으면 null 이라 기존 텍스트 레이아웃 그대로. */}
      <ProductThumb src={product.image_url} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
          <span style={{ fontWeight: 600 }}>{product.name}</span>
          {/* v2.1: 표시 가격(₩900). 없으면 생략. */}
          {product.price_band && (
            <span
              style={{ fontSize: 13, fontWeight: 700, color: "var(--nl-accent)", whiteSpace: "nowrap" }}
            >
              {product.price_band}
            </span>
          )}
        </div>
        {product.vendor && (
          <div style={{ fontSize: 12, color: "var(--nl-text-muted)", marginTop: 2 }}>{product.vendor}</div>
        )}
        {product.is_starter && (
          <span style={{ fontSize: 12, color: "var(--nl-accent)", fontWeight: 600 }}>
            {copy.quest.starterBadge}
          </span>
        )}
        <EduNote note={product.edu_note} fontSize={14} color="var(--nl-text-secondary)" />
        {/* Link-out only (#7: an external link, never an embedded/iframed player). */}
        {product.source_url && (
          <a
            href={product.source_url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onLinkOut}
            style={{ fontSize: 14, color: "var(--nl-accent)" }}
          >
            {copy.quest.sourceLink}
          </a>
        )}
      </div>
    </li>
  );
}

// F3 opt-in detail. The marker overlay is mounted ONLY after the user taps "자세히 보기" — never
// auto-shown (M5: no marker on the first-result shock surface; this is the deliberate, opt-in
// detail). It needs the engine's per-axis SCORES (scan.axes) to know which region to shade; the
// ScanResponse carries NO image (#9 — the photo travels separately, in the in-memory holder).
function MarkerDetail({ scan }: { scan: ScanResponse }) {
  const [open, setOpen] = useState(false);
  return (
    <section style={{ marginTop: 24 }}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        style={{
          width: "100%",
          textAlign: "left",
          padding: "14px 16px",
          fontSize: 15,
          fontWeight: 600,
          border: "none", // 라이트 리프레시 — 구분선 대신 섀도 위계
          borderRadius: "var(--nl-card-radius)",
          background: "var(--nl-surface)",
          boxShadow: "var(--nl-shadow-card)",
          color: "var(--nl-text-primary)",
          cursor: "pointer",
          font: "inherit",
        }}
      >
        {open ? copy.faceMarker.collapse : copy.faceMarker.expand} {open ? "▲" : "▼"}
      </button>
      {/* Mounted only while open -> the overlay take()s the in-memory photo on mount and clear()s
          it on unmount (collapse), so the bytes never linger (#9). */}
      {open && <FaceMarkerOverlay scan={scan} />}
    </section>
  );
}

export function Quest() {
  const navigate = useNavigate();
  const location = useLocation();
  // Optional: a result screen may forward its ScanResponse here so the opt-in marker detail has
  // the per-axis scores. Absent on a direct visit -> no marker detail (graceful). #9: this object
  // carries scores/bands only, NEVER an image.
  const scan = (location.state as { scan?: ScanResponse } | null)?.scan ?? null;
  const [data, setData] = useState<CurrentQuestResponse | null>(null);
  const [busy, setBusy] = useState(false);
  // ⑦ 퀘스트 완료 XP 토스트(§8). 토스트가 끝나면 재촬영(/capture)으로 이동.
  const [celebrate, setCelebrate] = useState<{ xp: number; leveledUp: boolean; levelName: string } | null>(null);
  // F4.4: which locked axes have had their "알림 받기" tapped (local dedup so a re-tap is inert;
  // the server is also idempotent per device+axis). A5: only the axis enum is involved.
  const [notified, setNotified] = useState<Record<string, boolean>>({});

  async function onRequestNotify(axis: NotifiableAxis) {
    if (notified[axis]) return;
    setNotified((prev) => ({ ...prev, [axis]: true })); // optimistic; idempotent server-side
    try {
      await postAxisNotify(axis);
    } catch {
      // A5: swallow — the error never carries device/PII. Leave the button in its "requested"
      // state (the demand tap is best-effort; the server is the source of truth on retry).
    }
  }

  useEffect(() => {
    getCurrentQuest()
      .then(setData)
      .catch(() => setData({ quest: null, locked_axes: [] }));
  }, []);

  if (data === null) {
    return (
      <Screen>
        <Body>{copy.quest.loading}</Body>
      </Screen>
    );
  }

  const { quest, locked_axes } = data;

  if (!quest) {
    return (
      <Screen>
        <Head>{copy.quest.empty}</Head>
        {/* 사진 off(F-6): 재촬영 대신 루틴으로 — 막다른 길 방지. */}
        {PHOTO_ENABLED ? (
          <PrimaryButton onClick={() => navigate("/capture")}>
            {copy.quest.emptyCta}
          </PrimaryButton>
        ) : (
          <PrimaryButton onClick={() => navigate("/routine")}>루틴 보러 가기</PrimaryButton>
        )}
      </Screen>
    );
  }

  async function onComplete() {
    if (!quest) return;
    setBusy(true);
    try {
      const res = await completeQuest(quest.id);
      // XP를 실제로 받았으면 토스트를 띄우고, 토스트가 끝난 뒤 재촬영으로(critical path).
      // 재완료(0 XP)면 토스트 없이 바로 이동.
      if ((res.xp_awarded ?? 0) > 0) {
        setCelebrate({ xp: res.xp_awarded, leveledUp: res.leveled_up, levelName: res.level_name });
      } else {
        // 완료 직후 재촬영 — '이 축을 관리하고 확인하러 간다'는 신호로 checkAxis 전달(#3 before/after).
        // 사진 off(F-6): 전/후 비교가 불가하므로 기록 탭으로.
        if (PHOTO_ENABLED) navigate("/capture", { state: { checkAxis: quest.axis } });
        else navigate("/progress");
      }
    } catch {
      setBusy(false);
    }
  }

  // BUG5: 축별 카피(피부 퀘스트인데 '눈썹부터…'로 뜨던 문제). 모르는 축이면 기본값 폴백.
  const axisCopy = (quest.axis && copy.quest.byAxis[quest.axis]) || {
    kicker: copy.quest.kicker,
    headline: copy.quest.headline,
    intro: copy.quest.intro,
  };

  // BUG: 눈썹을 이미 완료(축 회전으로 지금은 피부 퀘스트)한 유저에겐 눈썹 '빠른 첫 승리' 카드를
  // 띄우면 안 된다 — 끝낸 일을 다시 권하는 꼴이라 혼란스럽다. locked_axes의 completed 플래그로 판정.
  const eyebrowDone = locked_axes.some((a) => a.axis === "eyebrow" && a.completed);

  return (
    <Screen>
      {celebrate && (
        <XpToast
          xp={celebrate.xp}
          leveledUp={celebrate.leveledUp}
          levelName={celebrate.levelName}
          onDone={() =>
            PHOTO_ENABLED
              ? navigate("/capture", { state: { checkAxis: quest.axis } })
              : navigate("/progress")
          }
        />
      )}
      <Kicker>{axisCopy.kicker}</Kicker>
      <Head>{axisCopy.headline}</Head>
      <Body>{axisCopy.intro}</Body>

      {/* F4.2: when the first quest is the SLOW skin (tracking) track, offer the eyebrow
          "5분 빠른 승리" supplementary card EQUALLY (never forced — a fast dopamine path stays
          open). Backend `offer_quick_win` isn't on this response, so we fall back to quest.axis
          === 'skin' (per spec F4 step 5). No score (#8/M5); additive tone (#4). */}
      {/* 눈썹을 이미 완료한 유저(eyebrowDone)에겐 숨긴다 — 끝낸 축을 다시 권하지 않는다. */}
      {quest.axis === "skin" && !eyebrowDone && PHOTO_ENABLED && (
        <section
          style={{
            marginTop: 20,
            padding: "var(--nl-card-pad)",
            borderRadius: "var(--nl-card-radius)",
            background: "var(--nl-surface)",
            boxShadow: "var(--nl-shadow-card)",
          }}
        >
          <div style={{ fontSize: 15, fontWeight: 600 }}>{copy.quickWin.title}</div>
          <p style={{ fontSize: 13, color: "var(--nl-text-secondary)", marginTop: 6 }}>
            {copy.quickWin.sub}
          </p>
          <LinkButton onClick={() => navigate("/capture")}>{copy.quickWin.cta}</LinkButton>
        </section>
      )}

      <Accordion questId={quest.id} steps={quest.guide_steps} />

      {/* F3: opt-in "자세히 보기" face-region markers — shown ONLY when a ScanResponse (axis
          scores) was forwarded here, and ONLY after the user taps to expand (M5: never on the
          first-result screen, never auto-shown). */}
      {scan && <MarkerDetail scan={scan} />}

      {quest.products.length > 0 && (
        <section style={{ marginTop: 24 }}>
          <h2 style={{ fontSize: 16, fontWeight: 700 }}>{copy.quest.productsTitle}</h2>
          <Notice>{copy.quest.productsHint}</Notice>
          <ul style={{ padding: 0, margin: 0 }}>
            {quest.products.map((p) => (
              <ProductCardView key={p.id} product={p} axis={quest.axis ?? "eyebrow"} />
            ))}
          </ul>
        </section>
      )}

      <PrimaryButton onClick={onComplete} disabled={busy}>
        {copy.quest.complete}
      </PrimaryButton>
      {PHOTO_ENABLED && (
        <LinkButton onClick={() => navigate("/capture")}>{copy.quest.retake}</LinkButton>
      )}

      {locked_axes.length > 0 && (
        <section style={{ marginTop: 32 }}>
          <h2 style={{ fontSize: 16, fontWeight: 700 }}>{copy.quest.lockedTitle}</h2>
          <Notice>{copy.quest.lockedHint}</Notice>
          <ul style={{ padding: 0, margin: "8px 0 0" }}>
            {locked_axes.map((a) => {
              // BUG6: 완료한 축은 잠금(🔒)이 아니라 '완료 ✓'로 — 끝낸 축이 잠긴 듯 보이던 문제.
              const name =
                copy.resultCommon.axisName[a.axis as "eyebrow" | "skin"] ?? a.display_name;
              return (
                <li
                  key={a.axis}
                  style={{
                    listStyle: "none",
                    padding: "14px 16px",
                    marginTop: 8,
                    border: a.completed
                      ? "1px solid var(--nl-ok)"
                      : "1px dashed var(--nl-border-strong)",
                    borderRadius: "var(--nl-card-radius)",
                    color: a.completed ? "var(--nl-ok)" : "var(--nl-text-muted)",
                    fontWeight: a.completed ? 600 : 400,
                  }}
                >
                  {a.completed ? `✓ ${name} · 완료` : `🔒 ${name}`}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* F4.4: locked axes the ENGINE doesn't have yet (면도/구레나룻, gate ①). Driven by the
          front-end config, NOT locked_axes (which only carries VALIDATED axes). Launch-date
          teaser + demand-signal button. NO score/analysis (M5/#8). v0: both unvalidated. */}
      <section style={{ marginTop: 32 }}>
        <h2 style={{ fontSize: 16, fontWeight: 700 }}>{copy.lockedAxis.sectionTitle}</h2>
        <Notice>{copy.lockedAxis.sectionHint}</Notice>
        <ul style={{ padding: 0, margin: "8px 0 0" }}>
          {LOCKED_AXES.map((axis) => (
            <LockedAxisCard
              key={axis}
              axis={axis}
              // v0: shave/sideburn are not validated yet (gate ①). TODO(post-launch): source
              // this from the API once it reports live is_validated.
              isValidated={false}
              onRequestNotify={onRequestNotify}
              notifyRequested={!!notified[axis]}
            />
          ))}
        </ul>
      </section>

      <Notice>{copy.quest.disclaimer}</Notice>
    </Screen>
  );
}
