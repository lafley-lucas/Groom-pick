// 트러블 자가보고 (핸드오프 v2.1 §5.5, CP-6a). 피부 축 전용, 셀카 직전 1문항.
// 진단이 아니라 본인 선택 → #8(진단 금지) 우회. 선택값은 /capture로 넘겨 scan 요청에 실린다.
// (이미지는 router state에 절대 안 실음(#9/A5) → 트러블은 셀카 '전'에 받는다.)
import { useLocation, useNavigate, type Location } from "react-router-dom";
import type { CSSProperties } from "react";
import { Screen, Head, Body, Notice } from "../ui";
import type { TroubleLevel } from "../api";

const OPTIONS: { level: TroubleLevel; title: string; sub: string; dots: number }[] = [
  { level: "none", title: "없음 · 거의 없음", sub: "깨끗한 편이에요", dots: 0 },
  { level: "mild", title: "한두 개 ~ 일곱여덟 개", sub: "군데군데 조금 있어요", dots: 4 },
  { level: "severe", title: "여러 개가 넓게", sub: "꽤 올라와 있어요", dots: 9 },
];

function Dots({ n }: { n: number }) {
  return (
    <span
      aria-hidden
      style={{ display: "inline-grid", gridTemplateColumns: "repeat(3, 7px)", gap: 4, flexShrink: 0 }}
    >
      {Array.from({ length: 9 }).map((_, i) => (
        <span
          key={i}
          style={{
            width: 7,
            height: 7,
            borderRadius: 99,
            background: i < n ? "var(--nl-accent)" : "var(--nl-border-strong)",
          }}
        />
      ))}
    </span>
  );
}

const optBtn: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 14,
  width: "100%",
  textAlign: "left",
  marginTop: 12,
  padding: "var(--nl-card-pad)",
  borderRadius: "var(--nl-card-radius)",
  border: "none",
  boxShadow: "var(--nl-shadow-card)",
  background: "var(--nl-surface)",
  color: "var(--nl-text-primary)",
  cursor: "pointer",
  fontFamily: "inherit",
};

export default function TroubleReport() {
  const nav = useNavigate();
  const loc = useLocation() as Location;
  const intakeId = (loc.state as { intakeId?: string } | null)?.intakeId;

  function pick(level: TroubleLevel) {
    // 이미지 없이 trouble 문자열만 다음 화면으로 — #9/A5 안전.
    nav("/capture", {
      state: { ...(intakeId ? { intakeId } : {}), troubleSelfReport: level },
    });
  }

  return (
    <Screen>
      <Head>요즘 올라온 트러블, 얼마나 있나요?</Head>
      <Body>대략적인 느낌이면 돼요. 정확히 세지 않아도 괜찮아요.</Body>

      {OPTIONS.map((o) => (
        <button key={o.level} type="button" style={optBtn} onClick={() => pick(o.level)}>
          <Dots n={o.dots} />
          <span style={{ flex: 1 }}>
            <span style={{ fontSize: 15, fontWeight: 600 }}>{o.title}</span>
            <span style={{ display: "block", fontSize: 13, color: "var(--nl-text-muted)", marginTop: 3 }}>
              {o.sub}
            </span>
          </span>
        </button>
      ))}

      {/* #8 / #4: 진단·불안 톤 0. 고정 노출. */}
      <Notice>진단이 아니에요. 더 잘 맞는 걸 골라드리려고 여쭤봐요.</Notice>
    </Screen>
  );
}
