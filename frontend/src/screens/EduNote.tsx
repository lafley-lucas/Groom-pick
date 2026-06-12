// 추천 카드용 edu_note 렌더(핸드오프 A0.1 / CP-COPY-1). 카드엔 첫 문장만, 나머지는 '사용법 ▾'로 접어둔다.
// 카드는 '구매 결정' 자리이지 '사용 튜토리얼' 자리가 아니다(A0). 풀 사용법은 가이드 화면에서 본다.
// 카드 전체가 <a>로 감싸여 있어, 토글 클릭이 링크 이동으로 새지 않도록 preventDefault/stopPropagation 한다.
import { useState, type CSSProperties } from "react";
import { splitFirstSentence } from "../text";

export default function EduNote({
  note,
  fontSize = 11,
  color = "var(--nl-text-muted)",
}: {
  note: string | null | undefined;
  fontSize?: number;
  color?: string;
}) {
  const [open, setOpen] = useState(false);
  const { first, rest } = splitFirstSentence(note);
  if (!first) return null;

  const wrap: CSSProperties = { fontSize, color, marginTop: 3, lineHeight: 1.6 };
  const toggle: CSSProperties = {
    display: "inline-block",
    marginTop: 4,
    color: "var(--nl-accent)",
    fontWeight: 600,
    cursor: "pointer",
  };

  function onToggle(e: React.MouseEvent | React.KeyboardEvent) {
    // 카드 <a> 안에 있으므로 링크 이동을 막는다.
    e.preventDefault();
    e.stopPropagation();
    setOpen((v) => !v);
  }

  return (
    <div style={wrap}>
      {first}
      {rest && (
        <>
          {open && <span style={{ display: "block", marginTop: 4 }}>{rest}</span>}
          <span
            role="button"
            tabIndex={0}
            onClick={onToggle}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") onToggle(e);
            }}
            style={toggle}
          >
            {open ? "사용법 닫기 ▴" : "사용법 ▾"}
          </span>
        </>
      )}
    </div>
  );
}
