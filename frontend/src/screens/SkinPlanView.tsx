// 피부 B-full 결과 (핸드오프 §5.3 / 시안 ④). 5단계 세로 아코디언 + 루틴 머지 토글.
// 절대점수 비노출(M5) — band 라벨만. state별: recommend=제품 / owned="보유중 ✓" / medical=피부과 카드.
import { useEffect, useState, type CSSProperties } from "react";
import type { ProductCard, SkinPlan, SkinStep } from "../api";
import { getSkinRoutine, postSkinRoutine, postProductAction } from "../api";
import AxisSection from "./AxisSection";
import EduNote from "./EduNote";
import ProductThumb from "./ProductThumb";
import { LinkButton } from "../ui";

const STEP_META: Record<string, { name: string; sub: string }> = {
  cleansing: { name: "클렌징", sub: "약산성 세안으로 시작" },
  toner: { name: "토너", sub: "수분결 정돈" },
  moisture: { name: "보습", sub: "올인원 한 개로 끝" },
  suncream: { name: "선크림", sub: "아침 마지막 단계" },
  spot_bha: { name: "스팟 케어", sub: "트러블 정도 확인" },
};
const ORDERED_CATS = ["cleansing", "toner", "moisture", "suncream", "spot_bha"];

// 시간대 칩 라벨.
const TIME_LABEL: Record<string, string> = { both: "아침·저녁", am: "아침", pm: "저녁" };

const card: CSSProperties = {
  background: "var(--nl-surface)",
  borderRadius: "var(--nl-radius-sm)",
  boxShadow: "var(--nl-shadow-card)",
  marginTop: 10,
  overflow: "hidden",
};

function ProductMini({ p }: { p: ProductCard }) {
  // 구매 루프(§6.1): '구매하러 가기' 클릭 시 link_clicked 적재(fire-and-forget). 새 탭이 떠도
  // 현재 페이지는 남아 POST가 완료된다. 실패해도 무시(A5: 본문 로깅 0).
  function onLinkOut() {
    postProductAction({ productId: p.id, action: "link_clicked", axis: "skin" }).catch(() => {});
  }
  return (
    <a
      href={p.source_url ?? "#"}
      target="_blank"
      rel="noopener noreferrer"
      onClick={onLinkOut}
      style={{
        display: "flex",
        gap: 12,
        textDecoration: "none",
        color: "inherit",
        padding: "10px 0",
        borderTop: "1px solid var(--nl-border)",
      }}
    >
      {/* 썸네일(있을 때만) — 없으면 null 이라 기존 텍스트 레이아웃 그대로. */}
      <ProductThumb src={p.image_url} size={48} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 600 }}>{p.name}</span>
          {p.price_band && (
            <span style={{ fontSize: 13, fontWeight: 700, color: "var(--nl-accent)", whiteSpace: "nowrap" }}>
              {p.price_band}
            </span>
          )}
        </div>
        {p.vendor && (
          <div style={{ fontSize: 11, color: "var(--nl-text-muted)", marginTop: 2 }}>{p.vendor}</div>
        )}
        <EduNote note={p.edu_note} />
        <div style={{ fontSize: 11, color: "var(--nl-accent)", marginTop: 3 }}>구매하러 가기 ↗</div>
      </div>
    </a>
  );
}

function StepBody({ step, owned }: { step: SkinStep; owned: boolean }) {
  const [showMore, setShowMore] = useState(false);
  const state = owned ? "owned" : step.state;
  if (state === "owned") {
    return (
      <div style={{ padding: "0 14px 14px", fontSize: 13, color: "var(--nl-ok)" }}>
        이미 쓰고 계신 단계예요 ✓
      </div>
    );
  }
  if (state === "medical") {
    return (
      <div style={{ padding: "0 14px 14px" }}>
        <div
          style={{
            background: "color-mix(in srgb, var(--nl-ok) 8%, transparent)",
            border: "1px solid var(--nl-ok)",
            borderRadius: "var(--nl-radius-sm)",
            padding: 14,
          }}
        >
          <div style={{ fontSize: 13, fontWeight: 600, color: "var(--nl-ok)", marginBottom: 5 }}>
            가까운 피부과 상담을 권해요
          </div>
          <div style={{ fontSize: 12, color: "var(--nl-text-secondary)", lineHeight: 1.6 }}>
            트러블이 좀 올라온 정도로 보여요. 직접 제품을 권하기보다, 한 번 전문가에게 보이는 게 더 빠른 길이에요.
            (진단은 아니에요)
          </div>
        </div>
      </div>
    );
  }
  // recommend — 대표 1개만 보이고 나머지는 '다른 추천템 보기'로(결과화면 선택의 역설 대응).
  const products = [step.product_primary, step.product_alt, ...step.rest].filter(
    (p): p is ProductCard => p != null,
  );
  const visible = products.slice(0, 1);
  const hidden = products.slice(1);
  return (
    <div style={{ padding: "0 14px 14px" }}>
      {products.length > 0 ? (
        <>
          {visible.map((p) => (
            <ProductMini key={p.id} p={p} />
          ))}
          {showMore && hidden.map((p) => <ProductMini key={p.id} p={p} />)}
          {hidden.length > 0 && (
            <LinkButton onClick={() => setShowMore((v) => !v)}>
              {showMore ? "다른 추천템 닫기" : `다른 추천템 보기 (${hidden.length})`}
            </LinkButton>
          )}
        </>
      ) : (
        <div style={{ fontSize: 13, color: "var(--nl-text-muted)", paddingTop: 8 }}>
          맞는 제품을 곧 추천해드릴게요. (준비중)
        </div>
      )}
    </div>
  );
}

