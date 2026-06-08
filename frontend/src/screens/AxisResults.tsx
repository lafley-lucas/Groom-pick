// 결과 화면 두 축(눈썹·인상 / 피부)을 같은 형태로 렌더 — 모든 결과 분기 공용.
// 눈썹: AxisSection(밴드칩+관찰) + 다음 한 걸음 + '눈썹 추천템' (카드 바로 밑).
// 피부: SkinPlanView(같은 AxisSection 헤더 + 5단계). 피부 플랜이 없으면 눈썹과 동일한 AxisSection으로 폴백.
// 두 축의 헤더/추천 구조가 같아 헷갈리지 않는다. 절대점수 비노출(M5).
import type { CSSProperties } from "react";
import type { ScanResponse } from "../api";
import { copy } from "../copy";
import AxisSection from "./AxisSection";
import ProductPicks from "./ProductPicks";
import SkinPlanView from "./SkinPlanView";

const questLine: CSSProperties = { fontSize: 13, marginTop: 10, color: "var(--nl-text-primary)" };

// 완료(관리)한 축이면 제품 추천 대신 보여줄 안내. 비포/애프터 사진은 재촬영(S-Rescan-Valid)
// 화면에서 따로 노출되므로, 여기선 '이미 관리 중'이라는 짧은 긍정 신호만 둔다(#4).
const managedNote: CSSProperties = {
  fontSize: 13,
  color: "var(--nl-ok)",
  marginTop: 10,
  fontWeight: 600,
};

export default function AxisResults({ scan }: { scan: ScanResponse }) {
  const eyebrow = scan.axes.find((a) => a.axis === "eyebrow");
  const skinAxis = scan.axes.find((a) => a.axis === "skin");
  // 완료한 축은 제품을 숨긴다(관리된 영역엔 화장품 대신 관리상태만). 완료 안 한 축만 제품 노출.
  const completed = new Set(scan.completed_axes ?? []);
  const eyebrowManaged = completed.has("eyebrow");
  const skinManaged = completed.has("skin");

  return (
    <div>
      {eyebrow && (
        <AxisSection
          title={copy.resultCommon.axisName.eyebrow}
          band={copy.bandLabel[eyebrow.band_label_key]}
          observations={eyebrow.observations}
        >
          <p style={questLine}>
            <strong>{copy.resultCommon.questLabel}: </strong>
            {eyebrow.quest}
          </p>
          {eyebrowManaged ? (
            <p style={managedNote}>관리 완료 ✓ — 비포/애프터로 변화를 확인해요.</p>
          ) : (
            /* 눈썹 추천템 — 대표 1개만 보이고 나머지(+대안)는 '다른 추천템 보기'로(선택의 역설 대응). */
            <ProductPicks
              title="눈썹 추천템"
              axis="eyebrow"
              products={[...(scan.eyebrow_products ?? []), ...(scan.eyebrow_alternatives ?? [])]}
              scanId={scan.scan_id}
              collapsible
            />
          )}
        </AxisSection>
      )}

      {scan.skin ? (
        skinManaged ? (
          <AxisSection
            title={copy.resultCommon.axisName.skin}
            band={scan.skin.band}
            observations={scan.skin.observations}
          >
            <p style={managedNote}>관리 완료 ✓ — 비포/애프터로 변화를 확인해요.</p>
          </AxisSection>
        ) : (
          <SkinPlanView plan={scan.skin} />
        )
      ) : (
        skinAxis && (
          <AxisSection
            title={copy.resultCommon.axisName.skin}
            band={copy.bandLabel[skinAxis.band_label_key]}
            observations={skinAxis.observations}
          >
            <p style={questLine}>
              <strong>{copy.resultCommon.questLabel}: </strong>
              {skinAxis.quest}
            </p>
          </AxisSection>
        )
      )}
    </div>
  );
}
