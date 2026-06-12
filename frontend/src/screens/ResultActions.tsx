// 결과 화면 공통 하단 네비. 모든 분기(First/LowConf/Hold/Rescan)에서 동일하게 노출.
// [이대로 진행하기]=추천템 모아보기(/picks) · [다시 찍기]=/capture · [홈으로 돌아가기]=/
// scan은 router state로 넘겨 /picks가 추천(피부 5단계+눈썹)을 모아 보여준다(#9: 점수만, 이미지 없음).
import type { CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import type { ScanResponse } from "../api";
import { PrimaryButton, LinkButton } from "../ui";

const ghost: CSSProperties = {
  width: "100%",
  marginTop: 12,
  padding: "13px",
  borderRadius: "var(--nl-card-radius)",
  background: "transparent",
  color: "var(--nl-text-primary)",
  border: "1px solid var(--nl-border-strong)",
  fontSize: 14,
  fontWeight: 600,
  cursor: "pointer",
  fontFamily: "inherit",
};

export default function ResultActions({ scan }: { scan: ScanResponse }) {
  const navigate = useNavigate();
  // 분석한 모든 축(눈썹·피부)의 퀘스트를 완료했으면 추천할 게 없다(완료 축은 picks에서 제품 숨김).
  // 이 경우 '이대로 진행하기'(추천템) 대신 '홈으로 돌아가기'만 띄워 루프를 깔끔히 마무리한다.
  const completed = new Set(scan.completed_axes ?? []);
  const allDone = scan.axes.length > 0 && scan.axes.every((a) => completed.has(a.axis));

  if (allDone) {
    return (
      <div style={{ marginTop: 8 }}>
        <PrimaryButton onClick={() => navigate("/")}>홈으로 돌아가기</PrimaryButton>
      </div>
    );
  }

  return (
    <div style={{ marginTop: 8 }}>
      <PrimaryButton onClick={() => navigate("/picks", { state: { scan } })}>
        이대로 진행하기
      </PrimaryButton>
      <button type="button" style={ghost} onClick={() => navigate("/capture")}>
        다시 찍기
      </button>
      <LinkButton onClick={() => navigate("/")}>홈으로 돌아가기</LinkButton>
    </div>
  );
}
