// 추천템 모아보기 (/picks). 결과 → "이대로 진행하기"로 진입.
// 피부 5단계 추천 픽 + 눈썹 추천을 한 화면에 모아 각각 "구매하러 가기"(link_clicked 적재, CP-9).
// 눈썹 '따라하기 가이드'로 가는 링크 + [홈으로 돌아가기] + [다른 추천템 보기](후보군 더보기).
// 절대점수 비노출(M5).
import { useState } from "react";
import { Navigate, useLocation, useNavigate, type Location } from "react-router-dom";
import { Screen, Head, Notice, PrimaryButton, LinkButton } from "../ui";
import type { ProductCard, ScanResponse } from "../api";
import ProductPicks from "./ProductPicks";
import BundleCta from "./BundleCta";

// 카테고리 코드 → 표시 이름(후보군 섹션 제목용).
const CATEGORY_NAME: Record<string, string> = {
  cleansing: "클렌징",
  soothing: "진정",
  spot_bha: "스팟 케어",
  moisture: "보습",
  suncream: "선크림",
  trimmer: "눈썹",
};

// 피부 플랜의 'recommend' 단계에서 대표 제품(primary, 없으면 alt)을 모은다. owned/medical은 제외.
function skinPicks(scan: ScanResponse): ProductCard[] {
  const out: ProductCard[] = [];
  for (const step of scan.skin?.steps ?? []) {
    if (step.state !== "recommend") continue;
    const pick = step.product_primary ?? step.product_alt;
    if (pick) out.push(pick);
  }
  return out;
}

// 후보군: 위에서 '대표'로 보여준 제품을 뺀 나머지를 카테고리별 최대 2개씩 모은다(alt + rest).
// 카탈로그가 작으면(카테고리당 1개) 비어 있을 수 있다 — 제품이 늘면 자동으로 채워진다.
function skinCandidates(scan: ScanResponse): { category: string; products: ProductCard[] }[] {
  const out: { category: string; products: ProductCard[] }[] = [];
  for (const step of scan.skin?.steps ?? []) {
    if (step.state !== "recommend") continue;
    const primaryId = (step.product_primary ?? step.product_alt)?.id;
    const extras = [step.product_alt, ...step.rest]
      .filter((p): p is ProductCard => !!p && p.id !== primaryId)
      .slice(0, 2);
    if (extras.length) out.push({ category: step.category, products: extras });
  }
  return out;
}

export default function RecommendSummary() {
  const nav = useNavigate();
  const loc = useLocation() as Location;
  const scan = (loc.state as { scan?: ScanResponse } | null)?.scan;
  const [showMore, setShowMore] = useState(false);
  // 직접 진입/새로고침으로 scan state가 없으면 홈으로(결과 흐름에서만 의미 있는 화면).
  if (!scan) return <Navigate to="/" replace />;

  // 퀘스트를 완료한 축은 '관리된 영역' — 결과화면처럼 picks(이대로 진행하기)에서도 제품을 숨긴다.
  const completed = new Set(scan.completed_axes ?? []);
  const skin = completed.has("skin") ? [] : skinPicks(scan);
  const eyebrow = completed.has("eyebrow") ? [] : scan.eyebrow_products ?? [];
  const hasAny = skin.length > 0 || eyebrow.length > 0;
  const candidates = completed.has("skin") ? [] : skinCandidates(scan);
  const eyebrowExtras = completed.has("eyebrow")
    ? []
    : (scan.eyebrow_alternatives ?? []).slice(0, 2);
  const allCandidates = eyebrowExtras.length
    ? [...candidates, { category: "trimmer", products: eyebrowExtras }]
    : candidates;

  return (
    <Screen>
      <Head>오늘의 추천템</Head>
      {/* 글자 다이어트: 헤드 밑 안내('위에서 본 추천을 한 번에 모았어…') 제거. */}

      {/* #5: 신뢰 신호를 첫 화면 상단으로(A5.4) — 광고 반감 페인을 리스트 보기 전에 먼저 때린다. */}
      <Notice>광고가 아니에요. 검증된 템만 모아 보여드려요.</Notice>

      {/* CP-COPY-5: 장바구니 뷰 — 제품명+가격+판매처+구매링크만(사용법은 결과화면 카드/가이드에서). */}
      {skin.length > 0 && (
        <ProductPicks title="피부 루틴 추천" axis="skin" products={skin} scanId={scan.scan_id} compact />
      )}
      {eyebrow.length > 0 && (
        <ProductPicks title="눈썹 추천템" axis="eyebrow" products={eyebrow} scanId={scan.scan_id} compact />
      )}

      {!hasAny && <Notice>아직 모인 추천이 없어요. 결과 화면에서 단계를 펼치면 제품이 나와요.</Notice>}

      {/* PB '한번에 집으로(최저가)' — 추천을 한 번에 담는 수요 신호 CTA(관심 수집형). 추천이
          하나라도 있을 때만(없으면 컴포넌트가 null). 피부+눈썹 대표 픽을 합쳐 개수/축구성만 전달. */}
      <BundleCta
        products={[...skin, ...eyebrow]}
        axisMix={[skin.length ? "skin" : "", eyebrow.length ? "eyebrow" : ""].filter(Boolean).join("+")}
      />

      {/* #3 FIX: 눈썹 '따라하기' 가이드 — 축을 못 박아 /guide/eyebrow 로 간다. 이전엔 /quest 로 가서
          '현재 열린 퀘스트'(피부일 수 있음)를 보여줘 '피부 관리 순서'가 뜨던 버그가 있었다. */}
      <LinkButton onClick={() => nav("/guide/eyebrow")}>눈썹 따라하기 가이드 보기</LinkButton>

      <PrimaryButton onClick={() => nav("/")}>홈으로 돌아가기</PrimaryButton>

      {/* 후보군 더보기 — '홈으로 돌아가기' 밑. 우리 대표 추천 외의 다른 검증템을 카테고리별로 본다. */}
      {allCandidates.length > 0 && (
        <>
          <LinkButton onClick={() => setShowMore((v) => !v)}>
            {showMore ? "다른 추천템 닫기" : "다른 추천템 보기"}
          </LinkButton>
          {showMore && (
            <div style={{ marginTop: 4 }}>
              {allCandidates.map((c) => (
                <ProductPicks
                  key={c.category}
                  title={`${CATEGORY_NAME[c.category] ?? c.category} · 다른 후보`}
                  axis={c.category === "trimmer" ? "eyebrow" : "skin"}
                  products={c.products}
                  scanId={scan.scan_id}
                />
              ))}
            </div>
          )}
        </>
      )}
    </Screen>
  );
}
