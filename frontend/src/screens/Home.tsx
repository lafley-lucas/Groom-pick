// 홈 탭 — 시안 ①. 인사 + 분석 시작 CTA + 오늘의 퀘스트 + 출석 스트릭.
// 데이터는 기존 백엔드 재사용(getProgress / getCurrentQuest). 절대점수 비노출(M5).
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import {
  getProgress,
  getCurrentQuest,
  getHomePickup,
  postAxisNotify,
  type ProgressResponse,
  type CurrentQuestResponse,
  type PickupCard as PickupCardData,
  type ProductActionResponse,
  type NotifiableAxis,
} from "../api";
import PickupCard from "./PickupCard";
import XpToast from "./XpToast";
import { copy } from "../copy";
import { readCache, writeCache } from "../cache";
import { Wordmark } from "../ui";

function LevelBadge({ level, xp }: { level: number; xp: number }) {
  return (
    <div
      style={{
        fontSize: 11,
        fontWeight: 600,
        color: "var(--nl-accent)",
        background: "rgba(201,168,106,0.10)",
        border: "1px solid var(--nl-accent-soft)",
        padding: "4px 9px",
        borderRadius: 99,
      }}
    >
      Lv.{level} · {xp}XP
    </div>
  );
}

function questTitle(axis: string | null): string {
  if (axis === "eyebrow") return "눈썹 정리하고 비포/애프터 남기기";
  if (axis === "skin") return "내 피부 루틴 진단받기";
  return "오늘의 관리 이어가기";
}

const card: CSSProperties = {
  marginTop: 12,
  padding: "var(--nl-card-pad)",
  borderRadius: "var(--nl-card-radius)",
  background: "var(--nl-surface)",
  border: "1px solid var(--nl-border)",
};

const ctaCard: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 12,
  width: "100%",
  textAlign: "left",
  marginTop: 20,
  padding: "18px 16px",
  borderRadius: "var(--nl-radius-lg)", // 히어로급 radius — 일반 카드와 차등
  border: "none",
  background: "var(--nl-accent)",
  color: "var(--nl-accent-ink)",
  boxShadow: "var(--nl-shadow-cta)", // 화면의 유일한 골드 글로우 — 시선의 정점
  cursor: "pointer",
  fontFamily: "inherit",
};

const ghostCta: CSSProperties = {
  marginTop: 12,
  width: "100%",
  padding: "11px",
  borderRadius: "var(--nl-radius-sm)",
  background: "transparent",
  color: "var(--nl-text-primary)",
  border: "1px solid var(--nl-border)",
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer",
  fontFamily: "inherit",
};

