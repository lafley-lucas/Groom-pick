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

export default function AxisResults({ scan }: { scan: ScanResponse }) {
  const eyebrow = scan.axes.find((a) => a.axis === "eyebrow");
  const skinAxis = scan.axes.find((a) => a.axis === "skin");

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
          {/* 눈썹 추천템 — 눈썹 카드 바로 밑(피부 추천이 단계 안에 붙는 것과 같은 위치감). */}
          <ProductPicks
            title="눈썹 추천템"
            axis="eyebrow"
            products={scan.eyebrow_products ?? []}
            scanId={scan.scan_id}
          />
        </AxisSection>
      )}

      {scan.skin ? (
        <SkinPlanView plan={scan.skin} />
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
