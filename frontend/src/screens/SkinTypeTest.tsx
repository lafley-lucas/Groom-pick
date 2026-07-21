// 30초 피부타입 테스트 (핸드오프 copy_skintype PART B) — 3문항·셀피 불필요·서버 결정론 판정.
// 진단 아님(#8): 관찰 가능한 사실만 묻고("당기나? 번들거리나?") 타입은 서버가 계산, 결과는
// "~에 가까워"(단정 금지). 판정 재계산·2차 LLM 없음(B2) — 화면은 보기 코드만 보내고 응답을 그린다.
// 무사진 완결(CP-SKIN-4): 결과의 '루틴 보기'가 타입 가중(B5) 추천 4단계를 인라인으로 연다.
// 말투(A3): 헤드라인·문항·결과 훅 모두 해요체(화해·올리브영 톤), 제품 설명도 ProductCards 해요체.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { usePageMeta } from "../seo";
import {
  getSkinType,
  postSkinType,
  type ProductCard,
  type SkinTypeAnswers,
  type SkinTypeResponse,
  type SkinTypeStep,
} from "../api";
import { Screen, Kicker, Head, Body, PrimaryButton, LinkButton, Notice } from "../ui";
import ProductPicks from "./ProductPicks";
// 문항·타입카드는 단일 출처(survey/skinQuestions) — 통합 설문(IntakeSurvey)과 공유.
import { SKIN_QUESTIONS, TYPE_CARD, STEP_NAME, TIME_LABEL } from "../survey/skinQuestions";
import { PHOTO_ENABLED } from "../config/photo";

// 한 단계의 노출 제품(대표 → 대안 → 더보기). ProductPicks가 빈 배열이면 null 렌더(graceful).
function stepProducts(s: SkinTypeStep): ProductCard[] {
  return [s.product_primary, s.product_alt, ...s.rest].filter((p): p is ProductCard => !!p);
}

// 결과 하단 유틸 링크(공유·다시·홈) — 전체폭 링크 스택 대신 한 줄로 압축(어수선함 제거).
function UtilLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      className="nl-press"
      onClick={onClick}
      style={{
        background: "transparent",
        border: "none",
        color: "var(--nl-text-muted)",
        fontSize: 13,
        fontWeight: 600,
        padding: "6px 10px",
        cursor: "pointer",
        font: "inherit",
      }}
    >
      {children}
    </button>
  );
}

type Phase = "loading" | "survey" | "submitting" | "result" | "error";

