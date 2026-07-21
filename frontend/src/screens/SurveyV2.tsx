// v2 설문 러너(투트랙 공통, 핸드오프 §3/§B-1) — 리커트 5점 + 선지형 혼합, 한 화면 한 문항.
// 채점은 서버 권위: 리커트 raw value / 선지형 option_id만 전송(F-2 — 클라 반전·합산 금지).
// 결과는 sessionStorage 스태시로 새로고침 생존(64문항 5분 응답 보호).
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { usePageMeta } from "../seo";
import {
  getInstrument, postSkinReportV2,
  type Instrument, type SkinReportFull, type V2Answer, type V2InstrumentId,
} from "../api";
import { trackEvent } from "../ga";
import { Screen, Kicker, Head, LinkButton, Notice } from "../ui";
import LikertScale from "./LikertScale";
import TypeReportView from "./TypeReportView";

type Track = "quick" | "precision";
type Phase = "loading" | "survey" | "submitting" | "report" | "error";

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

const STASH_KEY = "gp_type_report_v2";

function stashReport(report: SkinReportFull) {
  try {
    sessionStorage.setItem(STASH_KEY, JSON.stringify(report));
  } catch {
    /* 스토리지 막힌 브라우저(시크릿 등) — 스태시 없이 진행 */
  }
}

function popStashedReport(instrumentId: string): SkinReportFull | null {
  try {
    const raw = sessionStorage.getItem(STASH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SkinReportFull;
    return parsed.instrument_id === instrumentId ? parsed : null;
  } catch {
    return null;
  }
}

function clearStashedReport() {
  try {
    sessionStorage.removeItem(STASH_KEY);
  } catch {
    /* noop */
  }
}

export default function SurveyV2({ track }: { track: Track }) {
  const meta = TRACK_META[track];
  usePageMeta(meta.title, meta.desc);
  const nav = useNavigate();
  const [phase, setPhase] = useState<Phase>("loading");
  const [inst, setInst] = useState<Instrument | null>(null);
  const [idx, setIdx] = useState(0);
  const [report, setReport] = useState<SkinReportFull | null>(null);
  const answers = useRef<V2Answer[]>([]);
  const startedAt = useRef<number>(0);

  useEffect(() => {
    // 새로고침 복원: 같은 instrument의 리포트 스태시가 있으면 설문 대신 리포트를 보여준다.
    const stashed = popStashedReport(meta.instrument);
    if (stashed) {
      setReport(stashed);
      setPhase("report");
      return;
    }
    // 트랙 전환 등 재실행 시 이전 화면 잔상 방지 — 로딩부터 다시(라우트 key와 이중 안전장치).
    setPhase("loading");
    setReport(null);
    let alive = true;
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
      stashReport(r);
      setReport(r);
      setPhase("report");
    } catch {
      setPhase("error");
    }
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
    clearStashedReport();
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

  if (phase === "loading" || phase === "submitting") {
    return (
      <Screen>
        <Kicker>{meta.label}</Kicker>
        <Head>{phase === "submitting" ? "타입 분석 중…" : "문항 준비 중…"}</Head>
      </Screen>
    );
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
