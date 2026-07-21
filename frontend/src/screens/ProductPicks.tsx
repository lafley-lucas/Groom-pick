// 추천 제품 리스트 (재사용). 결과화면 인라인 + 추천템 모아보기(/picks) 공용.
// "구매하러 가기" 클릭 시 link_clicked 적재(§6.1, fire-and-forget) → 재방문 픽업 루프(CP-9)에 합류.
// 가격/판매처 표시(§2.1), 광고·유료노출 0(#5). 외부 링크아웃만(#7), 임베드 없음.
import { useState, type CSSProperties } from "react";
import { postProductAction, type ProductCard } from "../api";
import { LinkButton } from "../ui";
import EduNote from "./EduNote";
import ProductThumb from "./ProductThumb";

const card: CSSProperties = {
  display: "block",
  textDecoration: "none",
  color: "inherit",
  padding: "12px 14px",
  marginTop: 10,
  borderRadius: "var(--nl-radius-sm)",
  boxShadow: "var(--nl-shadow-card)",
  background: "var(--nl-surface)",
};

// compact: /picks 장바구니 뷰(CP-COPY-5) — 제품명+가격+판매처+구매링크만, 사용법(edu_note)은 숨긴다.
//          결과화면 인라인에선 compact=false → edu_note 첫 문장 + '사용법 ▾' 토글(CP-COPY-1).
function PickRow({ p, axis, scanId, instrumentId, compact }: { p: ProductCard; axis: string; scanId?: string; instrumentId?: string; compact?: boolean }) {
  function onLinkOut() {
    // 새 탭으로 열려도 현재 페이지는 남아 POST가 완료된다. 실패 무시(A5: 본문 로깅 0).
    postProductAction({ productId: p.id, action: "link_clicked", axis, scanId, instrumentId }).catch(() => {});
  }
  return (
    <a href={p.source_url ?? "#"} target="_blank" rel="noopener noreferrer" onClick={onLinkOut} style={card}>
      {/* 썸네일(있을 때만) + 텍스트 컬럼. 이미지 없으면 ProductThumb=null → 기존 레이아웃 유지. */}
      <div style={{ display: "flex", gap: 12 }}>
        <ProductThumb src={p.image_url} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
            <span style={{ fontSize: 14, fontWeight: 600 }}>{p.name}</span>
            {p.price_band && (
              <span style={{ fontSize: 13, fontWeight: 700, color: "var(--nl-accent)", whiteSpace: "nowrap" }}>
                {p.price_band}
              </span>
            )}
          </div>
          {p.brand && <div style={{ fontSize: 12, color: "var(--nl-text-secondary)", marginTop: 2 }}>{p.brand}</div>}
          {p.vendor && <div style={{ fontSize: 11, color: "var(--nl-text-muted)", marginTop: 2 }}>{p.vendor}</div>}
          {!compact && p.ingredients && (
            <div style={{ fontSize: 11, color: "var(--nl-text-muted)", marginTop: 4 }}>
              핵심성분 · {p.ingredients}
            </div>
          )}
          {!compact && <EduNote note={p.edu_note} />}
          <div style={{ fontSize: 11, color: "var(--nl-accent)", marginTop: 4 }}>구매하러 가기 ↗</div>
        </div>
      </div>
    </a>
  );
}

// 피부 단계 아코디언(SkinPlanView)과 같은 카드 헤더 — 눌러서 펼침.
const headerCard: CSSProperties = {
  background: "var(--nl-surface)",
  borderRadius: "var(--nl-radius-sm)",
  boxShadow: "var(--nl-shadow-card)",
  marginTop: 16,
  overflow: "hidden",
};

export default function ProductPicks({
  title,
  axis,
  products,
  scanId,
  instrumentId,
  collapsible = false,
  compact = false,
  startCollapsed = false,
}: {
  title?: string;
  axis: string;
  products: ProductCard[];
  scanId?: string;
  // 설문 결과 화면발 클릭 귀속(CP-8) — 12 vs 64 전환 분리 측정.
  instrumentId?: string;
  // true면 대표 1개만 보이고 나머지는 '다른 추천템 보기' 토글 안으로(결과화면 선택의 역설 대응).
  collapsible?: boolean;
  // true면 장바구니 뷰(사용법 숨김) — /picks 전용(CP-COPY-5).
  compact?: boolean;
  // true면 피부 단계처럼 제목 카드 헤더를 눌러야 제품이 펼쳐진다(결과화면 깔끔하게 — 눈썹 추천템).
  startCollapsed?: boolean;
}) {
  const [open, setOpen] = useState(false); // '다른 추천템' 토글
  const [revealed, setRevealed] = useState(!startCollapsed); // 헤더 펼침 여부
  if (!products.length) return null;
  const visible = collapsible ? products.slice(0, 1) : products;
  const hidden = collapsible ? products.slice(1) : [];

  // 대표 + (펼치면) 나머지 + '다른 추천템 보기' 토글 — 두 모드 공용 본문.
  const body = (
    <>
      {visible.map((p) => (
        <PickRow key={p.id} p={p} axis={axis} scanId={scanId} instrumentId={instrumentId} compact={compact} />
      ))}
      {open && hidden.map((p) => <PickRow key={p.id} p={p} axis={axis} scanId={scanId} instrumentId={instrumentId} compact={compact} />)}
      {hidden.length > 0 && (
        <LinkButton onClick={() => setOpen((v) => !v)}>
          {open ? "다른 추천템 닫기" : `다른 추천템 보기 (${hidden.length})`}
        </LinkButton>
      )}
    </>
  );

  // 피부 단계 아코디언과 동일한 '눌러서 펼침' 카드 헤더.
  if (startCollapsed) {
    return (
      <section style={headerCard}>
        <button
          type="button"
          onClick={() => setRevealed((v) => !v)}
          aria-expanded={revealed}
          style={{
            width: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            padding: 14,
            background: "transparent",
            border: "none",
            cursor: "pointer",
            fontFamily: "inherit",
            textAlign: "left",
          }}
        >
          <span style={{ fontSize: 14, fontWeight: 600, color: "var(--nl-text-primary)" }}>{title}</span>
          <span style={{ color: "var(--nl-text-muted)", fontSize: 12 }}>{revealed ? "▴" : "▾"}</span>
        </button>
        {revealed && <div style={{ padding: "0 14px 14px" }}>{body}</div>}
      </section>
    );
  }

  return (
    <section style={{ marginTop: 16 }}>
      {title && <div style={{ fontSize: 13, fontWeight: 700, color: "var(--nl-text-primary)" }}>{title}</div>}
      {body}
    </section>
  );
}
