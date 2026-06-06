// 추천템 모아보기 (/picks). 결과 → "이대로 진행하기"로 진입.
// 피부 5단계 추천 픽 + 눈썹 추천을 한 화면에 모아 각각 "구매하러 가기"(link_clicked 적재, CP-9).
// 눈썹 '따라하기 가이드'로 가는 링크 + [홈으로 돌아가기]. 절대점수 비노출(M5).
import { Navigate, useLocation, useNavigate, type Location } from "react-router-dom";
import { Screen, Head, Body, Notice, PrimaryButton, LinkButton } from "../ui";
import type { ProductCard, ScanResponse } from "../api";
import ProductPicks from "./ProductPicks";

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

export default function RecommendSummary() {
  const nav = useNavigate();
  const loc = useLocation() as Location;
  const scan = (loc.state as { scan?: ScanResponse } | null)?.scan;
  // 직접 진입/새로고침으로 scan state가 없으면 홈으로(결과 흐름에서만 의미 있는 화면).
  if (!scan) return <Navigate to="/" replace />;

  const skin = skinPicks(scan);
  const eyebrow = scan.eyebrow_products ?? [];
  const hasAny = skin.length > 0 || eyebrow.length > 0;

  return (
    <Screen>
      <Head>오늘의 추천템</Head>
      <Body>위에서 본 추천을 한 번에 모았어. 필요한 것만 골라 담아도 돼.</Body>

      {skin.length > 0 && (
        <ProductPicks title="피부 루틴 추천" axis="skin" products={skin} scanId={scan.scan_id} />
      )}
      {eyebrow.length > 0 && (
        <ProductPicks title="눈썹 추천템" axis="eyebrow" products={eyebrow} scanId={scan.scan_id} />
      )}

      {!hasAny && <Notice>아직 모인 추천이 없어. 결과 화면에서 단계를 펼쳐보면 제품이 나와.</Notice>}

      {/* 눈썹 '따라하기' 가이드/퀘스트로 — scan 전달(#9: 점수만, 이미지 없음). */}
      <LinkButton onClick={() => nav("/quest", { state: { scan } })}>눈썹 따라하기 가이드 보기</LinkButton>

      <PrimaryButton onClick={() => nav("/")}>홈으로 돌아가기</PrimaryButton>

      {/* #5: 광고/유료노출 아님 — 검증된 템만. #7: 외부 링크아웃(임베드 없음). */}
      <Notice>광고가 아니야. 검증된 템만 모아 보여주는 거야.</Notice>
    </Screen>
  );
}
