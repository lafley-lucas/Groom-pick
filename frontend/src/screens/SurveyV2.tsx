// v2 설문 러너(투트랙 공통, 핸드오프 §3/§B-1) — 리커트 5점 + 선지형 혼합, 한 화면 한 문항.
// 채점은 서버 권위: 리커트 raw value / 선지형 option_id만 전송(F-2 — 클라 반전·합산 금지).
// 결과는 sessionStorage 스태시로 새로고침 생존(64문항 5분 응답 보호).
// 결과 직전 로그인 게이트(사진 트랙 Result와 같은 결정: 결과를 로그인 뒤로, '로그인 없이'로 언제든 통과).
// 스태시가 카카오 왕복을 버티므로, 돌아오면 세션을 기기에 연결하고 바로 리포트를 보여준다.
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { usePageMeta } from "../seo";
import {
  getInstrument, postSkinReportV2,
  type Instrument, type SkinReportFull, type V2Answer, type V2InstrumentId,
} from "../api";
import { trackEvent } from "../ga";
import { supabase } from "../supabase";
import {
  clearLoginGateSkipped, isLoginGateSkipped, linkKakaoSession, loginWithKakao, markLoginGateSkipped,
} from "../auth";
import {
  clearStashedTypeReport, readStashedTypeReport, stashTypeReport,
} from "../survey/typeReportStash";
import { Screen, Kicker, Head, LinkButton, Notice } from "../ui";
import LikertScale from "./LikertScale";
import TypeReportView from "./TypeReportView";
import LoginGate from "./LoginGate";

type Track = "quick" | "precision";
type Phase = "loading" | "survey" | "submitting" | "checking" | "gate" | "report" | "error";

const GATE_BODY = "카카오로 로그인하면 이 타입 결과와 추천 루틴이 내 계정에 연결돼요.";

// 세션 확인이 느린 망(토큰 갱신 중 등)에서도 '결과 불러오는 중'에 갇히지 않게 상한을 둔다.
// 시간 초과면 비로그인으로 보고 게이트를 띄운다 — '로그인 없이'로 언제든 결과를 볼 수 있다.
const SESSION_CHECK_TIMEOUT_MS = 5000;

// 리포트 직전에 게이트를 띄울지. 로그인돼 있으면 기기→계정 연결 후 통과, 지금 결과에서 이미
// '로그인 없이'를 골랐으면 통과(새 결과가 나오면 다시 묻는다), supabase 미설정(키 없음)이면 통과.
async function needsLoginGate(): Promise<boolean> {
  if (!supabase) return false;
  const client = supabase;
  try {
    const session = await Promise.race([
      client.auth.getSession().then(({ data }) => data.session),
      new Promise<null>((r) => setTimeout(() => r(null), SESSION_CHECK_TIMEOUT_MS)),
    ]);
    if (session) {
      void linkKakaoSession(); // 서버 확인까지 재시도(공용 헬퍼) — 결과 화면은 기다리지 않는다
      return false;
    }
  } catch {
    /* 세션 확인 실패 = 비로그인으로 취급 */
  }
  return !isLoginGateSkipped();
}

const TRACK_META: Record<Track, { instrument: V2InstrumentId; label: string; title: string; desc: string }> = {
  quick: {
    instrument: "quick_male_12_v2",
    label: "간단 체크",
    title: "남자 피부 타입 간단 체크 12문항 | 그룸픽",
    desc: "12문항 1분 체크로 내 피부 타입 경향과 맞춤 루틴을 확인해요. 무료.",
  },
  precision: {
    instrument: "baumann_male_64_v2",
    label: "정밀 리포트",
    title: "정밀 피부 타입 리포트 64문항 — 바우만 16타입 | 그룸픽",
    desc: "64문항으로 바우만 16타입 기반 피부 타입을 정밀 분석하고 맞춤 루틴을 추천받아요. 무료.",
  },
};

