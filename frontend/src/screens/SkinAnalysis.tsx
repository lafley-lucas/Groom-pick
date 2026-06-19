// 64문항 바우만 정밀 피부 유형 리포트(spec §5). 채점은 서버 권위 — 화면은 답만 모아 전송.
// 진단 아님(#8): "리포트"·"분석"만. 숫자 점수 헤드라인·신호등 금지. 답은 라우터 state에 안 실음(#9).
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { usePageMeta } from "../seo";
import {
  getInstrument, postSkinReportFull,
  type Instrument, type SkinReportFull,
} from "../api";
import { Screen, Kicker, Head, Body, PrimaryButton, LinkButton, Notice } from "../ui";
import AxisSpectrum from "./AxisSpectrum";
import ProductPicks from "./ProductPicks";

type Phase = "intro" | "loading" | "survey" | "submitting" | "report" | "error";
const AXIS_LABEL: Record<string, string> = { OD: "유분 균형", SR: "민감도", PN: "색소", WT: "노화" };

export default function SkinAnalysis() {
  usePageMeta(
    "정밀 피부유형 분석 64문항 — 바우만 16타입 | 그룸픽",
    "64문항으로 바우만 16타입 기반 내 피부유형을 정밀 분석하고 맞춤 그루밍·스킨케어 루틴을 추천받아요. 무료.",
  );
  const nav = useNavigate();
  const [phase, setPhase] = useState<Phase>("intro");
  const [inst, setInst] = useState<Instrument | null>(null);
  const [idx, setIdx] = useState(0);
  const answers = useRef<{ question_id: string; option_id: string }[]>([]);
  const [report, setReport] = useState<SkinReportFull | null>(null);

  // 인트로에서 '시작' 누르면 문항 로드.
  async function start() {
    setPhase("loading");
    try {
      const i = await getInstrument("baumann_male_64");
      setInst(i);
      answers.current = [];
      setIdx(0);
      setPhase("survey");
    } catch {
      setPhase("error");
    }
  }

  async function submit(all: { question_id: string; option_id: string }[]) {
    setPhase("submitting");
    try {
      setReport(await postSkinReportFull(all));
      setPhase("report");
    } catch {
      setPhase("error");
    }
  }

  function pick(optionId: string) {
    if (!inst) return;
    const q = inst.questions[idx];
    const next = [...answers.current, { question_id: q.id, option_id: optionId }];
    answers.current = next;
    if (idx + 1 < inst.questions.length) setIdx(idx + 1);
    else void submit(next);
  }

  function restart() {
    answers.current = [];
    setIdx(0);
    setReport(null);
    setPhase("intro");
  }

  if (phase === "intro") {
    return (
      <Screen>
        <Kicker>정밀 분석</Kicker>
        <Head>64문항 정밀 피부 유형 리포트</Head>
        <Body>약 5분 · 면도·야외 노출 등 남성 변수까지 반영해 내 피부 4축 타입을 알려드려요.</Body>
        <PrimaryButton onClick={start}>시작하기</PrimaryButton>
        <LinkButton onClick={() => nav("/")}>홈으로</LinkButton>
      </Screen>
    );
  }

  if (phase === "loading" || phase === "submitting") {
    return (
      <Screen>
        <Kicker>정밀 분석</Kicker>
        <Head>{phase === "submitting" ? "타입 분석 중…" : "문항 준비 중…"}</Head>
      </Screen>
    );
  }

  if (phase === "error") {
    return (
      <Screen>
        <Kicker>정밀 분석</Kicker>
        <Head>앗, 잠깐 문제가 있었어요</Head>
        <Notice tone="warn">네트워크가 불안정했나 봐요. 한 번만 다시 시작해 주세요.</Notice>
        <PrimaryButton onClick={restart}>다시 시작</PrimaryButton>
        <LinkButton onClick={() => nav("/")}>홈으로</LinkButton>
      </Screen>
    );
  }

  if (phase === "report" && report) {
    return (
      <Screen>
        <Kicker>피부 타입 리포트</Kicker>
        <Head>{report.nickname}</Head>
        <span style={{
          display: "inline-block", marginTop: 10, padding: "5px 11px", borderRadius: 99,
          background: "var(--nl-accent-soft)", color: "var(--nl-accent)", fontSize: 12, fontWeight: 700,
          letterSpacing: "0.08em",
        }}>{report.type_code}</span>

        {Object.entries(report.axes).map(([ax, a]) => <AxisSpectrum key={ax} axis={a} />)}

        {report.care_directions.length > 0 && (
          <div style={{ marginTop: 22 }}>
            <Kicker>핵심 관리 방향</Kicker>
            {report.care_directions.map((c, i) => <Body key={i}>{c}</Body>)}
          </div>
        )}

        {report.effect_tags.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 18 }}>
            {report.effect_tags.map((t) => (
              <span key={t} style={{
                padding: "5px 11px", borderRadius: 99, background: "var(--nl-surface-2)",
                color: "var(--nl-text-secondary)", fontSize: 12, fontWeight: 600,
              }}>{t}</span>
            ))}
          </div>
        )}

        {report.products.length > 0 && (
          <ProductPicks title="추천 제품" axis="skin" products={report.products} collapsible />
        )}

        <button type="button" className="nl-press" onClick={() => nav("/start")} style={{
          width: "100%", marginTop: 18, padding: "15px", borderRadius: "var(--nl-card-radius)",
          background: "transparent", border: "1px solid var(--nl-border-strong)",
          color: "var(--nl-text-primary)", fontSize: 15, fontWeight: 600, cursor: "pointer", font: "inherit",
        }}>사진으로 더 정확하게 보기</button>

        <p style={{ marginTop: 16, textAlign: "center", fontSize: 12, lineHeight: 1.5, color: "var(--nl-text-faint)" }}>
          {report.disclaimer}
        </p>
        <div style={{ display: "flex", justifyContent: "center", gap: 14, marginTop: 12 }}>
          <button type="button" className="nl-press" onClick={restart} style={ghost()}>다시</button>
          <button type="button" className="nl-press" onClick={() => nav("/")} style={ghost()}>홈으로</button>
        </div>
      </Screen>
    );
  }

  // --- survey: 한 화면 한 문항 + 축-섹션 진행률 -------------------------
  if (phase === "survey" && inst) {
    const q = inst.questions[idx];
    const axisKey = Array.isArray(q.axis) ? q.axis[0] : q.axis;
    const axisQs = inst.questions.filter((x) => (Array.isArray(x.axis) ? x.axis[0] : x.axis) === axisKey);
    const axisPos = axisQs.findIndex((x) => x.id === q.id) + 1;
    return (
      <Screen>
        <Kicker>{AXIS_LABEL[axisKey] ?? axisKey} · {axisPos}/{axisQs.length} · 전체 {idx + 1}/{inst.questions.length}</Kicker>
        <Head>{q.text}</Head>
        {q.options.map((o) => (
          <button key={o.id} type="button" className="nl-press" onClick={() => pick(o.id)} style={{
            display: "flex", alignItems: "center", gap: 14, width: "100%", textAlign: "left",
            marginTop: 12, padding: "var(--nl-card-pad)", borderRadius: "var(--nl-card-radius)",
            border: "1px solid var(--nl-border)", background: "var(--nl-surface)",
            color: "var(--nl-text-primary)", cursor: "pointer", font: "inherit",
          }}>
            <span style={{ fontSize: 15, fontWeight: 600 }}>{o.label}</span>
          </button>
        ))}
        {idx > 0 && <LinkButton onClick={() => { answers.current = answers.current.slice(0, -1); setIdx(idx - 1); }}>이전</LinkButton>}
        <Notice>진단이 아니에요. 답변으로 타입 경향을 보는 거예요.</Notice>
      </Screen>
    );
  }

  return null;
}

function ghost(): React.CSSProperties {
  return { background: "transparent", border: "none", color: "var(--nl-text-muted)",
    fontSize: 13, fontWeight: 600, padding: "6px 10px", cursor: "pointer", font: "inherit" };
}
