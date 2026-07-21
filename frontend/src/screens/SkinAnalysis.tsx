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

// 인트로 설명 — 어떤 테스트인지 / 왜 정확한지 / 왜 끝까지 해야 하는지. ('진단' 표현 금지 — 분석/분류.)
const INTRO_POINTS = [
  {
    lead: "유분·민감·색소·노화 4축 분석",
    sub: "내 피부를 16가지 타입으로 나누는 피부과학 바우만 검사예요.",
  },
  {
    lead: "축마다 16문항, 총 64문항",
    sub: "빠른 설문보다 훨씬 촘촘해서 결과 신뢰도가 높아요.",
  },
  {
    lead: "끝까지 답해야 정확해요",
    sub: "중간에 멈추면 축이 덜 채워져 타입이 흐려져요. 약 5분이면 끝나요.",
  },
];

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
        <Kicker>가장 정확한</Kicker>
        <Head>피부타입 정밀 분석</Head>
        <Body>피부과학 바우만 16타입 분류 기반이라, 사진 없이도 내 피부를 정확하게 짚어줘요.</Body>

        {/* 어떤 테스트·왜 정확·왜 끝까지 — 시작 전 신뢰와 완주 동기를 만든다. */}
        <div style={{ marginTop: 22 }}>
          {INTRO_POINTS.map((p, i) => (
            <div key={i} style={{ display: "flex", gap: 12, marginTop: i === 0 ? 0 : 16 }}>
              <span
                aria-hidden
                style={{
                  flex: "none",
                  marginTop: 1,
                  width: 24,
                  height: 24,
                  borderRadius: 99,
                  background: "var(--nl-accent-soft)",
                  color: "var(--nl-accent)",
                  display: "grid",
                  placeItems: "center",
                  fontSize: 12,
                  fontWeight: 700,
                }}
              >
                {i + 1}
              </span>
              <span>
                <span style={{ display: "block", fontSize: 14, fontWeight: 600, color: "var(--nl-text-primary)" }}>
                  {p.lead}
                </span>
                <span style={{ display: "block", fontSize: 13, lineHeight: 1.55, color: "var(--nl-text-secondary)", marginTop: 3 }}>
                  {p.sub}
                </span>
              </span>
            </div>
          ))}
        </div>

        <PrimaryButton onClick={start}>정밀 분석 시작하기</PrimaryButton>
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
        {/* 12문항 빠른 리포트와 동일한 임팩트: 코드 히어로 + 닉네임 + 스태거 등장 + 강한 CTA.
            정밀 테스트의 핵심인 4축 스펙트럼은 유지한다. 숫자 점수 헤드라인 금지(타입코드는 점수 아님). */}
        <div className="nl-stagger">
          <Kicker>피부 타입 리포트</Kicker>

          {/* 타입 히어로 — 4글자 코드 크게 + 친근한 별명(빠른 리포트와 동일 처리) */}
          <div style={{ marginTop: 8 }}>
            <div
              style={{
                fontFamily: "var(--nl-font-display)",
                fontSize: 44,
                fontWeight: 560 as never,
                letterSpacing: "0.08em",
                color: "var(--nl-text-primary)",
              }}
            >
              {report.type_code}
            </div>
            <Head>{report.nickname}</Head>
          </div>

          {/* 코칭 헤드라인 + 관리 방향 3줄 — 별명 바로 아래(§4). 숫자 점수 헤드라인 아님(M5).
              신호등 색 금지, 골드 #C9A86A 액센트. 기능성/진단 표현 없는 동결 카피. */}
          {report.result_copy?.headline && (
            <p style={{ marginTop: 12, fontSize: 15, lineHeight: 1.55, fontWeight: 600, color: "var(--nl-text-primary)" }}>
              {report.result_copy.headline}
            </p>
          )}
          {report.result_copy?.tips && report.result_copy.tips.length > 0 && (
            <ul style={{ listStyle: "none", margin: "14px 0 0", padding: 0 }}>
              {report.result_copy.tips.map((t, i) => (
                <li key={i} style={{ display: "flex", alignItems: "flex-start", gap: 10, marginTop: i === 0 ? 0 : 10 }}>
                  <span aria-hidden style={{ flex: "none", marginTop: 7, width: 6, height: 6, borderRadius: 99, background: "#C9A86A" }} />
                  <span style={{ fontSize: 14, lineHeight: 1.6, color: "var(--nl-text-secondary)" }}>{t}</span>
                </li>
              ))}
            </ul>
          )}

          {/* 효과 태그 — 히어로 바로 아래 요약 칩 */}
          {report.effect_tags.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
              {report.effect_tags.map((t) => (
                <span key={t} style={{
                  padding: "5px 11px", borderRadius: 99, background: "var(--nl-surface-2)",
                  color: "var(--nl-text-secondary)", fontSize: 12, fontWeight: 600,
                }}>{t}</span>
              ))}
            </div>
          )}

          {/* 4축 스펙트럼 — 정밀 테스트의 차별 출력 */}
          <p style={{ fontSize: 18, fontWeight: 600, color: "var(--nl-text-primary)", marginTop: 24 }}>
            내 피부 4축
          </p>
          {Object.entries(report.axes).map(([ax, a]) => <AxisSpectrum key={ax} axis={a} />)}

          {/* 추천 관리 루틴 — 빠른 리포트의 루틴 카드와 동일한 카드 위계 */}
          {report.care_directions.length > 0 && (
            <>
              <p style={{ fontSize: 18, fontWeight: 600, color: "var(--nl-text-primary)", marginTop: 24 }}>
                추천 관리 루틴
              </p>
              {report.care_directions.map((c, i) => (
                <div
                  key={i}
                  style={{
                    marginTop: 12,
                    padding: "var(--nl-card-pad)",
                    borderRadius: "var(--nl-card-radius)",
                    background: "var(--nl-surface)",
                    boxShadow: "var(--nl-shadow-card)",
                    fontSize: 14,
                    lineHeight: 1.6,
                    color: "var(--nl-text-secondary)",
                  }}
                >
                  {c}
                </div>
              ))}
            </>
          )}

          {report.products.length > 0 && (
            <ProductPicks title="추천 제품" axis="skin" products={report.products} collapsible />
          )}

          {/* 사진 정밀화 CTA — 빠른 리포트와 동일하게 강조 버튼. 정밀 설문은 트러블을 안 물었으므로
              셀카 직전 /trouble에서 한 번 받고 촬영으로 잇는다. */}
          <PrimaryButton onClick={() => nav("/trouble")}>사진으로 더 정확하게 보기</PrimaryButton>

          <p style={{ marginTop: 16, textAlign: "center", fontSize: 12, lineHeight: 1.5, color: "var(--nl-text-faint)" }}>
            {report.disclaimer}
          </p>
          <div style={{ display: "flex", justifyContent: "center", gap: 14, marginTop: 12 }}>
            <button type="button" className="nl-press" onClick={restart} style={ghost()}>다시</button>
            <button type="button" className="nl-press" onClick={() => nav("/")} style={ghost()}>홈으로</button>
          </div>
        </div>
      </Screen>
    );
  }

  // --- survey: 한 화면 한 문항 + 축-섹션 진행률 -------------------------
  if (phase === "survey" && inst) {
    const q = inst.questions[idx];
    // v2 계약에서 axis가 null일 수 있게 넓어짐 — v1 64 문항엔 항상 있지만 타입상 폴백.
    const axisKey = (Array.isArray(q.axis) ? q.axis[0] : q.axis) ?? "";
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
