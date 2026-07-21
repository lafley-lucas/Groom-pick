// 인앱 브라우저 안내 배너(TASK 1/A) — 카톡 등 메신저 인앱에서만 노출. 셀피 업로드/카메라가 막힐
// 수 있어 외부 브라우저(Safari/Chrome)로 유도한다. 자동 리다이렉트는 하지 않는다(루프·놀람 방지):
// 카톡이면 한 번의 탭으로 외부 열기 스킴을 시도하고, 안 되면 수동 안내가 항상 fallback으로 남는다.
import { useState } from "react";
import { copy } from "../copy";
import { isInAppBrowser, isKakaoInApp, openExternalFromKakao } from "../inAppBrowser";
import { PHOTO_ENABLED } from "../config/photo";

export default function InAppBrowserBanner() {
  // 인앱이 아니면 처음부터 렌더 안 함(평범한 모바일/데스크톱 사용자에겐 영향 0).
  const [show, setShow] = useState(() => isInAppBrowser());
  if (!show) return null;

  const kakao = isKakaoInApp();

  return (
    <div
      role="region"
      aria-label="외부 브라우저 안내"
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        zIndex: 1000,
        maxWidth: "var(--nl-app-max)",
        margin: "0 auto",
        padding: "10px 14px calc(10px + env(safe-area-inset-top, 0px))",
        background: "var(--nl-surface-2)",
        // 라이트 리프레시 — 하단 구분선 없이 플로팅 섀도만으로 본문과 분리.
        boxShadow: "var(--nl-shadow-float)",
      }}
    >
      <p style={{ margin: 0, fontSize: 13, lineHeight: 1.5, color: "var(--nl-text-primary)" }}>
        {PHOTO_ENABLED ? copy.inApp.banner : copy.inApp.bannerNoPhoto}
      </p>
      <div style={{ display: "flex", gap: 8, marginTop: 8, alignItems: "center" }}>
        {kakao && (
          <button
            type="button"
            onClick={() => openExternalFromKakao(window.location.href)}
            style={{
              flex: 1,
              padding: "9px 12px",
              borderRadius: "var(--nl-radius-sm)",
              border: "none",
              background: "var(--nl-accent)",
              color: "var(--nl-accent-ink)",
              fontSize: 13,
              fontWeight: 700,
              cursor: "pointer",
              font: "inherit",
            }}
          >
            {copy.inApp.openButton}
          </button>
        )}
        <button
          type="button"
          onClick={() => setShow(false)}
          style={{
            padding: "9px 10px",
            borderRadius: "var(--nl-radius-sm)",
            border: "1px solid var(--nl-border-strong)", // 라이트 위 고스트 버튼 윤곽 확보
            background: "transparent",
            color: "var(--nl-text-muted)",
            fontSize: 13,
            cursor: "pointer",
            font: "inherit",
            whiteSpace: "nowrap",
          }}
        >
          {copy.inApp.dismiss}
        </button>
      </div>
      {/* 스킴이 안 먹히는 인앱(네이버/인스타 등)·구버전 카톡을 위한 수동 안내 — 항상 노출되는 fallback. */}
      <p style={{ margin: "8px 0 0", fontSize: 11, lineHeight: 1.5, color: "var(--nl-text-muted)" }}>
        {copy.inApp.manualHint}
      </p>
    </div>
  );
}
