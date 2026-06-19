// "한번에 집으로 (최저가 적용)" — PB 번들 수요 신호 CTA(관심 수집형). 실제 결제·장바구니는
// 아직 없음 → 정직하게 '준비 중·사전 신청' 카피로(과장 0, #5/#8 기조). 클릭을 demand 신호로 측정:
// GA 커스텀 이벤트 + 세션 플래그로 재방문 시 '신청됨'. A5: 이미지/PII 0 — 개수·축구성만 보낸다.
import { useState } from "react";
import { trackEvent } from "../ga";
import type { ProductCard } from "../api";

const KEY = "gp_bundle_intent";

function alreadyAsked(): boolean {
  try {
    return sessionStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export default function BundleCta({
  products,
  axisMix,
}: {
  products: ProductCard[];
  axisMix: string; // "skin+eyebrow" | "skin" | "eyebrow" — 어떤 추천 조합인지(불투명 신호)
}) {
  const [requested, setRequested] = useState(alreadyAsked);
  if (!products.length) return null;

  function ask() {
    // demand 신호 — fire-and-forget(no-op 가능). 개수·축구성만(A5: 제품명/이미지 안 보냄).
    trackEvent("bundle_intent", { count: products.length, axis_mix: axisMix });
    try {
      sessionStorage.setItem(KEY, "1");
    } catch {
      /* 저장 실패는 무시 — 이번 화면에서 '신청됨'만 못 그릴 뿐. */
    }
    setRequested(true);
  }

  return (
    <section style={{ marginTop: 20 }}>
      <button
        type="button"
        className="nl-press"
        onClick={ask}
        disabled={requested}
        style={{
          width: "100%",
          padding: "16px",
          borderRadius: "var(--nl-card-radius)",
          border: "none",
          background: requested ? "var(--nl-surface-2)" : "var(--nl-accent)",
          color: requested ? "var(--nl-text-secondary)" : "var(--nl-accent-ink)",
          boxShadow: requested ? undefined : "var(--nl-shadow-cta)",
          fontSize: 16,
          fontWeight: 700,
          cursor: requested ? "default" : "pointer",
          font: "inherit",
        }}
      >
        {requested ? "관심 등록됨 ✓" : `🛒 ${products.length}개 한번에 집으로 · 최저가로 자동 담기`}
      </button>

      {requested ? (
        // 사전신청 확인 — 정직 카피(준비 중). 이메일·결제 없음.
        <p
          style={{
            marginTop: 12,
            padding: "12px 14px",
            borderRadius: 12,
            background: "var(--nl-surface-2)",
            fontSize: 13,
            lineHeight: 1.55,
            color: "var(--nl-text-secondary)",
          }}
        >
          곧 추천템을 <b>한 번에 최저가로</b> 보내드리는 기능을 준비 중이에요. 관심 등록해 뒀어요 — 가장 먼저 알려드릴게요.
        </p>
      ) : (
        <p
          style={{
            marginTop: 8,
            fontSize: 12,
            lineHeight: 1.5,
            color: "var(--nl-text-muted)",
            textAlign: "center",
          }}
        >
          하나하나 장바구니에 담기 번거롭죠? 최저가로 모아서 한 번에 보내드릴게요.
        </p>
      )}
    </section>
  );
}
