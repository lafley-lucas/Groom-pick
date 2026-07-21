// 바우만 리포트(2026-06-16) — 사진 전 미리보기. 타입 히어로 → 컨셉 밴드 → 추천 루틴 → 사진 CTA.
// 디자인: 현재 웜 크림 테마(--nl-*)·ui.tsx 재사용, 새 색/이모지 금지. 밴드색은 빨강 금지(#4):
// good=세이지, normal=뮤트, watch=브론즈(긍정 프레임). severe → 피부과 권유 카드(제품 차단 §7).
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { SkinReport as SkinReportData } from "../api";
import { readReport } from "../survey/reportStash";
import { Screen, Kicker, Head, Body, Notice, PrimaryButton } from "../ui";
import { trackEvent } from "../ga";
import ProductPicks from "./ProductPicks";
import { PHOTO_ENABLED } from "../config/photo";

const LEVEL_COLOR: Record<string, string> = {
  good: "var(--nl-ok)",        // 세이지
  normal: "var(--nl-text-faint)",
  watch: "var(--nl-accent)",   // 브론즈 — 신호등 빨강 금지(#4)
};
const LEVEL_LABEL: Record<string, string> = { good: "양호", normal: "보통", watch: "주의" };

export default function SkinReport() {
  const nav = useNavigate();
  const [report] = useState<SkinReportData | null>(() => readReport());

  // 직접 진입/새로고침으로 stash 없음 → 설문부터 다시(graceful).
  useEffect(() => {
    if (!report) nav("/start", { replace: true });
  }, [report, nav]);

  // 리포트가 실제 렌더될 때 1회 — 전환 분모(report는 lazy init라 안정적, 중복 발화 없음).
  useEffect(() => {
    if (report) {
      trackEvent("report_view", {
        baumann_type: report.baumann_type,
        safety_gate: report.safety_gate,
        confidence: report.confidence,
      });
    }
  }, [report]);

  if (!report) return null;

  const severe = report.safety_gate === "severe";

  return (
    <Screen>
      <div className="nl-stagger">
        <Kicker>빠른 피부 리포트</Kicker>

        {/* 타입 히어로 — 4글자 크게 + 친근한 이름 + 신뢰도 */}
        <div style={{ marginTop: 8 }}>
          <div
            style={{
              fontFamily: "var(--nl-font-display)",
              fontSize: 44,
              fontWeight: 560 as never,
              letterSpacing: "0.08em",
              color: "var(--nl-text-primary)",
            }}
          >
            {report.baumann_type}
          </div>
          <Head>{report.type_name}</Head>
        </div>

        {severe ? (
          /* 안전 게이트 severe — 제품/루틴 숨기고 피부과 권유 (§7) */
          <Notice tone="warn">
            지금은 올라온 트러블이 넓고 따가운 단계로 보여요. 제품을 권하기보다,
            가까운 <b>피부과</b> 진료를 먼저 받아보시길 권해요. 가라앉은 뒤에 다시 봐드릴게요.
          </Notice>
        ) : (
          <>
            {/* 컨셉 밴드 — '답변 기반' 명시(측정 아님 #4) */}
            {report.concern_bands.length > 0 && (
              <p style={{ fontSize: 12, color: "var(--nl-text-muted)", marginTop: 20 }}>
                답변 기반이에요 — 측정값이 아니라 셀피로 더 정확하게 잡을 수 있어요.
              </p>
            )}
            {report.concern_bands.map((b) => (
              <div key={b.dim} style={{ marginTop: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                  <span style={{ color: "var(--nl-text-secondary)" }}>{b.label}</span>
                  <span style={{ color: LEVEL_COLOR[b.level], fontWeight: 600 }}>
                    {LEVEL_LABEL[b.level]}
                  </span>
                </div>
                <div style={{ height: 6, borderRadius: 3, background: "var(--nl-surface-2)", marginTop: 6 }}>
                  <div
                    style={{
                      width: `${b.score}%`,
                      height: "100%",
                      borderRadius: 3,
                      background: LEVEL_COLOR[b.level],
                    }}
                  />
                </div>
              </div>
            ))}

            {/* 효과 태그 칩 (노출용, pole 기반) */}
            {report.effect_tags?.length ? (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 20 }}>
                {report.effect_tags.map((t) => (
                  <span key={t} style={{
                    fontSize: 12, padding: "5px 11px", borderRadius: 99,
                    background: "var(--nl-surface-2)", color: "var(--nl-text-secondary)",
                  }}>{t}</span>
                ))}
              </div>
            ) : null}

            {/* 추천 루틴 — 코어(클렌징·보습·선크림) + '전체 루틴 보기'로 토너/수분세럼 확장(§6) */}
            <p style={{ fontSize: 18, fontWeight: 600, color: "var(--nl-text-primary)", marginTop: 24 }}>
              추천 루틴
            </p>
            {(() => {
              const isExtra = (c: string) => c === "토너" || c === "수분세럼";
              const core = report.routine.steps.filter((s) => !isExtra(s.category));
              const extra = report.routine.steps.filter((s) => isExtra(s.category));
              const timeLabel = (t: string) => (t === "am" ? "아침" : t === "pm" ? "저녁" : "아침·저녁");
              const stepProducts = (s: (typeof report.routine.steps)[number]) =>
                [s.product_primary, s.product_alt, ...s.rest].filter(Boolean) as NonNullable<
                  (typeof report.routine.steps)[number]["product_primary"]
                >[];
              const renderStep = (s: (typeof report.routine.steps)[number]) => {
                const prods = stepProducts(s);
                return prods.length > 0 ? (
                  <ProductPicks
                    key={s.slot_id}
                    title={`${s.category} · ${timeLabel(s.time_of_day)}`}
                    axis="skin"
                    products={prods}
                    collapsible
                  />
                ) : (
                  <div key={s.slot_id} style={{
                    marginTop: 12, padding: "var(--nl-card-pad)", borderRadius: "var(--nl-card-radius)",
                    background: "var(--nl-surface)", boxShadow: "var(--nl-shadow-card)",
                  }}>
                    <div style={{ fontSize: 11, color: "var(--nl-text-muted)" }}>{timeLabel(s.time_of_day)}</div>
                    <div style={{ fontSize: 15, fontWeight: 600, marginTop: 2 }}>{s.category} · 준비 중</div>
                  </div>
                );
              };
              return (
                <>
                  {core.map(renderStep)}
                  {extra.length > 0 && (
                    <details style={{ marginTop: 12 }}>
                      <summary style={{ fontSize: 13, color: "var(--nl-accent)", cursor: "pointer" }}>
                        전체 루틴 보기 ({extra.length})
                      </summary>
                      {extra.map(renderStep)}
                    </details>
                  )}
                </>
              );
            })()}
          </>
        )}

        {/* 정밀화 CTA — 사진 on: 셀피(트러블 자가보고 값 전달) / off(F-6): v2 정밀 리포트. */}
        {PHOTO_ENABLED ? (
          <PrimaryButton
            onClick={() => {
              trackEvent("report_to_photo", {
                baumann_type: report.baumann_type,
                safety_gate: report.safety_gate,
              });
              nav("/capture", { state: { troubleSelfReport: report.safety_gate } });
            }}
          >
            {severe ? "그래도 사진 찍어 볼래요" : "사진 한 장으로 더 정확하게"}
          </PrimaryButton>
        ) : (
          <PrimaryButton onClick={() => nav("/test/precision")}>
            정밀 리포트로 확정하기 · 64문항
          </PrimaryButton>
        )}
        {report.confidence === "low" && !severe && (
          <Body>
            {PHOTO_ENABLED
              ? "지금은 답변만으로 잡은 거라, 셀피 한 장이면 훨씬 정확해져요."
              : "지금은 간단 체크 기반이라, 64문항 정밀 리포트가 훨씬 정확해요."}
          </Body>
        )}
      </div>
    </Screen>
  );
}