export default function SkinTypeTest() {
  usePageMeta(
    "남자 피부타입 테스트 — 1분 무료 진단 | 그룸픽",
    "지성·건성·복합성·민감, 내 피부타입을 1분 설문으로 확인하고 맞춤 스킨케어 루틴을 추천받아요. 무료, 가입 없이.",
  );
  const nav = useNavigate();
  const [phase, setPhase] = useState<Phase>("loading");
  const [answers, setAnswers] = useState<Partial<SkinTypeAnswers>>({});
  const [result, setResult] = useState<SkinTypeResponse | null>(null);
  const [routineOpen, setRoutineOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  // 마지막 제출분 — 실패 시 '다시 시도'가 같은 답을 재전송(다시 안 묻는다).
  const lastSubmit = useRef<SkinTypeAnswers | null>(null);

  // 재진입 시 저장 결과부터(MBTI 모먼트 — 홈 카드가 '내 타입' 표면이 된다). GET은 보너스:
  // 실패해도 설문은 그대로 진행(read-only 경로라 손실 없음).
  useEffect(() => {
    let on = true;
    getSkinType()
      .then((r) => {
        if (!on) return;
        if (r.skin_type) {
          setResult(r);
          setPhase("result");
        } else {
          setPhase("survey");
        }
      })
      .catch(() => on && setPhase("survey"));
    return () => {
      on = false;
    };
  }, []);

  async function submit(a: SkinTypeAnswers) {
    lastSubmit.current = a;
    setPhase("submitting");
    try {
      setResult(await postSkinType(a));
      setPhase("result");
    } catch {
      setPhase("error");
    }
  }

  function answer(key: keyof SkinTypeAnswers, code: string) {
    const next = { ...answers, [key]: code };
    setAnswers(next);
    if (next.q1 && next.q2 && next.q3) void submit(next as SkinTypeAnswers);
  }

  function restart() {
    setAnswers({});
    setResult(null);
    setRoutineOpen(false);
    setCopied(false);
    setPhase("survey");
  }

  async function share(typeLabel: string) {
    // 공유는 텍스트+링크만(#9: 이미지·점수 없음). share 미지원(데스크톱 등)은 클립보드 폴백.
    const text = `나 피부타입 테스트 했는데 ${typeLabel}에 가깝대. 너도 30초면 나와`;
    const url = `${location.origin}/skin-type`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "groom·pick 피부타입 테스트", text, url });
      } else {
        await navigator.clipboard.writeText(`${text} ${url}`);
        setCopied(true);
      }
    } catch {
      // 공유 시트 취소 등 — 조용히 무시(보조 훅이지 게이트가 아니다).
    }
  }

  if (phase === "loading" || phase === "submitting") {
    return (
      <Screen>
        <Kicker>피부타입</Kicker>
        <Head>{phase === "submitting" ? "타입 보는 중…" : "잠깐만요"}</Head>
      </Screen>
    );
  }

  if (phase === "error") {
    return (
      <Screen>
        <Kicker>피부타입</Kicker>
        <Head>앗, 결과를 못 받았어요</Head>
        <Notice tone="warn">네트워크가 잠깐 불안정했나 봐요. 답은 그대로 있으니 한 번만 다시 눌러주세요.</Notice>
        <PrimaryButton onClick={() => lastSubmit.current && void submit(lastSubmit.current)}>
          다시 시도
        </PrimaryButton>
        <LinkButton onClick={() => nav("/")}>홈으로</LinkButton>
      </Screen>
    );
  }

  if (phase === "result" && result?.skin_type) {
    const card = TYPE_CARD[result.skin_type] ?? TYPE_CARD.normal;
    const sensitive = result.sensitive_flag === "mild" || result.sensitive_flag === "strong";
    const steps = result.steps.filter((s) => stepProducts(s).length > 0);
    return (
      <Screen>
        <Kicker>피부타입</Kicker>
        {/* #8: "~다" 단정 금지 — "~에 가까워요". */}
        <Head>{card.label}에 가까워요</Head>
        <Body>{card.trait}</Body>
        {/* 예민 플래그 — 또 한 줄의 본문 대신 작은 칩(태그)으로 가볍게. */}
        {sensitive && (
          <span
            style={{
              display: "inline-block",
              marginTop: 10,
              padding: "5px 11px",
              borderRadius: 99,
              background: "var(--nl-accent-soft)",
              color: "var(--nl-accent)",
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            자극에 예민한 편
          </span>
        )}

        <PrimaryButton onClick={() => setRoutineOpen((v) => !v)}>
          {routineOpen ? "루틴 접기" : "이 타입에 맞는 루틴 보기"}
        </PrimaryButton>

        {routineOpen &&
          (steps.length > 0 ? (
            steps.map((s) => (
              <ProductPicks
                key={s.category}
                title={`${STEP_NAME[s.category] ?? s.category} · ${TIME_LABEL[s.time_of_day] ?? ""}`}
                axis="skin"
                products={stepProducts(s)}
                collapsible
              />
            ))
          ) : (
            <Notice>이 타입에 맞춘 추천템을 채우는 중이에요. 타입은 저장해 뒀어요.</Notice>
          ))}

        {/* 보조 CTA — 사진 on: 통합 설문→셀피 / off(F-6): v2 정밀 리포트로 잇는다. */}
        <button
          type="button"
          className="nl-press"
          onClick={() => nav(PHOTO_ENABLED ? "/start" : "/test/precision")}
          style={{
            width: "100%",
            marginTop: 14,
            padding: "15px",
            borderRadius: "var(--nl-card-radius)",
            background: "transparent",
            border: "1px solid var(--nl-border-strong)",
            color: "var(--nl-text-primary)",
            fontSize: 15,
            fontWeight: 600,
            cursor: "pointer",
            font: "inherit",
          }}
        >
          {PHOTO_ENABLED ? "사진으로 더 정확하게 보기" : "정밀 리포트로 더 정확하게 보기"}
        </button>

        {/* 유틸 한 줄 — 전체폭 링크 4개를 공유·다시·홈 한 줄로 압축. */}
        <div
          style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: 2, marginTop: 16 }}
        >
          <UtilLink onClick={() => void share(card.label)}>{copied ? "복사됨 ✓" : "공유"}</UtilLink>
          <span aria-hidden style={{ color: "var(--nl-text-faint)", fontSize: 11 }}>
            ·
          </span>
          <UtilLink onClick={restart}>다시</UtilLink>
          <span aria-hidden style={{ color: "var(--nl-text-faint)", fontSize: 11 }}>
            ·
          </span>
          <UtilLink onClick={() => nav("/")}>홈으로</UtilLink>
        </div>

        {/* #8/#4: 진단·불안 톤 0. 박스 대신 옅은 한 줄. */}
        <p
          style={{
            marginTop: 16,
            textAlign: "center",
            fontSize: 12,
            lineHeight: 1.5,
            color: "var(--nl-text-faint)",
          }}
        >
          진단이 아니에요 · 고른 답으로 타입 경향만 본 거예요
        </p>
      </Screen>
    );
  }

  // --- 설문 (한 화면 한 문항, 탭 진행 — CP-SKIN-1) -------------------------
  const idx = !answers.q1 ? 0 : !answers.q2 ? 1 : 2;
  const q = SKIN_QUESTIONS[idx];
  return (
    <Screen>
      <Kicker>피부타입 · {idx + 1}/3</Kicker>
      <Head>{q.question}</Head>
      {idx === 0 && <Body>평소 느낌이면 충분해요. 30초면 끝나요.</Body>}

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
          onClick={() => answer(q.key, o.code)}
        >
          <span
            aria-hidden
            style={{
              width: 26,
              height: 26,
              borderRadius: 99,
              border: "1px solid var(--nl-border-strong)",
              display: "grid",
              placeItems: "center",
              fontSize: 12,
              fontWeight: 700,
              color: "var(--nl-text-muted)",
              flexShrink: 0,
            }}
          >
            {o.code}
          </span>
          <span style={{ fontSize: 15, fontWeight: 600 }}>{o.label}</span>
        </button>
      ))}

      {/* #8 / #4: 트러블 자가보고와 동일한 비진단 고정 문구. */}
      <Notice>진단이 아니에요. 답변으로 타입 경향을 보는 거예요.</Notice>
    </Screen>
  );
}
