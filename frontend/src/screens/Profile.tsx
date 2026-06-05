// 프로필 탭 — 경량. 레벨/레벨명 + 계정(카카오 준비중) + 설정 자리표시 + 익명 기기 ID.
import { useEffect, useState, type CSSProperties } from "react";
import { getProgress, type ProgressResponse } from "../api";
import { getDeviceId } from "../device";

const card: CSSProperties = {
  marginTop: 12,
  padding: "var(--nl-card-pad)",
  borderRadius: "var(--nl-card-radius)",
  background: "var(--nl-surface)",
  border: "1px solid var(--nl-border)",
};

function Row({
  label,
  hint,
  disabled = false,
}: {
  label: string;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "13px var(--nl-card-pad)",
        borderBottom: "1px solid var(--nl-border)",
        opacity: disabled ? 0.55 : 1,
      }}
    >
      <span style={{ fontSize: 14, color: "var(--nl-text-primary)" }}>{label}</span>
      <span style={{ fontSize: 12, color: "var(--nl-text-muted)" }}>{hint ?? "›"}</span>
    </div>
  );
}

export default function Profile() {
  const [progress, setProgress] = useState<ProgressResponse | null>(null);
  useEffect(() => {
    getProgress()
      .then(setProgress)
      .catch(() => {});
  }, []);

  const did = getDeviceId();
  const masked = did.length > 8 ? `${did.slice(0, 8)}…` : did;

  return (
    <div
      style={{
        maxWidth: "var(--nl-app-max)",
        margin: "0 auto",
        padding: "8px var(--nl-screen-pad-x) 24px",
      }}
    >
      <header style={{ padding: "18px 0 8px" }}>
        <h1 style={{ fontSize: 20, fontWeight: 800, letterSpacing: "-0.02em", margin: 0 }}>프로필</h1>
      </header>

      <div style={{ ...card, display: "flex", alignItems: "center", gap: 14 }}>
        <div
          style={{
            width: 46,
            height: 46,
            borderRadius: 99,
            background: "var(--nl-accent-soft)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "var(--nl-accent)",
            fontWeight: 800,
          }}
          aria-hidden
        >
          {progress ? progress.level : "–"}
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>
            {progress ? progress.level_name : "그루밍 입문자"}
          </div>
          <div style={{ fontSize: 12, color: "var(--nl-text-muted)" }}>
            {progress ? `Lv.${progress.level} · ${progress.total_xp}XP` : "불러오는 중…"}
          </div>
        </div>
      </div>

      <div style={{ fontSize: 11, fontWeight: 600, color: "var(--nl-text-muted)", margin: "20px 0 6px" }}>
        계정
      </div>
      <div style={{ ...card, padding: 0, overflow: "hidden" }}>
        <Row label="카카오로 로그인" hint="준비중" disabled />
      </div>

      <div style={{ fontSize: 11, fontWeight: 600, color: "var(--nl-text-muted)", margin: "20px 0 6px" }}>
        설정
      </div>
      <div style={{ ...card, padding: 0, overflow: "hidden" }}>
        <Row label="알림" hint="준비중" disabled />
        <Row label="데이터·개인정보" />
        <Row label="문의하기" />
      </div>

      <p style={{ fontSize: 11, color: "var(--nl-text-faint)", marginTop: 18, textAlign: "center" }}>
        익명 기기 ID: {masked}
      </p>
    </div>
  );
}
