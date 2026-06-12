// 하단 고정 3탭 셸 (홈 / 기록 / 프로필). 핸드오프 §4 + 시안 그룸픽 다크.
// 메인 3탭만 이 셸로 감싼다. 스캔 플로우(capture/result/quest 등)는 풀스크린(탭바 없음).
import type { ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";

type TabDef = { path: string; label: string; icon: ReactNode };

const TABS: TabDef[] = [
  {
    path: "/",
    label: "홈",
    icon: <path d="M3 11l9-8 9 8M5 10v10h14V10" />,
  },
  {
    path: "/progress",
    label: "기록",
    icon: <path d="M9 11l3 3 8-8M3 12a9 9 0 1018 0 9 9 0 00-18 0" />,
  },
  {
    path: "/profile",
    label: "프로필",
    icon: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 20c0-4 4-6 8-6s8 2 8 6" />
      </>
    ),
  },
];

export function TabShell({ children }: { children: ReactNode }) {
  const nav = useNavigate();
  const { pathname } = useLocation();
  return (
    <div
      style={{
        minHeight: "100vh",
        // iOS 홈 인디케이터 영역까지 콘텐츠가 탭바에 안 가리게(safe-area 포함).
        paddingBottom: "calc(var(--nl-tabbar-h) + env(safe-area-inset-bottom, 0px))",
      }}
    >
      {children}
      <nav
        aria-label="주요 탭"
        style={{
          position: "fixed",
          bottom: 0,
          left: "50%",
          transform: "translateX(-50%)",
          width: "100%",
          maxWidth: "var(--nl-app-max)",
          height: "calc(var(--nl-tabbar-h) + env(safe-area-inset-bottom, 0px))",
          paddingBottom: "env(safe-area-inset-bottom, 0px)",
          // 반투명 크림 + blur — 콘텐츠가 탭바 밑으로 비치는 네이티브 앱 질감.
          background: "rgba(253,250,244,0.86)",
          backdropFilter: "blur(14px) saturate(1.4)",
          WebkitBackdropFilter: "blur(14px) saturate(1.4)",
          // 라이트 리프레시 — 구분선 대신 위로 번지는 소프트 섀도.
          boxShadow: "0 -8px 28px rgba(62,45,24,0.10)",
          display: "flex",
          zIndex: 50,
        }}
      >
        {TABS.map((t) => {
          const active = pathname === t.path;
          return (
            <button
              key={t.path}
              type="button"
              className="nl-press"
              aria-current={active ? "page" : undefined}
              onClick={() => nav(t.path)}
              style={{
                position: "relative", // active 인디케이터 기준
                flex: 1,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 4,
                border: "none",
                background: "transparent",
                color: active ? "var(--nl-accent)" : "var(--nl-text-muted)",
                fontSize: 10,
                fontWeight: 600,
                fontFamily: "inherit",
                cursor: "pointer",
              }}
            >
              {/* 활성 탭 상단의 골드 헤어라인 인디케이터 — 현재 위치를 한눈에. */}
              {active && (
                <span
                  aria-hidden
                  style={{
                    position: "absolute",
                    top: 0,
                    left: "50%",
                    transform: "translateX(-50%)",
                    width: 18,
                    height: 2.5,
                    borderRadius: 99,
                    background: "var(--nl-accent)",
                  }}
                />
              )}
              <svg
                width="21"
                height="21"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                {t.icon}
              </svg>
              <span>{t.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