export default function Home() {
  const nav = useNavigate();
  // stale-while-revalidate: 마지막으로 본 값을 캐시에서 즉시 띄워 딜레이 0으로 그린다. useEffect가
  // 곧 최신값을 받아 갱신한다(한국↔미국 레이턴시를 사용자가 안 느끼게). 캐시 없으면 null(평소처럼).
  const [progress, setProgress] = useState<ProgressResponse | null>(() =>
    readCache<ProgressResponse>("progress"),
  );
  const [questData, setQuestData] = useState<CurrentQuestResponse | null>(() =>
    readCache<CurrentQuestResponse>("home_quest"),
  );
  const [pickup, setPickup] = useState<PickupCardData | null>(() =>
    readCache<PickupCardData>("home_pickup"),
  );
  // 다음 출시예정 축(털정리) '출시 알림 받기' 신청 완료 표시.
  const [notifiedAxis, setNotifiedAxis] = useState<string | null>(null);
  // ⑦ 픽업 확인(주문/배송) 시 XP 토스트(§8). 새 확인이면 xp_awarded>0.
  const [xpToast, setXpToast] = useState<{ xp: number; leveledUp: boolean; levelName: string } | null>(null);
  // BUG4: 배송확인은 '포인트 토스트 → 다음 화면 이동' 둘 다 해야 한다. 토스트가 끝난 뒤 이동할
  // 목적지(+state)를 담아두고 XpToast.onDone에서 실제 이동한다(토스트 없이 즉시 이동하면 포인트가 안 보임).
  const pendingNav = useRef<{ to: string; state?: unknown } | null>(null);

  function go(to: string, state?: unknown) {
    if (state) nav(to, { state });
    else nav(to);
  }

  function runPendingNav() {
    const dest = pendingNav.current;
    pendingNav.current = null;
    if (dest) go(dest.to, dest.state);
  }

  async function requestNotify(axis: string) {
    // F4.4 수요 신호 — 멱등(서버). 실패해도 신청완료로 표시(다음 방문에 재신청 가능).
    try {
      await postAxisNotify(axis as NotifiableAxis);
    } catch {
      /* non-blocking */
    }
    setNotifiedAxis(axis);
  }

  function refetchPickup() {
    getHomePickup()
      .then((r) => {
        setPickup(r.card);
        writeCache("home_pickup", r.card);
      })
      .catch(() => {
        /* 네트워크 실패 시 캐시된 카드 유지(화면 안 비움). */
      });
  }

  function onPickupResolved(res: ProductActionResponse) {
    // 배송확인(§6.2) → 포인트 토스트 후, '사용법 → 변화 기록(재촬영)'으로 잇는다.
    //  - 받은 제품 '그 축'의 퀘스트가 열려 있으면 /quest(거기 가이드가 사용법) → 완료/재촬영 시 전/후 기록.
    //  - 그 축 퀘스트가 없으면(이미 완료 등) 막다른 빈 퀘스트 대신 바로 /capture로 가서 전/후를 기록한다
    //    (checkAxis로 결과화면이 그 축 비포/애프터를 띄움 — #3).
    if (res.recorded === "delivery_confirmed") {
      const axis = pickup?.axis;
      const sameAxisQuestOpen = !!(quest?.axis && axis && quest.axis === axis);
      const dest: { to: string; state?: unknown } = sameAxisQuestOpen
        ? { to: "/quest" }
        : { to: "/capture", state: { checkAxis: axis } };
      if (res.xp_awarded > 0) {
        // 토스트를 띄우고, 끝나면(onDone) 목적지로 이동.
        pendingNav.current = dest;
        setXpToast({ xp: res.xp_awarded, leveledUp: res.leveled_up, levelName: res.level_name });
      } else {
        // 재확인 등 신규 XP가 없으면 토스트 없이 바로 이동.
        go(dest.to, dest.state);
      }
      return;
    }
    // 주문확인 등 → 홈에 머무르며 +XP 토스트 + 다음 단계 카드(배송 왔어?)로.
    if (res.xp_awarded > 0) {
      setXpToast({ xp: res.xp_awarded, leveledUp: res.leveled_up, levelName: res.level_name });
    }
    refetchPickup();
    getProgress().then(setProgress).catch(() => {}); // 레벨 뱃지 갱신
  }

  useEffect(() => {
    getProgress()
      .then((p) => {
        setProgress(p);
        writeCache("progress", p);
      })
      .catch(() => {});
    getCurrentQuest()
      .then((q) => {
        setQuestData(q);
        writeCache("home_quest", q);
      })
      .catch(() => {});
    refetchPickup();
  }, []);

  const quest = questData?.quest ?? null;
  // 완료(done)한 validated 축 — 열린 퀘스트가 없을 때 홈에 '✓ 완료'로 표시(눈썹 퀘스트와 대칭).
  const completedAxes = (questData?.locked_axes ?? []).filter((a) => a.completed);

  return (
    <div
      className="nl-stagger" // 헤더→헤드라인→CTA 시차 등장(앱 질감)
      style={{
        maxWidth: "var(--nl-app-max)",
        margin: "0 auto",
        padding: "8px var(--nl-screen-pad-x) 24px",
      }}
    >
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "10px 0 18px",
        }}
      >
        <Wordmark />
        {progress && <LevelBadge level={progress.level} xp={progress.total_xp} />}
      </header>

      {xpToast && (
        <XpToast
          xp={xpToast.xp}
          leveledUp={xpToast.leveledUp}
          levelName={xpToast.levelName}
          onDone={() => {
            setXpToast(null);
            runPendingNav(); // BUG4: 배송확인이면 토스트 종료 후 /quest로 이동
          }}
        />
      )}

      {/* 재방문 픽업 카드(§6.2, CP-9) — 홈 최상단. 응답 시 재조회로 다음 단계/소멸 + XP 토스트. */}
      {pickup && <PickupCard card={pickup} onResolved={onPickupResolved} />}

      {/* 레퍼런스 위계: 큰 헤드라인 + 아주 작은 보조 — 중간 크기 텍스트를 없앤다. */}
      <h1
        style={{
          fontSize: 26,
          fontWeight: 800,
          lineHeight: 1.3,
          letterSpacing: "-0.03em",
          margin: "6px 0 0",
        }}
      >
        복잡한 거 싫지?
        <br />
        사진 한 장이면 돼.
      </h1>

      <button type="button" className="nl-press" onClick={() => nav("/start")} style={ctaCard}>
        <span>
          <span style={{ display: "block", fontSize: 16, fontWeight: 700 }}>사진으로 분석 시작</span>
          <span style={{ display: "block", fontSize: 12, marginTop: 4, color: "rgba(26,18,6,0.72)" }}>
            약 1분 · 눈썹·피부 중 골라서
          </span>
        </span>
        {/* 진행 방향 어포던스 — 이모지 대신 미니멀 화살표(레퍼런스 톤). */}
        <svg
          aria-hidden
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ flexShrink: 0 }}
        >
          <path d="M5 12h14M13 6l6 6-6 6" />
        </svg>
      </button>

      {/* 사진 미저장 안내(#9/A5) — "얼굴 데이터가 남을까봐" 망설이는 사용자를 위해 결정 직전에 노출. */}
      <p
        style={{
          fontSize: 12,
          color: "var(--nl-text-muted)",
          lineHeight: 1.5,
          margin: "8px 0 0",
          textAlign: "center",
        }}
      >
        🔒 {copy.privacy.noStore}
      </p>

      {/* 오늘의 루틴 출첵 — 홈에서 바로 진입(매일 작은 인증, §6.2). */}
      <button type="button" onClick={() => nav("/routine")} style={ghostCta}>
        오늘의 루틴 출첵
      </button>

      {quest && (
        <div style={card}>
          <div style={{ fontSize: 11, fontWeight: 600, color: "var(--nl-accent)" }}>오늘의 퀘스트</div>
          <div style={{ fontSize: 15, fontWeight: 700, marginTop: 6 }}>{questTitle(quest.axis)}</div>
          <button type="button" onClick={() => nav("/quest")} style={ghostCta}>
            이어서 하기
          </button>
        </div>
      )}

      {/* 모든 validated 축(눈썹·피부) 완료 후: '✓ 완료' 표시 + 다음 영역 준비중 안내. */}
      {!quest && questData && (completedAxes.length > 0 || questData.next_locked) && (
        <div style={card}>
          <div style={{ fontSize: 11, fontWeight: 600, color: "var(--nl-accent)" }}>오늘의 퀘스트</div>
          {/* 완료한 영역 — 눈썹 퀘스트처럼 ✓ 완료로 표시(잠금 아님). */}
          {completedAxes.map((a) => (
            <div
              key={a.axis}
              style={{ fontSize: 14, fontWeight: 600, color: "var(--nl-ok)", marginTop: 6 }}
            >
              ✓ {copy.resultCommon.axisName[a.axis as "eyebrow" | "skin"] ?? a.display_name} · 완료
            </div>
          ))}
          {/* 다음 영역 안내. */}
          <div style={{ fontSize: 15, fontWeight: 700, marginTop: 10 }}>다음 퀘스트를 준비중이에요!</div>
          {questData.next_locked && (
            <>
              <div style={{ fontSize: 12, color: "var(--nl-text-muted)", marginTop: 4, lineHeight: 1.5 }}>
                다음은 {questData.next_locked.display_name}. 출시되면 제일 먼저 알려줄게.
              </div>
              {notifiedAxis === questData.next_locked.axis ? (
                <div style={{ ...ghostCta, textAlign: "center", color: "var(--nl-ok)", cursor: "default" }}>
                  알림 신청 완료 ✓
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => questData.next_locked && requestNotify(questData.next_locked.axis)}
                  style={ghostCta}
                >
                  출시 알림 받기
                </button>
              )}
            </>
          )}
        </div>
      )}

      {progress && progress.streak_days > 0 && (
        <div style={{ ...card, display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ fontSize: 22 }} aria-hidden>
            🔥
          </span>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>{progress.streak_days}일 연속 관리 중</div>
            <div style={{ fontSize: 12, color: "var(--nl-text-muted)" }}>꾸준함이 제일 빨라.</div>
          </div>
        </div>
      )}
    </div>
  );
}
