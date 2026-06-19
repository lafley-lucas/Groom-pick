// 재방문 픽업 카드 (핸드오프 v2.1 §6.2, CP-9). 홈 상단 1장.
// 푸시 없이 리텐션: 구매링크 클릭 후 다시 들어오면 "주문하셨어요?" → "네" → "배송 도착했나요?" → "네".
// 절대 제약 #4: "아직"을 눌러도 압박·비난 0. "아직"은 서버에 안 쓰고 다음 방문에 재노출.
import { useState, type CSSProperties } from "react";
import {
  postProductAction,
  type PickupCard as PickupCardData,
  type ProductActionResponse,
} from "../api";

const wrap: CSSProperties = {
  marginTop: 12,
  marginBottom: 4,
  padding: "var(--nl-card-pad)",
  borderRadius: "var(--nl-card-radius)",
  // 시안 §10: 픽업 카드는 --surface-2 로 살짝 떠 보이게.
  background: "var(--nl-surface-2)",
  boxShadow: "var(--nl-shadow-card)",
};

const confirmBtn: CSSProperties = {
  flex: 1,
  padding: "11px",
  borderRadius: "var(--nl-radius-sm)",
  border: "none",
  background: "var(--nl-accent)",
  color: "var(--nl-accent-ink)",
  fontSize: 14,
  fontWeight: 700,
  cursor: "pointer",
  fontFamily: "inherit",
};

const laterBtn: CSSProperties = {
  flex: 1,
  padding: "11px",
  borderRadius: "var(--nl-radius-sm)",
  background: "transparent",
  color: "var(--nl-text-secondary)",
  border: "1px solid var(--nl-border-strong)", // 라이트 위 고스트 버튼 윤곽 확보
  fontSize: 14,
  fontWeight: 600,
  cursor: "pointer",
  fontFamily: "inherit",
};

export default function PickupCard({
  card,
  onResolved,
}: {
  card: PickupCardData;
  // 확인 결과(XP 포함)를 부모(Home)에 넘겨 재조회 + XP 토스트를 띄우게 한다.
  onResolved: (res: ProductActionResponse) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  if (dismissed) return null;

  const isPurchase = card.stage === "purchase";
  const title = isPurchase
    ? `${card.product_name} 보러 가셨네요. 주문하셨어요?`
    : "제품 도착했나요? 같이 정리해 봐요";
  const sub = isPurchase
    ? "천천히 고르셔도 돼요. 주문하셨으면 알려주세요."
    : "받으셨으면 바로 오늘 할 관리로 이어갈게요.";
  const confirmLabel = isPurchase ? "네, 주문했어요" : "네, 받았어요";

  async function confirm() {
    setBusy(true);
    try {
      const res = await postProductAction({
        productId: card.product_id,
        action: card.confirm_action,
        axis: card.axis,
      });
      onResolved(res); // 부모가 픽업 재조회 + XP 토스트(신규 확인이면 xp_awarded>0)
    } catch {
      setBusy(false); // 비차단: 실패해도 카드 유지(다음에 다시 시도)
    }
  }

  return (
    <section style={wrap} aria-label="pickup-card">
      <div style={{ fontSize: 11, fontWeight: 600, color: "var(--nl-accent)" }}>이어서 할 것</div>
      <div style={{ fontSize: 15, fontWeight: 700, marginTop: 6, color: "var(--nl-text-primary)" }}>
        {title}
      </div>
      <div style={{ fontSize: 12, color: "var(--nl-text-muted)", marginTop: 4 }}>{sub}</div>
      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        <button type="button" style={confirmBtn} onClick={confirm} disabled={busy}>
          {confirmLabel}
        </button>
        {/* "아직"도 중립 톤(#4) — 서버에 아무것도 안 쓰고 이번 화면에서만 숨김. */}
        <button type="button" style={laterBtn} onClick={() => setDismissed(true)} disabled={busy}>
          아직
        </button>
      </div>
    </section>
  );
}
