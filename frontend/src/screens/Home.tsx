// 홈 탭 — 시안 ② 메뉴 캐러셀. 인사 + 큰 버튼 1개씩 옆으로 스와이프(분석/퀘스트/피부타입/루틴).
// 피부타입 테스트 등 메뉴가 늘어도 세로 스택이 안 길어진다(가독성). 절대점수 비노출(M5).
// 데이터는 기존 백엔드 재사용(getProgress / getCurrentQuest).
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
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

// 홈 메뉴 캐러셀 카드 수(분석 / 퀘스트 / 피부타입 / 루틴) — 도트·인덱스 계산 공용.
const MENU_COUNT = 4;

// 퀘스트 카드 아이콘(깃발) — 열린 퀘스트/준비중 두 분기가 공유.
const questIcon = (
  <>
    <path d="M5.5 21V4" />
    <path d="M5.5 4h11.8l-2.6 4 2.6 4H5.5" />
  </>
);

// 캐러셀 메뉴 카드 — 올리브영 홈 배너처럼 화면을 채우는 풀블리드 히어로 카드(세로 4:5).
// 사진 에셋 대신 카드별 컬러 글로우 + 대형 라인 아이콘이 '이미지 영역'을 맡고(다크 무드 유지),
// 텍스트는 하단 중앙(키커/타이틀/서브). hero(분석 시작)만 골드 보더+글로우로 차등.
function MenuCard({
  kicker,
  title,
  sub,
  hero = false,
  tint = "var(--nl-accent)",
  icon,
  onClick,
}: {
  kicker: string;
  title: string;
  sub?: string;
  hero?: boolean;
  tint?: string; // 카드별 무드 색(글로우+아이콘+키커) — 팔레트 토큰만 사용
  icon: ReactNode; // 24x24 viewBox stroke 패스(대형 렌더)
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="nl-press"
      onClick={onClick}
      style={{
        position: "relative",
        display: "flex",
        flexDirection: "column",
        justifyContent: "flex-end",
        alignItems: "center",
        textAlign: "center",
        aspectRatio: "2 / 3", // 화면을 채우는 세로 히어로(올영 배너처럼 풀블리드 느낌)
        overflow: "hidden",
        padding: "22px 18px",
        borderRadius: "var(--nl-radius-lg)",
        border: hero ? "1px solid var(--nl-accent)" : "1px solid var(--nl-border)",
        background: "var(--nl-surface)",
        color: "var(--nl-text-primary)",
        boxShadow: hero ? "var(--nl-shadow-cta)" : undefined, // 골드 글로우는 히어로 한 장만
        cursor: "pointer",
        fontFamily: "inherit",
      }}
    >
      {/* '이미지 영역' — 상단 2/3을 채우는 무드 글로우 + 대형 아이콘. */}
      <span
        aria-hidden
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          paddingBottom: "34%", // 아이콘을 살짝 위로 — 하단은 텍스트 자리
          background: `radial-gradient(70% 55% at 50% 30%, color-mix(in srgb, ${tint} 16%, transparent), transparent)`,
        }}
      >
        <svg
          width="96"
          height="96"
          viewBox="0 0 24 24"
          fill="none"
          stroke={tint}
          strokeWidth={1.4}
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ opacity: 0.92 }}
        >
          {icon}
        </svg>
      </span>

      {/* 하단 텍스트 블록(올영 패턴: 중앙 정렬, 타이틀이 주인공). */}
      <span style={{ position: "relative", display: "block" }}>
        <span
          style={{
            display: "block",
            fontSize: 11,
            fontWeight: 700,
            letterSpacing: "0.14em",
            color: tint,
          }}
        >
          {kicker}
        </span>
        <span
          style={{
            display: "block",
            fontSize: 23,
            fontWeight: 800,
            lineHeight: 1.3,
            letterSpacing: "-0.02em",
            marginTop: 8,
          }}
        >
          {title}
        </span>
        {sub && (
          <span
            style={{
              display: "block",
              fontSize: 12.5,
              marginTop: 7,
              lineHeight: 1.55,
              color: "var(--nl-text-muted)",
            }}
          >
            {sub}
          </span>
        )}
      </span>
    </button>
  );
}

