// 인트로/스플래시(디자인 리프레시) — '앱에 들어왔다'는 브랜드 모먼트.
//
// 두 단계로 가볍게:
//  - 첫 방문(localStorage 무기록): 풀스크린 인트로 — 골드 링 + 세리프 워드마크 + 헤드라인 +
//    "시작하기" CTA. 레퍼런스(Birchbox/hims) 패턴: 텍스트 셋(키커/헤드라인/CTA)이 전부.
//  - 재방문(세션 첫 진입): 0.9초 로고 스플래시가 떠올랐다 사라진다(탭하면 즉시 스킵).
//    세션 내 라우트 이동에는 다시 안 뜬다 — 콜드 스타트에만 네이티브 앱처럼.
//
// 스토리지가 막힌 환경(시크릿 일부/인앱)에선 조용히 생략 — 인트로는 보너스지 게이트가 아니다.
// SEO/크롤러: 클라 오버레이일 뿐 본문 렌더를 막지 않는다.
import { useEffect, useState, type CSSProperties } from "react";
import { copy } from "../copy";
import { Wordmark } from "../ui";
import { PHOTO_ENABLED } from "../config/photo";

const INTRO_KEY = "gp_intro_seen"; // localStorage — 평생 1회 풀 인트로
const SPLASH_KEY = "gp_splash_done"; // sessionStorage — 세션당 1회 스플래시

type View = "intro" | "splash" | "none";

function initialView(): View {
  try {
    if (!localStorage.getItem(INTRO_KEY)) return "intro";
    if (!sessionStorage.getItem(SPLASH_KEY)) return "splash";
  } catch {
    /* 스토리지 차단 — 인트로 생략(게이트 아님) */
  }
  return "none";
}

function markSeen() {
  try {
    localStorage.setItem(INTRO_KEY, "1");
    sessionStorage.setItem(SPLASH_KEY, "1");
  } catch {
    /* 무시 — 다음 방문에 또 보여도 무해 */
  }
}

export default function Intro() {
  const [view, setView] = useState<View>(initialView);
  const [closing, setClosing] = useState(false);

  // closing: 300ms 페이드아웃 뒤 완전히 내려간다(언마운트).
  useEffect(() => {
    if (!closing) return;
    const t = setTimeout(() => setView("none"), 300);
    return () => clearTimeout(t);
  }, [closing]);

  // 스플래시는 0.9초 뒤 자동 종료. 마운트 즉시 '봤음' 마킹 — 세션 내 재진입에 또 안 뜨게.
  useEffect(() => {
    if (view !== "splash") return;
    markSeen();
    const t = setTimeout(() => setClosing(true), 900);
    return () => clearTimeout(t);
  }, [view]);

  if (view === "none") return null;

  function dismiss() {
    markSeen();
    setClosing(true);
  }

  const overlay: CSSProperties = {
    position: "fixed",
    inset: 0,
    zIndex: 2000,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    // 본문과 같은 웜 크림 + 중앙 상단 피치 분위기광(인트로는 화면이 곧 무대라 조금 더 진하게).
    background:
      "radial-gradient(480px 420px at 50% 30%, rgba(196,144,84,0.12), transparent), var(--nl-bg)",
    opacity: closing ? 0 : 1,
    transition: "opacity 0.3s var(--nl-ease)",
    pointerEvents: closing ? "none" : "auto",
  };

  // 재방문 스플래시 — 워드마크만 잠깐 숨 쉬고 사라진다. 탭하면 즉시 스킵.
  if (view === "splash") {
    return (
      <div style={overlay} onClick={dismiss} aria-label="시작 화면" role="presentation">
        <div className="nl-screen-in">
          <Wordmark size={30} />
        </div>
      </div>
    );
  }

  // 첫 방문 풀 인트로.
  return (
    <div style={overlay} aria-label="소개 화면" role="dialog" aria-modal="true">
      <div
        className="nl-stagger"
        style={{
          width: "100%",
          maxWidth: "var(--nl-app-max)",
          padding: "0 28px",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          textAlign: "center",
        }}
      >
        {/* 골드 링 — 촬영 링(디자인 정본 capture-ring)의 브랜드 에코 */}
        <div
          aria-hidden
          style={{
            width: 84,
            height: 84,
            borderRadius: 99,
            border: "1.5px solid var(--nl-border-strong)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background:
              "radial-gradient(circle at 50% 38%, rgba(196,144,84,0.14), transparent 70%)",
            marginBottom: 28,
          }}
        >
          <Wordmark size={15} />
        </div>

        <p
          style={{
            margin: 0,
            fontSize: 11,
            fontWeight: 600,
            letterSpacing: "0.22em",
            color: "var(--nl-accent)",
          }}
        >
          {copy.intro.kicker}
        </p>

        <h1
          style={{
            margin: "14px 0 0",
            fontSize: 30,
            fontWeight: 800,
            lineHeight: 1.3,
            letterSpacing: "-0.03em",
            whiteSpace: "pre-line", // headline의 \n 줄바꿈
            color: "var(--nl-text-primary)",
          }}
        >
          {copy.intro.headline}
        </h1>

        <p style={{ margin: "12px 0 0", fontSize: 14, color: "var(--nl-text-secondary)" }}>
          {PHOTO_ENABLED ? copy.intro.sub : copy.intro.subNoPhoto}
        </p>

        <button
          type="button"
          className="nl-press"
          onClick={dismiss}
          style={{
            marginTop: 36,
            width: "100%",
            maxWidth: 320,
            padding: "16px",
            borderRadius: "var(--nl-radius-lg)",
            border: "none",
            background: "var(--nl-accent)",
            color: "var(--nl-accent-ink)",
            fontSize: 16,
            fontWeight: 700,
            cursor: "pointer",
            font: "inherit",
            boxShadow: "var(--nl-shadow-cta)",
          }}
        >
          {copy.intro.cta}
        </button>

        {/* 결정 직전 안심 한 줄(#9) — 사진을 다룰 때만 의미가 있어 사진 off(CP-1)면 숨긴다. */}
        {PHOTO_ENABLED && (
          <p style={{ margin: "16px 0 0", fontSize: 12, color: "var(--nl-text-muted)" }}>
            🔒 {copy.privacy.noStore}
          </p>
        )}
      </div>
    </div>
  );
}