export default function SkinPlanView({ plan }: { plan: SkinPlan }) {
  const [open, setOpen] = useState<string | null>(plan.steps[0]?.category ?? null);
  const [ownedSet, setOwnedSet] = useState<Set<string>>(new Set());
  const [routineOpen, setRoutineOpen] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    getSkinRoutine()
      .then((r) => setOwnedSet(new Set(r.owned)))
      .catch(() => {});
  }, []);

  function toggleCat(cat: string) {
    setOwnedSet((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
    setSaved(false);
  }

  async function save() {
    try {
      const r = await postSkinRoutine([...ownedSet]);
      setOwnedSet(new Set(r.owned));
      setSaved(true);
    } catch {
      /* non-blocking; toggle stays editable */
    }
  }

  return (
    <AxisSection title="피부" band={plan.band} observations={plan.observations}>
      {/* 글자 다이어트: '위에서부터 하나씩. 다 안 해도 돼, 1번부터 천천히.' 안내 제거. */}

      {/* 루틴 머지 토글 (§5.4) — 접힘 기본, skip 가능 */}
      <div style={{ ...card, marginTop: 0, padding: 14 }}>
        <button
          type="button"
          onClick={() => setRoutineOpen((v) => !v)}
          style={{
            width: "100%",
            background: "transparent",
            border: "none",
            color: "var(--nl-text-primary)",
            fontSize: 13,
            fontWeight: 600,
            textAlign: "left",
            cursor: "pointer",
            fontFamily: "inherit",
          }}
        >
          이미 쓰는 게 있어요 {routineOpen ? "▴" : "▾"}
        </button>
        {routineOpen && (
          <div style={{ marginTop: 10 }}>
            {ORDERED_CATS.map((cat) => (
              <label
                key={cat}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "6px 0",
                  fontSize: 13,
                  color: "var(--nl-text-secondary)",
                  cursor: "pointer",
                }}
              >
                <input type="checkbox" checked={ownedSet.has(cat)} onChange={() => toggleCat(cat)} />
                {STEP_META[cat]?.name ?? cat}
              </label>
            ))}
            <button
              type="button"
              onClick={save}
              style={{
                marginTop: 8,
                padding: "9px 14px",
                borderRadius: "var(--nl-radius-sm)",
                border: "none",
                background: "var(--nl-accent)",
                color: "var(--nl-accent-ink)",
                fontSize: 13,
                fontWeight: 700,
                cursor: "pointer",
                fontFamily: "inherit",
              }}
            >
              저장
            </button>
            {saved && (
              <span style={{ marginLeft: 10, fontSize: 12, color: "var(--nl-ok)" }}>저장됐어요 ✓</span>
            )}
          </div>
        )}
      </div>

      {/* 5단계 아코디언 */}
      {plan.steps.map((step) => {
        const meta = STEP_META[step.category] ?? { name: step.category, sub: "" };
        const isOpen = open === step.category;
        // 백엔드가 'owned'로 준 단계 + 유저가 방금 체크한 단계 둘 다 '보유중'으로 표시.
        const owned = ownedSet.has(step.category) || step.state === "owned";
        return (
          <div key={step.category} style={card}>
            <button
              type="button"
              onClick={() => setOpen(isOpen ? null : step.category)}
              aria-expanded={isOpen}
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: 14,
                background: "transparent",
                border: "none",
                cursor: "pointer",
                fontFamily: "inherit",
                textAlign: "left",
              }}
            >
              <span
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 99,
                  background: "var(--nl-accent-soft)",
                  color: "var(--nl-accent)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 12,
                  fontWeight: 700,
                  flexShrink: 0,
                }}
              >
                {step.order}
              </span>
              <span style={{ flex: 1 }}>
                <span style={{ fontSize: 14, fontWeight: 600, color: "var(--nl-text-primary)" }}>
                  {meta.name}
                </span>
                <span style={{ display: "block", fontSize: 11, color: "var(--nl-text-muted)", marginTop: 2 }}>
                  {owned ? "보유중 ✓" : meta.sub}
                </span>
              </span>
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  color: "var(--nl-accent)",
                  background: "var(--nl-accent-soft)",
                  borderRadius: 99,
                  padding: "2px 8px",
                  marginRight: 8,
                  whiteSpace: "nowrap",
                }}
              >
                {TIME_LABEL[step.time_of_day] ?? "아침·저녁"}
              </span>
              <span style={{ color: "var(--nl-text-muted)", fontSize: 12 }}>{isOpen ? "▴" : "▾"}</span>
            </button>
            {isOpen && <StepBody step={step} owned={owned} />}
          </div>
        );
      })}
    </AxisSection>
  );
}