export default function SurveyV2({ track }: { track: Track }) {
  const meta = TRACK_META[track];
  usePageMeta(meta.title, meta.desc);
  const nav = useNavigate();
  const { pathname } = useLocation();
  const [phase, setPhase] = useState<Phase>("loading");
  const [inst, setInst] = useState<Instrument | null>(null);
  const [idx, setIdx] = useState(0);
  const [report, setReport] = useState<SkinReportFull | null>(null);
  const answers = useRef<V2Answer[]>([]);
  const startedAt = useRef<number>(0);

  useEffect(() => {
    // 새로고침 복원: 같은 instrument의 리포트 스태시가 있으면 설문 대신 리포트를 보여준다.
    let alive = true;
    const stashed = readStashedTypeReport(meta.instrument);
    if (stashed) {
      // 카카오 로그인에서 돌아온 경우도 여기 — 세션이 잡혀 있으면 연결하고 리포트로.
      setReport(stashed);
      setPhase("checking");
      void needsLoginGate().then((gate) => alive && setPhase(gate ? "gate" : "report"));
      return () => {
        alive = false;
      };
    }
    // 트랙 전환 등 재실행 시 이전 화면 잔상 방지 — 로딩부터 다시(라우트 key와 이중 안전장치).
    setPhase("loading");
    setReport(null);
    getInstrument(meta.instrument)
      .then((i) => {
        if (!alive) return;
        setInst(i);
        answers.current = [];
        setIdx(0);
        startedAt.current = Date.now();
        setPhase("survey");
      })
      .catch(() => alive && setPhase("error"));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meta.instrument]);

  async function submit(all: V2Answer[]) {
    setPhase("submitting");
    try {
      const durationSec = (Date.now() - startedAt.current) / 1000;
      const r = await postSkinReportV2(meta.instrument, all, durationSec);
      trackEvent("survey_v2_complete", { instrument_id: meta.instrument });
      stashTypeReport(r);
      clearLoginGateSkipped(); // 새 결과 — 이전 결과에서 '로그인 없이'를 골랐어도 다시 묻는다
      setReport(r);
    } catch {
      setPhase("error");
      return;
    }
    const gate = await needsLoginGate();
    if (gate) trackEvent("login_gate_view", { instrument_id: meta.instrument });
    setPhase(gate ? "gate" : "report");
  }

  function loginFromGate() {
    trackEvent("login_gate_kakao", { instrument_id: meta.instrument });
    loginWithKakao(pathname); // 리포트는 이미 스태시됨 — 돌아오면 이 경로가 복원한다
  }

  function skipGate() {
    trackEvent("login_gate_skip", { instrument_id: meta.instrument });
    markLoginGateSkipped();
    setPhase("report");
  }

  function push(answer: V2Answer) {
    if (!inst) return;
    const next = [...answers.current, answer];
    answers.current = next;
    if (idx + 1 < inst.questions.length) setIdx(idx + 1);
    else void submit(next);
  }

  function back() {
    answers.current = answers.current.slice(0, -1);
    setIdx(idx - 1);
  }

  function retake() {
    clearStashedTypeReport();
    answers.current = [];
    setIdx(0);
    setReport(null);
    setInst(null);
    setPhase("loading");
    startedAt.current = Date.now();
    getInstrument(meta.instrument)
      .then((i) => {
        setInst(i);
        startedAt.current = Date.now();
        setPhase("survey");
      })
      .catch(() => setPhase("error"));
  }

  if (phase === "loading" || phase === "submitting" || phase === "checking") {
    const head =
      phase === "submitting" ? "타입 분석 중…" : phase === "checking" ? "결과 불러오는 중…" : "문항 준비 중…";
    return (
      <Screen>
        <Kicker>{meta.label}</Kicker>
        <Head>{head}</Head>
      </Screen>
    );
  }

  if (phase === "gate") {
    return <LoginGate onLogin={loginFromGate} onSkip={skipGate} body={GATE_BODY} />;
  }

  if (phase === "error") {
    return (
      <Screen>
        <Kicker>{meta.label}</Kicker>
        <Head>앗, 잠깐 문제가 있었어요</Head>
        <Notice tone="warn">네트워크가 불안정했나 봐요. 한 번만 다시 시작해 주세요.</Notice>
        <LinkButton onClick={retake}>다시 시작</LinkButton>
        <LinkButton onClick={() => nav("/test")}>트랙 선택으로</LinkButton>
      </Screen>
    );
  }

  if (phase === "report" && report) {
    return (
      <Screen>
        <TypeReportView report={report} onRetake={retake} />
      </Screen>
    );
  }

  if (phase === "survey" && inst) {
    const q = inst.questions[idx];
    const total = inst.questions.length;
    const pct = Math.round(((idx + 1) / total) * 100);
    return (
      <Screen>
        <Kicker>{meta.label} · {idx + 1}/{total}</Kicker>
        {/* 시각 진행바(§A-1) — 브랜드 골드 채움, 숫자 점수 아님(진행률). */}
        <div
          role="progressbar"
          aria-valuemin={1}
          aria-valuemax={total}
          aria-valuenow={idx + 1}
          aria-label="설문 진행률"
          style={{ marginTop: 10, height: 6, borderRadius: 99, background: "var(--nl-surface-2)", overflow: "hidden" }}
        >
          <div style={{ width: `${pct}%`, height: "100%", borderRadius: 99, background: "var(--nl-accent)" }} />
        </div>

        {q.format === "likert5" ? (
          <LikertScale
            key={q.id}
            context={q.context}
            statement={q.statement ?? q.text}
            anchors={q.anchors}
            scaleLabels={inst.scale_labels}
            onSelect={(v) => push({ question_id: q.id, value: v })}
          />
        ) : (
          <>
            <Head>{q.text}</Head>
            {q.options.map((o) => (
              <button
                key={o.id}
                type="button"
                className="nl-press"
                onClick={() => push({ question_id: q.id, option_id: o.id })}
                style={{
                  display: "flex", alignItems: "center", gap: 14, width: "100%", textAlign: "left",
                  marginTop: 12, padding: "var(--nl-card-pad)", borderRadius: "var(--nl-card-radius)",
                  border: "1px solid var(--nl-border)", background: "var(--nl-surface)",
                  color: "var(--nl-text-primary)", cursor: "pointer", font: "inherit",
                }}
              >
                <span style={{ fontSize: 15, fontWeight: 600 }}>{o.label}</span>
              </button>
            ))}
          </>
        )}

        {idx > 0 && <LinkButton onClick={back}>이전</LinkButton>}
        <Notice>진단이 아니에요. 답변으로 타입 경향을 보는 거예요.</Notice>
      </Screen>
    );
  }

  return null;
}
