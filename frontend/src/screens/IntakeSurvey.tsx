// 통합 설문 (방향 전환) — 사진 직전 5문항: 피부타입 3 + 그루밍 난이도 2. 한 화면 한 문항·탭
// 자동 진행. 진단 아님(#8): 관찰/습관만 묻고, 피부타입 판정은 서버(postSkinType) 권위.
// 완료 → 그루밍 답 세션 저장 + (백그라운드) 피부타입 확정 → /trouble → /capture로 funnel.
// 모든 길은 결국 사진으로(§3 불변식): 이 화면이 새 입구이고, 끝은 항상 셀피다.
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { postSkinType, type SkinTypeAnswers } from "../api";
import { preloadFaceLandmarker } from "../camera/useFaceLandmarker";
import { SKIN_QUESTIONS, setSkinTypeCode } from "../survey/skinQuestions";
import { setGrooming, type GroomingAnswers } from "../survey/grooming";
import { Screen, Kicker, Head, Body, Notice } from "../ui";

// 그루밍 난이도 2문항 — 보기 코드는 grooming 타입과 1:1(닫힌 집합).
const GROOM_QUESTIONS: {
  key: keyof GroomingAnswers;
  question: string;
  options: { code: string; label: string }[];
}[] = [
  {
    key: "brow",
    question: "눈썹 정리, 할 줄 알아?",
    options: [
      { code: "can", label: "할 줄 알아" },
      { code: "novice", label: "안 해봤어" },
    ],
  },
  {
    key: "hair",
    question: "털 정리는 어디까지 해?",
    options: [
      { code: "full", label: "수염·눈썹·코털·구렛나루까지 다 해" },
      { code: "some", label: "눈썹이랑 면도 정도만" },
      { code: "minimal", label: "면도만 해" },
    ],
  },
];

const TOTAL = SKIN_QUESTIONS.length + GROOM_QUESTIONS.length; // 5

export default function IntakeSurvey() {
  const nav = useNavigate();
  const [skin, setSkin] = useState<Partial<SkinTypeAnswers>>({});
  const [groom, setGroom] = useState<Partial<GroomingAnswers>>({});

  // 진행 인덱스 0..4 — 피부 3개를 먼저 채우고, 그다음 그루밍 2개.
  const skinIdx = !skin.q1 ? 0 : !skin.q2 ? 1 : !skin.q3 ? 2 : 3;
  const idx = skinIdx < 3 ? skinIdx : 3 + (!groom.brow ? 0 : 1);
  const inSkin = idx < 3;
  const q = inSkin ? SKIN_QUESTIONS[idx] : GROOM_QUESTIONS[idx - 3];

  // 완료 — 그루밍 답 세션 저장 + 피부타입은 백그라운드 확정(비차단), 그리고 셀피 전 트러블로.
  function finalize(s: SkinTypeAnswers, g: GroomingAnswers) {
    setGrooming(g);
    // 피부타입 '확인용'(설문 3문항): 서버가 판정한 코드를 세션에 남겨 결과 칩으로 띄운다.
    // 비차단 — 실패해도 사진 흐름은 그대로 진행(칩만 생략, graceful).
    postSkinType(s)
      .then((r) => {
        if (r.skin_type) setSkinTypeCode(r.skin_type);
      })
      .catch(() => {});
    // 카메라 화면이 '시작 중'에 머무는 시간을 줄이려 미리 로드(IntakeChoice와 동일 패턴).
    preloadFaceLandmarker();
    // 피부 트러블 자가보고(§5.5) → /capture. 이미지 0(#9), 트러블 문자열만 다음 화면으로.
    nav("/trouble");
  }

  function pick(code: string) {
    if (inSkin) {
      const next = { ...skin, [q.key as keyof SkinTypeAnswers]: code };
      setSkin(next);
      if (next.q1 && next.q2 && next.q3 && groom.brow && groom.hair) {
        finalize(next as SkinTypeAnswers, groom as GroomingAnswers);
      }
      return;
    }
    const next = { ...groom, [q.key as keyof GroomingAnswers]: code };
    setGroom(next);
    if (skin.q1 && skin.q2 && skin.q3 && next.brow && next.hair) {
      finalize(skin as SkinTypeAnswers, next as GroomingAnswers);
    }
  }

  return (
    <Screen>
      <Kicker>설문 · {idx + 1}/{TOTAL}</Kicker>
      <Head>{q.question}</Head>
      {idx === 0 && <Body>대충 평소 느낌이면 돼. 1분이면 끝나.</Body>}
      {idx === 3 && <Body>이제 그루밍 습관만 두 개 더 — 너한테 맞게 골라주려고.</Body>}

      {q.options.map((o) => (
        <button
          key={o.code}
          type="button"
          className="nl-press"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
            width: "100%",
            textAlign: "left",
            marginTop: 12,
            padding: "var(--nl-card-pad)",
            borderRadius: "var(--nl-card-radius)",
            border: "1px solid var(--nl-border)",
            background: "var(--nl-surface)",
            color: "var(--nl-text-primary)",
            cursor: "pointer",
            font: "inherit",
          }}
          onClick={() => pick(o.code)}
        >
          <span style={{ fontSize: 15, fontWeight: 600 }}>{o.label}</span>
        </button>
      ))}

      {/* #8 / #4: 진단·불안 톤 0. 트러블 자가보고와 동일한 비진단 고정 문구. */}
      <Notice>진단이 아니야. 네 답으로 더 잘 맞는 걸 고르려는 거야.</Notice>
    </Screen>
  );
}
