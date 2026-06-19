// 인테이크 2단계 — 입구 선택 (핸드오프 §3.2). 방법 / 제품 / 셀피, 셋 다 끝에 셀피 CTA(funnel 불변식).
// 선택 시 intake_session 생성(entry_choice 기록), 셀피로 넘어갈 때 convert로 전환 마킹(gate②).
import { useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { postConvert, postIntakeAxis, type Axis, type EntryChoice } from "../api";
import { preloadFaceLandmarker } from "../camera/useFaceLandmarker";
import { Screen, Head, Body, ChoiceCard, PrimaryButton, LinkButton, Notice } from "../ui";

const AXIS_LABEL: Record<Axis, string> = { eyebrow: "눈썹", skin: "피부" };
const METHOD_COPY: Record<Axis, string> = {
  eyebrow: "눈썹은 결 방향으로 살살. 한 번에 많이 밀지 말고 잔털 위주로 다듬으면 인상이 한결 깔끔해져요.",
  skin: "순서가 8할이에요. 클렌징 → 보습 → (아침엔) 선크림. 이 3개만 지켜도 절반은 성공이에요.",
};

export default function IntakeChoice() {
  const nav = useNavigate();
  const { axis } = useParams<{ axis: string }>();
  const [panel, setPanel] = useState<"method" | "products" | null>(null);
  const [intakeId, setIntakeId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (axis !== "eyebrow" && axis !== "skin") return <Navigate to="/start" replace />;
  const a: Axis = axis;

  // 셀피로 진입(#1 렉 제거: 낙관적 전환). 인테이크 생성/전환 마킹은 백그라운드로 돌리고 화면은
  // 즉시 넘긴다 — 스캔은 intake_id가 없으면 '이 기기의 최근 인테이크'로 자동 라우팅하므로 안전하고,
  // 인테이크 생성이 실패해도 막다른 길이 아니다(스캔이 유저/기본 라우팅을 만든다, §9-A). face 모델은
  // 미리 로드해 카메라 화면이 '시작 중'에 머무는 시간을 줄인다.
  function goSelfie(intakePromise: Promise<{ id: string }> | null, knownId: string | null) {
    preloadFaceLandmarker();
    if (intakePromise) {
      void intakePromise.then((res) => postConvert(res.id)).catch(() => {});
    } else if (knownId) {
      void postConvert(knownId).catch(() => {});
    }
    // 피부 축은 셀카 직전에 트러블 자가보고(§5.5, CP-6a)를 거친다. 눈썹은 바로 셀카.
    // 이미 만든 인테이크 id가 있으면(패널 경로) router state로 넘겨 라우팅을 명시한다.
    const opts = knownId ? { state: { intakeId: knownId } } : undefined;
    nav(a === "skin" ? "/trouble" : "/capture", opts);
  }

  async function pick(choice: EntryChoice) {
    setErr(null);
    if (choice === "selfie") {
      // 낙관적 전환: 백엔드 왕복을 기다리지 않고 바로 넘긴다.
      goSelfie(postIntakeAxis(a, "selfie"), null);
      return;
    }
    // 방법/제품 패널은 인테이크 응답이 있어야 보여줄 수 있어 await 유지(여기서 에러 회복도 한다).
    setBusy(true);
    try {
      const res = await postIntakeAxis(a, choice);
      setIntakeId(res.id);
      setPanel(choice);
    } catch {
      // §9-A: 막다른 길 없이 회복 — 조용히 삼키지 않는다.
      setErr("연결이 잠깐 끊겼어요. 한 번만 다시 눌러주세요.");
    } finally {
      setBusy(false);
    }
  }

  if (panel) {
    return (
      <Screen>
        <Head>
          {panel === "method" ? `${AXIS_LABEL[a]} 정리, 이렇게` : `${AXIS_LABEL[a]} 추천템`}
        </Head>
        <Body>
          {panel === "method"
            ? METHOD_COPY[a]
            : "분석하면 얼굴에 맞는 제품만 딱 골라드려요. 먼저 한 장 찍어봐요."}
        </Body>
        <PrimaryButton onClick={() => goSelfie(null, intakeId)}>
          내 얼굴엔 뭐가 맞을까요? 사진으로 확인
        </PrimaryButton>
        <LinkButton onClick={() => setPanel(null)}>다른 선택지 보기</LinkButton>
      </Screen>
    );
  }

  return (
    <Screen>
      <Head>{AXIS_LABEL[a]}, 어떻게 시작할까요?</Head>
      <Body>편한 방법으로 시작하세요. 어느 쪽이든 마지막엔 사진 한 장으로 확인해요.</Body>
      {err && <Notice tone="warn">{err}</Notice>}
      <ChoiceCard
        title="바로 사진 찍기"
        sub="제일 빠른 길"
        emphasis
        onClick={() => pick("selfie")}
        disabled={busy}
      />
      <ChoiceCard
        title="정리 방법부터"
        sub="제품 없이 방법만"
        onClick={() => pick("method")}
        disabled={busy}
      />
      <ChoiceCard
        title="추천템 보기"
        sub="뭘 사면 좋은지 궁금할 때"
        onClick={() => pick("products")}
        disabled={busy}
      />
    </Screen>
  );
}
