// "피부 타입 확인" 공통 템플릿(핸드오프 §B-3) — 두 트랙(12v2/64v2)이 같은 셰이프를 렌더.
// 불변: "진단" 금지(부인 문구 제외) / 숫자 점수 헤드라인 금지 / 신호등 색 금지 / 링크아웃 온리.
import type { CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import type { SkinReportFull } from "../api";
import { Kicker, Head, Notice, PrimaryButton } from "../ui";
import AxisSpectrum from "./AxisSpectrum";
import ProductPicks from "./ProductPicks";
import ReportFeedback from "./ReportFeedback";

export default function TypeReportView({
  report,
  onRetake,
}: {
  report: SkinReportFull;
  onRetake: () => void;
}) {
  const nav = useNavigate();
  const estimate = report.estimate === true;
  const severe = report.safety_gate === "severe";
  const hasBoundaryAxis = Object.values(report.axes).some((a) => a.strength_band === "weak");

  return (
    <div className="nl-stagger">
      <Kicker>피부 타입 리포트</Kicker>

      {/* 타입 히어로 — 코드 크게 + 별명. 12문항 트랙은 "추정" 배지 병기(F-4). */}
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
          {report.type_code}
        </div>
        <Head>{report.nickname}</Head>
        {estimate && (
          <span
            style={{
              display: "inline-block",
              marginTop: 8,
              padding: "4px 10px",
              borderRadius: 99,
              background: "var(--nl-accent-soft)",
              color: "var(--nl-accent)",
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            간단 체크 기반 추정
          </span>
        )}
      </div>

      {/* 낮은 확신(무성의 응답·경계 근접) — 넛지만, 결과 차단 아님(CP-10). */}
      {report.confidence === "low" && (
        <Notice>
          답이 한쪽으로 몰려 있거나 경계에 가까워요. 정밀 리포트로 다시 재보는 걸 권장해요.
        </Notice>
      )}

      {report.result_copy?.headline && (
        <p style={{ marginTop: 12, fontSize: 15, lineHeight: 1.55, fontWeight: 600, color: "var(--nl-text-primary)" }}>
          {report.result_copy.headline}
        </p>
      )}
      {report.result_copy?.tips && report.result_copy.tips.length > 0 && (
        <ul style={{ listStyle: "none", margin: "14px 0 0", padding: 0 }}>
          {report.result_copy.tips.map((t, i) => (
            <li key={i} style={{ display: "flex", alignItems: "flex-start", gap: 10, marginTop: i === 0 ? 0 : 10 }}>
              <span aria-hidden style={{ flex: "none", marginTop: 7, width: 6, height: 6, borderRadius: 99, background: "var(--nl-accent)" }} />
              <span style={{ fontSize: 14, lineHeight: 1.6, color: "var(--nl-text-secondary)" }}>{t}</span>
            </li>
          ))}
        </ul>
      )}

      {/* §B-3 위→아래 순서: 4축(3) → 관리 방향(4) → 효과 태그(5) → 정밀 CTA(6) → 제품(7). */}
      {/* 4축 스펙트럼 — 질적 라벨만(숫자 없음). weak 축은 "경계" 라벨(서버 strength_label). */}
      <p style={{ fontSize: 18, fontWeight: 600, color: "var(--nl-text-primary)", marginTop: 24 }}>
        내 피부 4축
      </p>
      {Object.entries(report.axes).map(([ax, a]) => (
        <AxisSpectrum key={ax} axis={a} />
      ))}

      {/* 핵심 관리 방향(§B-3-4) — 보습/진정 수준, 효능 과장 금지(서버 동결 카피). */}
      {report.care_directions.length > 0 && (
        <>
          <p style={{ fontSize: 18, fontWeight: 600, color: "var(--nl-text-primary)", marginTop: 24 }}>
            핵심 관리 방향
          </p>
          {report.care_directions.map((c, i) => (
            <div
              key={i}
              style={{
                marginTop: 12,
                padding: "var(--nl-card-pad)",
                borderRadius: "var(--nl-card-radius)",
                background: "var(--nl-surface)",
                boxShadow: "var(--nl-shadow-card)",
                fontSize: 14,
                lineHeight: 1.6,
                color: "var(--nl-text-secondary)",
              }}
            >
              {c}
            </div>
          ))}
        </>
      )}

      {/* 효과 태그(§B-3-5) — 관리 방향 아래. */}
      {report.effect_tags.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 18 }}>
          {report.effect_tags.map((t) => (
            <span
              key={t}
              style={{
                padding: "5px 11px",
                borderRadius: 99,
                background: "var(--nl-surface-2)",
                color: "var(--nl-text-secondary)",
                fontSize: 12,
                fontWeight: 600,
              }}
            >
              {t}
            </span>
          ))}
        </div>
      )}

      {/* 12문항 트랙 한정: 정밀 확정 CTA(§B-3-6) — 제품보다 먼저. 경계 축 있으면 강조 카피. */}
      {estimate && (
        <>
          {hasBoundaryAxis && (
            <p style={{ marginTop: 20, fontSize: 13, lineHeight: 1.55, color: "var(--nl-text-secondary)" }}>
              경계에 걸친 축이 있어요 — 64문항 정밀 리포트가 타입을 더 확실하게 갈라줘요.
            </p>
          )}
          <PrimaryButton onClick={() => nav("/test/precision")}>
            정밀 리포트로 확정하기 · 64문항
          </PrimaryButton>
        </>
      )}

      {/* severe 게이트(F-7): 제품 대신 진정·피부과 권유 카드만(§B-3-7). */}
      {severe ? (
        <Notice tone="warn">
          지금은 트러블이 심한 상태라 제품 추천을 잠시 쉬어갈게요. 자극을 줄이고(순한 세안·보습만),
          증상이 이어지면 피부과 상담을 먼저 받아보는 게 좋아요.
        </Notice>
      ) : (
        report.products.length > 0 && (
          <ProductPicks
            title="추천 제품"
            axis="skin"
            products={report.products}
            instrumentId={report.instrument_id}
            collapsible
          />
        )
      )}

      <p style={{ marginTop: 16, textAlign: "center", fontSize: 12, lineHeight: 1.5, color: "var(--nl-text-faint)" }}>
        {report.disclaimer}
      </p>

      <ReportFeedback instrumentId={report.instrument_id} />

      <div style={{ display: "flex", justifyContent: "center", gap: 14, marginTop: 12 }}>
        <button type="button" className="nl-press" onClick={onRetake} style={ghost}>
          다시 테스트
        </button>
        <button type="button" className="nl-press" onClick={() => nav("/")} style={ghost}>
          홈으로
        </button>
      </div>
    </div>
  );
}

const ghost: CSSProperties = {
  background: "transparent",
  border: "none",
  color: "var(--nl-text-muted)",
  fontSize: 13,
  fontWeight: 600,
  padding: "6px 10px",
  cursor: "pointer",
  font: "inherit",
};
