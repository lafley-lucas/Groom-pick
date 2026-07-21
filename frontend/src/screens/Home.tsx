// 홈 탭 — 옆으로 스와이프하는 메뉴 캐러셀(3페이지). 1페이지: 분석 2종(통합·정밀)을 세로로 두 장
// 한 화면에. 2페이지: 오늘의 퀘스트. 3페이지: 루틴 출첵. 하단 도트로 위치 표시. 절대점수 비노출(M5).
// 데이터는 기존 백엔드 재사용(getProgress / getCurrentQuest).
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { usePageMeta } from "../seo";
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
import { PHOTO_ENABLED } from "../config/photo";

function LevelBadge({ level, xp }: { level: number; xp: number }) {
  return (
    <div
      style={{
        fontSize: 11,
        fontWeight: 600,
        color: "var(--nl-accent)",
        background: "var(--nl-accent-soft)",
        padding: "5px 10px",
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

// 캐러셀 페이지 수 — 도트·인덱스 계산 공용. ①분석 2종(통합·정밀, 한 페이지에 세로 두 장) ②퀘스트 ③루틴.
const MENU_COUNT = 3;

// 캐러셀 메뉴 카드 — 올리브영 홈 배너처럼 화면을 채우는 풀블리드 사진 히어로(세로 2:3).
// 사진(셀프호스팅 /home/*.jpg, Unsplash 라이선스: 상업 사용 무료·출처표기 불요)이 카드를 가득
// 채우고, 하단 스크림 위에 텍스트(키커/타이틀/서브)를 올려 가독성을 지킨다.
// tone="light"(웜 화보 사진)는 크림 그라데이션 + 에스프레소 텍스트, tone="dark"(어두운 사진)는
// 웜 다크 스크림 + 크림 텍스트. 보더 없이 소프트 섀도로 띄운다(라이트 리프레시 — 구분선 제거).
// hero(분석 시작)만 브론즈 글로우로 차등. 사진이 없으면 아이콘 글로우 폴백.
function MenuCard({
  kicker,
  title,
  sub,
  hero = false,
  tone = "light",
  tint = "var(--nl-accent)",
  icon,
  image,
  eager = false,
  fill = false,
  onClick,
}: {
  kicker: string;
  title: string;
  sub?: string;
  hero?: boolean;
  tone?: "light" | "dark"; // 사진 밝기에 맞춘 스크림/텍스트 처리
  tint?: string; // 카드별 무드 색(키커+폴백 글로우) — 팔레트 토큰만 사용
  icon?: ReactNode; // 사진 없을 때의 폴백(24x24 viewBox stroke 패스, 대형 렌더)
  image?: string; // 풀블리드 배경 사진 경로(public/) — 2:3 크롭 권장
  eager?: boolean; // 첫 카드만 즉시 로드(나머지는 lazy)
  // true면 부모(세로 컬럼)의 높이를 flex로 채운다(2:3 비율 대신). 캐러셀 1페이지에 두 장 스택 시 사용.
  fill?: boolean;
  onClick: () => void;
}) {
  const light = tone === "light";
  // 밝은 사진: 아래로 갈수록 짙어지는 크림 베일(화보 위 잡지 캡션 느낌).
  // 어두운 사진: 웜 에스프레소 스크림(이전 네이비 스크림의 온도만 교정).
  const scrim = light
    ? "linear-gradient(180deg, rgba(253,248,240,0) 40%, rgba(253,248,240,0.42) 64%, rgba(253,248,240,0.94) 100%)"
    : "linear-gradient(180deg, rgba(32,22,12,0.14) 0%, rgba(32,22,12,0.02) 32%, rgba(32,22,12,0.28) 62%, rgba(32,22,12,0.88) 100%)";
  const titleColor = light ? "var(--nl-text-primary)" : "#FBF6ED";
  const subColor = light ? "rgba(62,48,30,0.78)" : "rgba(251,246,237,0.80)";
  // 어두운 사진 위 키커는 tint 대신 밝은 골드 워시 — 스크림 위에서도 또렷하게.
  const kickerColor = light ? tint : "var(--nl-accent-soft)";
  const textGlow = image
    ? light
      ? "0 1px 12px rgba(253,248,240,0.9)" // 크림 헤일로 — 사진 디테일 위에서 글자를 살짝 분리
      : "0 1px 10px rgba(20,13,6,0.5)"
    : undefined;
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
        // 기본: 세로 히어로(2:3). fill: 부모 컬럼 높이를 flex로 채운다(캐러셀 1페이지 2장 스택).
        aspectRatio: fill ? undefined : "2 / 3",
        flex: fill ? 1 : undefined,
        minHeight: fill ? 0 : undefined,
        width: fill ? "100%" : undefined,
        overflow: "hidden",
        padding: fill ? "16px 18px" : "22px 18px",
        borderRadius: "var(--nl-radius-lg)",
        border: "none",
        background: "var(--nl-surface)",
        color: "var(--nl-text-primary)",
        // 보더 대신 그림자 위계 — 브론즈 글로우는 히어로 한 장만, 나머지는 소프트 카드 섀도.
        boxShadow: hero ? "var(--nl-shadow-cta)" : "var(--nl-shadow-card)",
        cursor: "pointer",
        fontFamily: "inherit",
      }}
    >
      {/* '이미지 영역' — 풀블리드 사진(+하단 스크림) 또는 아이콘 글로우 폴백. */}
      {image ? (
        <>
          <img
            src={image}
            alt="" // 장식 이미지 — 의미는 텍스트가 전달
            loading={eager ? "eager" : "lazy"}
            decoding="async"
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
            }}
          />
          {/* 스크림: 텍스트 가독성 베일 — 사진 톤(tone)에 맞춰 크림/에스프레소. */}
          <span
            aria-hidden
            style={{
              position: "absolute",
              inset: 0,
              background: scrim,
            }}
          />
        </>
      ) : (
        <span
          aria-hidden
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            paddingBottom: "34%",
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
      )}

      {/* 하단 텍스트 블록(올영 패턴: 중앙 정렬, 타이틀이 주인공). 색은 tone이 결정. */}
      <span style={{ position: "relative", display: "block" }}>
        <span
          style={{
            display: "block",
            fontSize: 11,
            fontWeight: 700,
            letterSpacing: "0.14em",
            color: kickerColor,
            textShadow: textGlow,
          }}
        >
          {kicker}
        </span>
        <span
          style={{
            display: "block",
            fontSize: fill ? 20 : 23,
            fontWeight: 800,
            lineHeight: 1.3,
            letterSpacing: "-0.02em",
            marginTop: fill ? 4 : 8,
            color: titleColor,
            textShadow: textGlow,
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
              color: image ? subColor : "var(--nl-text-muted)",
              textShadow: textGlow,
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
  boxShadow: "var(--nl-shadow-card)", // 라이트 리프레시 — 보더 대신 소프트 섀도
};

export default function Home() {
  usePageMeta(
    PHOTO_ENABLED
      ? "그룸픽(groompick) - 사진 한장으로 시작하는 관리"
      : "그룸픽(groompick) - 설문 1분으로 시작하는 피부 관리",
  );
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
  // 메뉴 캐러셀 — 현재 보이는 페이지 인덱스(하단 도트). scroll-snap이 실제 스와이프를 담당.
  const trackRef = useRef<HTMLDivElement>(null);
  const [menuIdx, setMenuIdx] = useState(0);

  function onMenuScroll() {
    const el = trackRef.current;
    if (!el || el.scrollWidth === 0) return;
    const cardSpan = el.scrollWidth / MENU_COUNT; // 페이지+간격 평균 폭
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
      // 축을 알면 그 축 사용법으로, 예외적으로 모르면 막다른 길 대신 관리 흐름으로
      // (사진 on: 재촬영 / off: 루틴 — F-6 게이트).
      if (axis) go(`/guide/${axis}`);
      else go(PHOTO_ENABLED ? "/capture" : "/routine");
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
        {PHOTO_ENABLED ? (
          <>
            복잡한 과정 없이
            <br />
            사진 한 장이면 끝.
          </>
        ) : (
          <>
            복잡한 과정 없이
            <br />
            설문 1분이면 끝.
          </>
        )}
      </h1>

      {/* ── 메뉴 캐러셀(옆으로 스와이프, 3페이지). 음수 마진+패딩으로 가장자리까지 흘려 다음 페이지 peek. */}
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
        {/* 1페이지 — 분석 2종(통합·정밀)을 세로로 두 장(둘 다 한 화면에 보여 바로 선택).
            fill로 페이지 높이를 반씩 채워 2·3페이지 카드 높이에 맞춘다(빈 공간 없이). */}
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {/* ① 히어로 — 사진 on: 통합 분석(→/start) / off: 피부 타입 테스트 단일 진입(→/test, §B-1). */}
          <MenuCard
            hero
            fill
            kicker="START"
            title={PHOTO_ENABLED ? "설문 + 사진 통합 분석" : "피부 타입 테스트"}
            sub={
              PHOTO_ENABLED
                ? "약 2분 · 설문으로 더 정확하게, 눈썹·피부 한 번에"
                : "간단 12문항 1분 · 내 타입과 맞춤 루틴까지"
            }
            image="/home/card-start.jpg"
            eager
            onClick={() => nav(PHOTO_ENABLED ? "/start" : "/test")}
          />
          {/* ② 정밀 리포트 — 64문항 바우만 16타입, 무사진. '가장 정확한' 고신뢰 설문. */}
          <MenuCard
            fill
            kicker="가장 정확한"
            title={PHOTO_ENABLED ? "피부타입 정밀 분석" : "정밀 리포트 · 64문항"}
            sub="사진 없이 64문항 · 신뢰도 높은 바우만 16타입"
            tint="var(--nl-band-teal)"
            image="/home/card-skin.jpg"
            eager
            onClick={() => nav(PHOTO_ENABLED ? "/skin-analysis" : "/test/precision")}
          />
        </div>

        {/* 2페이지 — 오늘의 퀘스트. 타이틀 고정(메뉴 위계), 구체 퀘스트는 보조줄. 열린 퀘스트 없으면
            완료 표시 + 다음 축 알림 신청으로 동작. */}
        {quest ? (
          <MenuCard
            kicker="QUEST"
            title="오늘의 퀘스트"
            sub={questTitle(quest.axis)}
            tint="var(--nl-band-amber)"
            image="/home/card-quest.jpg"
            onClick={() => nav("/quest")}
          />
        ) : (
          <MenuCard
            kicker="QUEST"
            title="오늘의 퀘스트"
            tint="var(--nl-band-amber)"
            image="/home/card-quest.jpg"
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

        {/* 3페이지 — 루틴 출첵. 매일 작은 인증(§6.2). 사진이 어두운 웜톤(사우나) → tone="dark". */}
        <MenuCard
          kicker="데일리"
          title="오늘의 루틴 출첵"
          sub="하루 한 번, 가볍게 XP 적립"
          tone="dark"
          tint="var(--nl-text-secondary)"
          image="/home/card-routine.jpg"
          onClick={() => nav("/routine")}
        />
      </div>

      {/* 캐러셀 위치 도트 — 현재 페이지(골드), 나머지는 보더 톤. */}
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

      {/* 사진 미저장 안내(#9/A5) — 사진을 안 찍는 동안(CP-1)은 노출하지 않는다(F-6). */}
      {PHOTO_ENABLED && (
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
      )}

      {progress && progress.streak_days > 0 && (
        <div style={{ ...card, display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ fontSize: 22 }} aria-hidden>
            🔥
          </span>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>{progress.streak_days}일 연속 관리 중</div>
            <div style={{ fontSize: 12, color: "var(--nl-text-muted)" }}>꾸준함이 가장 빨라요.</div>
          </div>
        </div>
      )}
    </div>
  );
}
