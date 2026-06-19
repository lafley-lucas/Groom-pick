// 결과 화면 개인화 — 통합 설문(피부타입 + 그루밍 난이도)에서 받은 답을 '물어본 걸 반영했다'는
// 신뢰 라인으로 되돌려준다. 제품/점수는 바꾸지 않는다(백엔드 불변, #5/#8 정직) — 신뢰 레버만.
// 세션에 답이 없으면(직접 진입 등) 아무것도 안 그린다(graceful).
import { getGrooming, groomingResultLine } from "../survey/grooming";
import { getSkinTypeCode, skinTypeLabel } from "../survey/skinQuestions";

export default function GroomingRecap() {
  const groom = getGrooming();
  const typeLabel = skinTypeLabel(getSkinTypeCode());
  if (!groom && !typeLabel) return null;

  return (
    <div style={{ marginTop: 14 }}>
      {typeLabel && (
        <span
          style={{
            display: "inline-block",
            padding: "5px 11px",
            borderRadius: 99,
            background: "var(--nl-accent-soft)",
            color: "var(--nl-accent)",
            fontSize: 12,
            fontWeight: 600,
          }}
        >
          {/* #8: "~다" 단정 금지 — "~에 가까워요". */}
          피부타입 — {typeLabel}에 가까워요
        </span>
      )}
      {groom && (
        <p
          style={{
            marginTop: typeLabel ? 10 : 0,
            fontSize: 13.5,
            lineHeight: 1.55,
            color: "var(--nl-text-secondary)",
          }}
        >
          {groomingResultLine(groom)}
        </p>
      )}
    </div>
  );
}
