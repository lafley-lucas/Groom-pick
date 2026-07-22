// 타입 맞춤 추천 전용 페이지(/test/picks) — 리포트에서 분리된 쇼핑 뷰(2026-07-23 설계).
// 초간단 카드(compact: 이름+브랜드+가격+구매)만, 단계별 대표 1 + 접힘 대안 2. 잉여 카피 0.
// 데이터는 라우터 state 우선, 스태시 폴백 — 서버 재호출 없음(원답 미영속 구조 그대로).
import { useEffect } from "react";
import { Navigate, useLocation, useNavigate, type Location } from "react-router-dom";
import { usePageMeta } from "../seo";
import type { ProductCard, SkinReportFull } from "../api";
import { trackEvent } from "../ga";
import { readStashedTypeReport } from "../survey/typeReportStash";
import { Screen, Kicker, Head, Notice, LinkButton } from "../ui";
import ProductPicks from "./ProductPicks";
import BundleCta from "./BundleCta";

// category = v3 slot_id("CL-O"/"TO-S"/…) — 접두사로 단계 이름을 만든다(백엔드 slot_label과 동일 어휘).
const PREFIX_NAME: Record<string, string> = { CL: "클렌징", TO: "토너", MO: "보습", SU: "선크림" };
const LEGACY_NAME: Record<string, string> = {
  cleansing: "클렌징", toner: "토너", moisture: "보습", moisturizer: "보습",
  suncream: "선크림", soothing: "진정", spot_bha: "스팟 케어",
};

export function stepName(category: string): string {
  if (category === "SE-H") return "수분세럼";
  return PREFIX_NAME[category.split("-")[0]] ?? LEGACY_NAME[category] ?? category;
}

// 도착 순서(루틴 순서) 보존 그룹핑 — 같은 category 연속 묶음.
export function groupByCategory(products: ProductCard[]): { category: string; products: ProductCard[] }[] {
  const out: { category: string; products: ProductCard[] }[] = [];
  for (const p of products) {
    const last = out[out.length - 1];
    if (last && last.category === p.category) last.products.push(p);
    else out.push({ category: p.category, products: [p] });
  }
  return out;
}

export default function TypePicks() {
  usePageMeta(
    "내 타입 화장품 추천 | 그룸픽",
    "피부 타입 기반 맞춤 화장품 — 루틴 단계별로 딱 필요한 것만.",
  );
  const nav = useNavigate();
  const loc = useLocation() as Location;
  const report =
    (loc.state as { report?: SkinReportFull } | null)?.report ?? readStashedTypeReport();

  useEffect(() => {
    if (report) trackEvent("picks_view_v2", { instrument_id: report.instrument_id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 리포트 없이 직접 진입(딥링크/스태시 유실) → 테스트부터.
  if (!report) return <Navigate to="/test" replace />;

  // severe 게이트(F-7) 딥링크 방어 — 정상 흐름에선 버튼 자체가 안 보인다.
  if (report.safety_gate === "severe") {
    return (
      <Screen>
        <Kicker>맞춤 추천</Kicker>
        <Notice tone="warn">
          지금은 트러블이 심한 상태라 제품 추천을 잠시 쉬어갈게요. 증상이 이어지면 피부과 상담을
          먼저 받아보는 게 좋아요.
        </Notice>
        <LinkButton onClick={() => nav("/")}>홈으로</LinkButton>
      </Screen>
    );
  }

  const groups = groupByCategory(report.products);

  return (
    <Screen>
      <Kicker>맞춤 추천</Kicker>
      <Head>{report.type_code} 타입 추천템</Head>
      <Notice>광고가 아니에요. 검증된 템만 모아 보여드려요.</Notice>

      {groups.map((g, i) => (
        <ProductPicks
          key={g.category}
          title={`${i + 1} · ${stepName(g.category)}`}
          axis="skin"
          products={g.products}
          instrumentId={report.instrument_id}
          compact
          collapsible
        />
      ))}
      {groups.length === 0 && <Notice>지금 보여드릴 제품이 없어요. 잠시 후 다시 확인해 주세요.</Notice>}

      {/* PB 번들 수요 신호 — 대표 픽만 집계(관심 수집형, 결제 아님). */}
      <BundleCta products={groups.map((g) => g.products[0])} axisMix="skin" />

      <div style={{ display: "flex", justifyContent: "center", gap: 14, marginTop: 12 }}>
        <LinkButton onClick={() => nav(-1)}>리포트로 돌아가기</LinkButton>
        <LinkButton onClick={() => nav("/")}>홈으로</LinkButton>
      </div>
    </Screen>
  );
}
