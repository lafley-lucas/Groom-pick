// 리커트 5점 문항(핸드오프 §A-1). 3요소(context/statement/anchors) 전부 렌더 — F-3:
// 상황 앵커 없는 맨 숫자 척도 금지. 탭 1회 = 선택 + 자동 다음(onSelect가 진행 담당).
// 선택 상태는 브랜드 골드(--nl-accent, #C9A86A 계열) — 신호등 색 금지.
import type { CSSProperties } from "react";

const DOT = 44;

const dotBase: CSSProperties = {
  width: DOT,
  height: DOT,
  borderRadius: 99,
  border: "1.5px solid var(--nl-border)",
  background: "var(--nl-surface)",
  color: "var(--nl-text-secondary)",
  fontSize: 15,
  fontWeight: 600,
  cursor: "pointer",
  font: "inherit",
  display: "grid",
  placeItems: "center",
};

export default function LikertScale({
  context,
  statement,
  anchors,
  scaleLabels,
  value,
  onSelect,
}: {
  context?: string;
  statement: string;
  anchors?: Record<string, string>;
  scaleLabels?: Record<string, string>;
  value?: number;
  onSelect: (v: number) => void;
}) {
  const low = scaleLabels?.["1"] ?? "전혀 아니다";
  const high = scaleLabels?.["5"] ?? "정확히 그렇다";
  return (
    <div>
      {context && (
        <p style={{ margin: "18px 0 0", fontSize: 13, lineHeight: 1.5, color: "var(--nl-text-muted)" }}>
          {context}
        </p>
      )}
      <p
        style={{
          margin: "6px 0 0",
          fontFamily: "var(--nl-font-display)",
          fontSize: 22,
          lineHeight: 1.4,
          fontWeight: 600,
          color: "var(--nl-text-primary)",
        }}
      >
        {statement}
      </p>

      <div role="radiogroup" aria-label={statement} style={{ display: "flex", justifyContent: "space-between", gap: 6, marginTop: 22 }}>
        {[1, 2, 3, 4, 5].map((v) => {
          const selected = value === v;
          return (
            <div key={v} style={{ display: "grid", justifyItems: "center", gap: 6, flex: 1 }}>
              <button
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={`${v}점${v === 1 ? ` · ${low}` : v === 5 ? ` · ${high}` : ""}`}
                className="nl-press"
                onClick={() => onSelect(v)}
                style={{
                  ...dotBase,
                  ...(selected
                    ? { background: "var(--nl-accent)", borderColor: "var(--nl-accent)", color: "#fff" }
                    : {}),
                }}
              >
                {v}
              </button>
              {/* 척도 공통 라벨은 1·5 아래에만 — 2·3·4는 숫자만(§A-1). */}
              <span style={{ fontSize: 11, lineHeight: 1.3, color: "var(--nl-text-muted)", textAlign: "center", minHeight: 14 }}>
                {v === 1 ? low : v === 5 ? high : ""}
              </span>
            </div>
          );
        })}
      </div>

      {/* 끝점 앵커 힌트(muted) — 1·5가 구체적으로 어떤 상태인지. */}
      {anchors && (anchors["1"] || anchors["5"]) && (
        <div
          style={{
            marginTop: 14,
            padding: "10px 12px",
            borderRadius: "var(--nl-radius-sm)",
            background: "var(--nl-surface-2)",
            fontSize: 12,
            lineHeight: 1.55,
            color: "var(--nl-text-muted)",
          }}
        >
          {anchors["1"] && <div>1 · {anchors["1"]}</div>}
          {anchors["5"] && <div>5 · {anchors["5"]}</div>}
        </div>
      )}
    </div>
  );
}