const card: CSSProperties = {
  marginTop: 12,
  padding: "var(--nl-card-pad)",
  borderRadius: "var(--nl-card-radius)",
  background: "var(--nl-surface)",
  border: "1px solid var(--nl-border)",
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
  // ⑦ 주문확인 시 XP 토스트(§8) — 홈에 머물며 +XP를 보여준다(배송확인은 토스트 없이 즉시 가이드로
  // 이동하므로 여기 토스트는 주문확인 경로 전용이다). 새 확인이면 xp_awarded>0.
  const [xpToast, setXpToast] = useState<{ xp: number; leveledUp: boolean; levelName: string } | null>(null);
  // 메뉴 캐러셀 — 현재 보이는 카드 인덱스(하단 도트 표시용). scroll-snap이 실제 스와이프를 담당.
  const trackRef = useRef<HTMLDivElement>(null);
  const [menuIdx, setMenuIdx] = useState(0);

  function onMenuScroll() {
    const el = trackRef.current;
    if (!el || el.scrollWidth === 0) return;
    const cardSpan = el.scrollWidth / MENU_COUNT; // 카드+간격 평균 폭
    setMenuIdx(Math.max(0, Math.min(MENU_COUNT - 1, Math.round(el.scrollLeft / cardSpan))));
  }

  function go(to: string, state?: unknown) {
    if (state) nav(to, { state });
    else nav(to);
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
    // 배송확인(§6.2): 딜레이(XP 토스트) 없이 '응, 왔어'를 누르면 즉시 제품 '사용법 가이드'로 보낸다 —
    // 눈썹 제품이면 눈썹 가이드, 피부 제품이면 피부 가이드(/guide/:axis). 가이드 화면의 '오늘 할
    // 관리로(재촬영)'로 이어가 전/후를 남긴다(#4). XP는 서버에서 이미 적립됐고(다음 진입에 뱃지 반영),
    // 토스트로 흐름을 막지 않는다(이전엔 토스트가 끝나야 이동해 딜레이로 느껴졌다).
    if (res.recorded === "delivery_confirmed") {
      const axis = pickup?.axis;
      // 축을 알면 그 축 사용법으로, 예외적으로 모르면 막다른 길 대신 바로 관리(재촬영)로.
      if (axis) go(`/guide/${axis}`);
      else go("/capture");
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
          onDone={() => setXpToast(null)}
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

      {/* ── 메뉴 캐러셀: 한 화면에 큰 버튼 하나, 옆으로 스와이프(분석/퀘스트/피부타입/루틴).
          음수 마진 + 패딩으로 화면 가장자리까지 흘리고(scroll bleed) 다음 카드를 살짝 보여준다. */}
      <div
        ref={trackRef}
        className="nl-carousel"
        onScroll={onMenuScroll}
        aria-label="홈 메뉴"
        style={{
          margin: "20px calc(var(--nl-screen-pad-x) * -1) 0",
          padding: "4px var(--nl-screen-pad-x) 8px",
          scrollPaddingLeft: "var(--nl-screen-pad-x)",
        }}
      >
        {/* ① 분석 시작 — 유일한 골드 히어로. */}
        <MenuCard
          hero
          kicker="START"
          title="사진으로 분석 시작"
          sub="약 1분 · 눈썹·피부 중 골라서"
          icon={
            <>
              <path d="M4 8h3.2L9 5.5h6L16.8 8H20a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1z" />
              <circle cx="12" cy="13.5" r="3.6" />
            </>
          }
          onClick={() => nav("/start")}
        />

        {/* ② 오늘의 퀘스트 — 열린 퀘스트가 없으면 완료 표시 + 다음 축 알림 신청으로 동작. */}
        {quest ? (
          <MenuCard
            kicker="오늘의 퀘스트"
            title={questTitle(quest.axis)}
            sub="이어서 하면 비포/애프터가 쌓여"
            tint="var(--nl-band-amber)"
            icon={questIcon}
            onClick={() => nav("/quest")}
          />
        ) : (
          <MenuCard
            kicker="오늘의 퀘스트"
            tint="var(--nl-band-amber)"
            icon={questIcon}
            title={
              questData?.next_locked ? "다음 퀘스트 준비중" : "오늘의 관리 이어가기"
            }
            sub={
              questData
                ? [
                    ...completedAxes.map(
                      (a) =>
                        `✓ ${copy.resultCommon.axisName[a.axis as "eyebrow" | "skin"] ?? a.display_name} 완료`,
                    ),
                    questData.next_locked
                      ? notifiedAxis === questData.next_locked.axis
                        ? "알림 신청 완료 ✓"
                        : `다음은 ${questData.next_locked.display_name} — 눌러서 출시 알림 받기`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : "기록 탭에서 진행 상황 보기"
            }
            onClick={() => {
              // 다음 축이 잠겨 있으면 탭 = 출시 알림 신청(F4.4 수요 신호), 아니면 기록 탭으로.
              if (questData?.next_locked && notifiedAxis !== questData.next_locked.axis) {
                requestNotify(questData.next_locked.axis);
              } else if (!questData?.next_locked) {
                nav("/progress");
              }
            }}
          />
        )}

        {/* ③ 피부타입 테스트(핸드오프 PART B) — 사진 없이 3문항. '진단' 표현 금지(#8) → '테스트'. */}
        <MenuCard
          kicker="피부타입"
          title="30초 피부타입 테스트"
          sub="사진 없이 3문항 · 내 타입에 맞는 추천까지"
          tint="var(--nl-ok)"
          icon={<path d="M12 3.5s5.8 6.6 5.8 10.6a5.8 5.8 0 11-11.6 0C6.2 10.1 12 3.5 12 3.5z" />}
          onClick={() => nav("/skin-type")}
        />

        {/* ④ 루틴 출첵 — 매일 작은 인증(§6.2). */}
        <MenuCard
          kicker="데일리"
          title="오늘의 루틴 출첵"
          sub="하루 한 번, 가볍게 XP 적립"
          tint="var(--nl-text-secondary)"
          icon={
            <>
              <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
              <path d="M8 3v4M16 3v4M3.5 10h17M8.8 14.6l2.3 2.3 4.4-4.4" />
            </>
          }
          onClick={() => nav("/routine")}
        />
      </div>

      {/* 캐러셀 위치 도트 — 현재 카드 표시(골드), 나머지는 보더 톤. */}
      <div
        aria-hidden
        style={{ display: "flex", justifyContent: "center", gap: 6, marginTop: 10 }}
      >
        {Array.from({ length: MENU_COUNT }, (_, i) => (
          <span
            key={i}
            style={{
              width: i === menuIdx ? 16 : 6,
              height: 6,
              borderRadius: 99,
              background: i === menuIdx ? "var(--nl-accent)" : "var(--nl-border-strong)",
              transition: "all 0.25s var(--nl-ease)",
            }}
          />
        ))}
      </div>

      {/* 사진 미저장 안내(#9/A5) — "얼굴 데이터가 남을까봐" 망설이는 사용자를 위해 결정 직전에 노출. */}
      <p
        style={{
          fontSize: 12,
          color: "var(--nl-text-muted)",
          lineHeight: 1.5,
          margin: "10px 0 0",
          textAlign: "center",
        }}
      >
        🔒 {copy.privacy.noStore}
      </p>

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
