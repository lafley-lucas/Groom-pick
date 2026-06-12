// Small shared presentational primitives (design system v0.1 tokens — no hardcoded colors).
import type { CSSProperties, ReactNode } from "react";

// 브랜드 워드마크 — 영문 세리프(Fraunces) + 골드 중점(·). 헤더/인트로/스플래시 공용.
// 워드마크에만 세리프를 쓴다(레퍼런스 hims의 세리프 로고 모먼트) — 한글은 항상 Pretendard.
export function Wordmark({ size = 18 }: { size?: number }) {
  return (
    <span
      style={{
        fontFamily: "var(--nl-font-display)",
        fontWeight: 560 as never, // Fraunces 가변축 — 로드한 단일 weight
        fontSize: size,
        letterSpacing: "-0.01em",
        color: "var(--nl-text-primary)",
      }}
    >
      groom<span style={{ color: "var(--nl-accent)" }}>·</span>pick
    </span>
  );
}

export function Screen({ children }: { children: ReactNode }) {
  return (
    <main
      className="nl-screen-in" // 라우트 전환마다 떠오르는 진입 모션(앱 질감)
      style={{
        maxWidth: "var(--nl-app-max)", // 탭 화면과 동일 폭 — 플로우 전환 시 폭이 출렁이지 않게
        margin: "0 auto",
        padding: "48px var(--nl-screen-pad-x) 64px",
        minHeight: "100vh",
      }}
    >
      {children}
    </main>
  );
}

export function Kicker({ children }: { children: ReactNode }) {
  return (
    <p
      style={{
        fontSize: 10,
        fontWeight: 600,
        letterSpacing: "0.18em",
        textTransform: "uppercase",
        color: "var(--nl-text-muted)",
      }}
    >
      {children}
    </p>
  );
}

export function Head({ children }: { children: ReactNode }) {
  return (
    <h1
      style={{
        fontSize: 24,
        fontWeight: 600,
        letterSpacing: "-0.03em",
        marginTop: 8,
        color: "var(--nl-text-primary)",
      }}
    >
      {children}
    </h1>
  );
}

export function Body({ children }: { children: ReactNode }) {
  return (
    <p style={{ fontSize: 14, lineHeight: 1.6, color: "var(--nl-text-secondary)", marginTop: 12 }}>
      {children}
    </p>
  );
}

export function ChoiceCard({
  title,
  sub,
  onClick,
  emphasis = false,
  disabled = false,
}: {
  title: string;
  sub?: string;
  onClick: () => void;
  emphasis?: boolean;
  disabled?: boolean;
}) {
  const style: CSSProperties = {
    display: "block",
    width: "100%",
    textAlign: "left",
    marginTop: 14,
    padding: "var(--nl-card-pad)",
    borderRadius: "var(--nl-card-radius)",
    border: emphasis ? "none" : "1px solid var(--nl-border)",
    background: emphasis ? "var(--nl-accent)" : "var(--nl-surface)",
    color: emphasis ? "var(--nl-accent-ink)" : "var(--nl-text-primary)",
    // 주(emphasis) 카드에만 골드 글로우 — 화면당 한 곳, 시선의 정점을 만든다.
    boxShadow: emphasis ? "var(--nl-shadow-cta)" : undefined,
    cursor: disabled ? "default" : "pointer",
    opacity: disabled ? 0.5 : 1,
    font: "inherit",
  };
  return (
    <button type="button" className="nl-press" style={style} onClick={onClick} disabled={disabled}>
      <span style={{ fontSize: 16, fontWeight: 600 }}>{title}</span>
      {sub && (
        <span
          style={{
            display: "block",
            fontSize: 13,
            marginTop: 4,
            color: emphasis ? "rgba(26,18,6,0.72)" : "var(--nl-text-muted)",
          }}
        >
          {sub}
        </span>
      )}
    </button>
  );
}

export function PrimaryButton({
  children,
  onClick,
  disabled = false,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="nl-press"
      onClick={onClick}
      disabled={disabled}
      style={{
        width: "100%",
        marginTop: 24,
        padding: "16px",
        borderRadius: "var(--nl-card-radius)",
        border: "none",
        background: disabled ? "var(--nl-border-strong)" : "var(--nl-accent)",
        color: disabled ? "var(--nl-text-muted)" : "var(--nl-accent-ink)",
        boxShadow: disabled ? undefined : "var(--nl-shadow-cta)",
        fontSize: 16,
        fontWeight: 600,
        cursor: disabled ? "default" : "pointer",
        font: "inherit",
      }}
    >
      {children}
    </button>
  );
}

export function LinkButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      className="nl-press"
      onClick={onClick}
      style={{
        width: "100%",
        marginTop: 12,
        padding: 8,
        border: "none",
        background: "transparent",
        color: "var(--nl-text-muted)",
        fontSize: 14,
        cursor: "pointer",
        font: "inherit",
      }}
    >
      {children}
    </button>
  );
}

export function Notice({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "warn" }) {
  return (
    <p
      style={{
        marginTop: 16,
        padding: "12px 14px",
        borderRadius: 12,
        background: tone === "warn" ? "var(--nl-accent-soft)" : "var(--nl-surface)",
        border: "1px solid var(--nl-border)",
        fontSize: 13,
        color: "var(--nl-text-secondary)",
      }}
    >
      {children}
    </p>
  );
}
