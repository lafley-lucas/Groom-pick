import { useEffect, useState, type CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import type { ScanResponse, AxisDelta } from "../api";
import { createShareCard } from "../api";
import { Screen, Head, Body, Notice, Kicker, LinkButton } from "../ui";
import { copy } from "../copy";
import AxisResults from "./AxisResults";
import ResultActions from "./ResultActions";
import FeltFeedback from "./FeltFeedback";
import { getBeforeAfter, clearLocalPhotos } from "../scan/localPhotos";

// S-Rescan-Valid (§9.1 row 4, step ⑥). The rich before/after screen.
//
// Hard constraints enforced by WHAT we render:
//   * M5/§6.3 — we render BAND-LABEL transitions (e.g. 시작 단계 → 관리 중), never a number.
//     The payload carries no raw score in before_after, so there is nothing to leak.
//   * #4 — a "down"/"same" direction is shown NEUTRALLY ("유지 중"), never "나빠졌다"/blame.
//     The celebration appears ONLY when any_improvement is true (a comparable up-move).
//   * #6 — comparison is only with the user's past self; friend-share stays OFF (shareOffNote).
//   * #1/#3 — no appearance/looks/bone-structure wording; only stage band labels + the
//     engine's own additive observation/quest text (already inside `scan.axes`, via AxisList).
//   * C2 — if `comparable` is false (shouldn't reach here on a Valid branch, but defensively)
//     we do NOT claim improvement: no celebration, transitions still shown for context only.
export default function ResultRescan({ scan }: { scan: ScanResponse }) {
  const navigate = useNavigate();
  const ba = scan.before_after;

  // Defensive: a Valid branch always carries before_after, but if it's somehow absent we
  // fall back to a plain read (band labels via AxisList) and claim no delta.
  const comparable = ba?.comparable ?? false;
  const anyImprovement = comparable && (ba?.any_improvement ?? false);

  // 사진 비포/애프터: '기기에만' 저장된 직전/방금 사진을 IndexedDB에서 직접 읽는다(서버/라우터 state 0, #9).
  const [photos, setPhotos] = useState<{ before: string | null; after: string | null }>({
    before: null,
    after: null,
  });
  useEffect(() => {
    getBeforeAfter().then(setPhotos).catch(() => {});
  }, []);
  async function removePhotos() {
    await clearLocalPhotos();
    setPhotos({ before: null, after: null });
  }
  const hasPhotoPair = !!photos.before && !!photos.after;

  // ⑧ share card is OPT-IN (default OFF): no auto-share. Only offered on a real improvement
  // ("개선 자랑만") — minting POSTs the scan id; the server signs the card (B5) and re-checks
  // ownership. On success we navigate to the verified card; on failure we stay put (A5: the
  // error body — which the server never fills with user content anyway — is not surfaced).
  const [minting, setMinting] = useState(false);
  async function handleMakeShareCard() {
    if (minting) return;
    setMinting(true);
    try {
      const res = await createShareCard(scan.scan_id);
      navigate("/share", { state: { token: res.token } });
    } catch {
      setMinting(false);
    }
  }

  return (
    <Screen>
      <Kicker>{copy.rescanValid.kicker}</Kicker>
      {/* Honest headline (C2): "한 걸음" only when something truly improved; otherwise a
          neutral "나란히" so the headline never implies progress the body doesn't show (#4). */}
      <Head>{anyImprovement ? copy.rescanValid.head : copy.rescanValid.headSteady}</Head>
      <Body>{copy.rescanValid.sub}</Body>

      {/* Celebration ONLY on a true improvement; otherwise a neutral "유지" note (#4). */}
      {anyImprovement ? (
        <Notice tone="warn">{copy.rescanValid.celebrate}</Notice>
      ) : (
        comparable && <Notice>{copy.rescanValid.steadyNote}</Notice>
      )}

      {/* 사진 비포/애프터(기기에만 저장). 직전·방금 사진이 둘 다 있을 때만. */}
      {hasPhotoPair && (
        <BeforeAfterPhotos before={photos.before!} after={photos.after!} onRemove={removePhotos} />
      )}

      {/* Per-axis band-label transitions (시작 단계 → 관리 중). No numbers (M5). */}
      {comparable && ba && <DeltaList axes={ba.axes} />}

      {/* 두 축 추천(눈썹 추천템 / 피부 B-full)을 같은 형태로 — before/after 화면에서도 동일 노출. */}
      <AxisResults scan={scan} />

      {/* ⑨ felt-accuracy feedback (C1) — rates OUR analysis, not the user (#1/#3). */}
      <FeltFeedback scanId={scan.scan_id} />

      {/* 공통 하단 네비: 이대로 진행하기(/picks) · 다시 찍기 · 홈으로. */}
      <ResultActions scan={scan} />

      {/* ⑧ opt-in (default OFF): offered ONLY on a real improvement — the card is an
          "개선 자랑" of your own progress, not a friend comparison (#6). */}
      {anyImprovement && (
        <LinkButton onClick={handleMakeShareCard}>{copy.shareCard.makeCta}</LinkButton>
      )}

      {/* #6: comparison only with past self; friend-share defaults OFF. */}
      <Notice>{copy.rescanValid.shareOffNote}</Notice>
    </Screen>
  );
}

// 사진 비포/애프터 (기기에만 저장된 사진). #9: 서버/라우터 state가 아니라 IndexedDB(로컬)에서 옴.
// 톤은 비난 0(#4) — '전/후'를 나란히 보여줄 뿐 우열을 매기지 않는다. 명시 고지 + 삭제 버튼 필수.
function BeforeAfterPhotos({
  before,
  after,
  onRemove,
}: {
  before: string;
  after: string;
  onRemove: () => void;
}) {
  const fig: CSSProperties = { flex: 1, margin: 0, minWidth: 0 };
  const cap: CSSProperties = {
    fontSize: 11,
    color: "var(--nl-text-muted)",
    textAlign: "center",
    marginTop: 4,
  };
  const im: CSSProperties = {
    width: "100%",
    aspectRatio: "1 / 1",
    objectFit: "cover",
    borderRadius: "var(--nl-radius-sm)",
    border: "1px solid var(--nl-border)",
    display: "block",
  };
  return (
    <section style={{ marginTop: 20 }}>
      <div style={{ display: "flex", gap: 10 }}>
        <figure style={fig}>
          {/* alt 비움(A5: 의미있는 텍스트 불필요). */}
          <img src={before} alt="" style={im} />
          <figcaption style={cap}>전</figcaption>
        </figure>
        <figure style={fig}>
          <img src={after} alt="" style={im} />
          <figcaption style={cap}>후</figcaption>
        </figure>
      </div>
      <div style={{ fontSize: 11, color: "var(--nl-text-muted)", marginTop: 8, lineHeight: 1.5 }}>
        이 사진은 <strong>이 기기에만</strong> 저장돼요. 서버엔 올라가지 않아요.{" "}
        <button
          type="button"
          onClick={onRemove}
          style={{
            background: "transparent",
            border: "none",
            color: "var(--nl-accent)",
            fontSize: 11,
            cursor: "pointer",
            padding: 0,
            textDecoration: "underline",
            fontFamily: "inherit",
          }}
        >
          기기에서 삭제
        </button>
      </div>
    </section>
  );
}

// Band-label transition list (before → after). A coarse direction word is appended
// NEUTRALLY ("올라감" / "유지 중") — a dip is never phrased as a loss/blame (#4).
function DeltaList({ axes }: { axes: AxisDelta[] }) {
  if (axes.length === 0) return null;
  return (
    <div style={{ marginTop: 20 }}>
      {axes.map((d) => {
        const before = d.band_before ? copy.bandLabel[d.band_before] : "—";
        const after = d.band_after ? copy.bandLabel[d.band_after] : "—";
        return (
          <div
            key={d.axis}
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
              {copy.resultCommon.axisName[d.axis as "eyebrow" | "skin"] ?? d.axis}
            </span>
            <span style={{ fontSize: 13, color: "var(--nl-text-secondary)" }}>
              {/* band-label transition only — never a number */}
              {before} → {after}
              {d.improvement && (
                <strong style={{ marginLeft: 8, color: "var(--nl-accent)" }}>
                  {copy.rescanValid.dir.up}
                </strong>
              )}
              {!d.improvement && (
                <span style={{ marginLeft: 8, color: "var(--nl-text-muted)" }}>
                  {copy.rescanValid.dir[d.direction]}
                </span>
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}
