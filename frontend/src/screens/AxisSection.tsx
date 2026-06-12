// 결과 화면의 축(눈썹/피부) 공통 레이아웃. 두 축이 같은 형태로 보이게 통일(헷갈림 방지).
// 헤더: [축 이름] + [밴드칩(관리 필요/관리 됨)] · 그 아래 관찰 문장 · 그 아래 추천(children).
// 절대점수 비노출(M5) — 밴드 라벨만. 빨강/비난 금지(#4): "관리 필요"는 경고가 아니라 다음 단계 안내.
import type { ReactNode } from "react";
import { splitFirstSentence } from "../text";

export function BandChip({ band }: { band: string }) {
  const isOk = band === "관리 됨";
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        fontSize: 12,
        fontWeight: 600,
        padding: "5px 12px",
        borderRadius: 99,
        background: "var(--nl-accent-soft)",
        color: isOk ? "var(--nl-ok)" : "var(--nl-accent)",
        whiteSpace: "nowrap",
      }}
    >
      <span style={{ width: 6, height: 6, borderRadius: 99, background: "currentColor" }} aria-hidden />
      {band}
    </span>
  );
}

export default function AxisSection({
  title,
  band,
  observations,
  children,
}: {
  title: string;
  band: string;
  observations?: string;
  children?: ReactNode;
}) {
  // A2/CP-COPY-3: 엔진 관찰문이 장문·합니다체로 튀어 화면을 채운다 → 화면엔 첫 문장만(말투 통일은 엔진
  // 프롬프트에서, 길이는 여기서). 종결부호가 없으면 원문 그대로(splitFirstSentence가 graceful 처리).
  const obs = splitFirstSentence(observations).first;
  return (
    <section style={{ marginTop: 22 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0, color: "var(--nl-text-primary)" }}>{title}</h2>
        <BandChip band={band} />
      </div>
      {obs && (
        <p style={{ fontSize: 13, lineHeight: 1.6, color: "var(--nl-text-secondary)", margin: "8px 0 0" }}>
          {obs}
        </p>
      )}
      {children}
    </section>
  );
}
