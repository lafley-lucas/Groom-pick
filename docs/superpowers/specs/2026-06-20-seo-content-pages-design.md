# SEO 콘텐츠 랜딩 페이지 (P2 v1) — 설계

- 날짜: 2026-06-20
- 범위: 앱과 분리된 정적 콘텐츠 HTML 3페이지(`/learn/*`) — 빌드 타임 생성. 새 무거운 의존성 0.
- 결정 출처: Phase1 후속 발전방향 #4(AI Overview/검색 깊이) + 본 브레인스토밍. v1 = **가벼운 검증 3페이지**.
- 구현+커밋까지. prod 배포는 사용자 확인 후.

## 배경 / 동기

검색·AI Overview 인용의 99.5%가 오가닉 top-10에서 나오는데, 우리 앱은 JS 셸이라 크롤러가 볼
본문이 거의 없다(최대 병목). 정보성 검색("남자 피부타입 테스트", "바우만 16타입", "지성 남자
스킨케어")을 잡을 **크롤 가능한 콘텐츠 페이지**가 필요하다. 이 페이지가 검색·광고 유입을 받아
앱(`/skin-analysis`·`/start`)으로 보내는 **새 입구**가 된다(브랜드 검색 홈 직행 퍼널은 불변 —
카니발라이제이션 없음. 검색어별로 다른 페이지가 뜨고, 브랜드 검색은 홈이 1순위).

## 핵심 접근 — 앱과 분리된 정적 콘텐츠 레이어

앱(SPA)은 그대로. 콘텐츠 3페이지는 **빌드 타임에 생성하는 독립 정적 HTML**(런타임·하이드레이션
없음). 앱은 mediapipe/카메라/auth 등 브라우저 전용 코드라 전체 SSG는 위험·과함. 콘텐츠는 런타임이
필요 없어 순수 정적 HTML이 크롤러·AI에 최적이고 가장 가볍다(puppeteer/chromium 없음, 새 deps 0).

## 구조 / 컴포넌트

- `frontend/src/content/pages.ts` — 콘텐츠 3개를 **구조화 데이터**로:
  `{ slug, title, description, h1, intro, sections: [{heading, body, bullets?}], faq: [{q,a}],
     howto?: [{name, text}], cta: {label, href}, related: [{slug, label}] }`.
- `frontend/src/content/renderContentPage.ts` — **순수 함수** `renderContentPage(page, opts) -> string`:
  데이터 → 완성 HTML 문자열. 의존성 0, 단위테스트 쉬움. 포함:
  - `<head>`: per-page `<title>`, meta description, `canonical`(`https://groompick.vercel.app/learn/<slug>`),
    OG(title/description/url/image=icon-512), `theme-color`, favicon.ico, robots index,follow, Pretendard 폰트 link.
  - **자체 내장 `<style>`**: 웜 크림 테마 미니 CSS(--nl-* 토큰 값 직접 인라인: bg #F4EDE2, text #2E2418,
    accent #8F6A35; max-width 720, 본문 타이포·리스트·표·CTA 버튼). 해시 asset 의존 0(자기완결).
  - **시맨틱 본문**: `<h1>` → intro → `<section><h2>`+본문+`<ul>`/`<table>` → FAQ(`<h2>자주 묻는 질문` + dl/details)
    → 관련 글 링크 → **상단·하단 CTA `<a>`**(앱으로). AI Overview 인용 형태(리스트/표/Q&A).
  - **JSON-LD**: `FAQPage`(모든 페이지, 가시 FAQ와 1:1) + `HowTo`(루틴 페이지, 가시 단계와 1:1) +
    `BreadcrumbList`. 가짜 스키마 금지(가시 콘텐츠와 일치).
  - **GA**: `VITE_GA_ID` 있으면 gtag.js 스니펫 인라인 → 이 페이지 `page_view` + CTA `onclick`이
    `learn_cta_click`({page: slug, target}) 발화. 없으면(dev) 생략(no-op). CSP는 기존 vercel.json이
    googletagmanager/google-analytics 허용하므로 변경 불요.
- `frontend/vite-plugin-content.ts` — Vite 플러그인, `writeBundle` 훅:
  1. 각 page → `dist/learn/<slug>/index.html` 쓰기(clean URL).
  2. `dist/sitemap.xml` 읽어 `/learn/<slug>` `<url>` 3개를 `</urlset>` 앞에 삽입 후 저장.
  - GA ID는 `loadEnv`로 빌드 시점 주입. `vite.config.ts` `plugins`에 등록.

## 라우팅 / URL

- `/guide/`는 앱 라우트(GuideView) 충돌 → **`/learn/<slug>`** 네임스페이스.
  - `/learn/baumann-skin-types` — "바우만 16타입이란? 남자 피부 유형 완전 정리"
  - `/learn/mens-skin-type-test` — "남자 피부타입 테스트 — 지성·건성·복합성·민감"
  - `/learn/mens-skincare-routine` — "남자 피부타입별 스킨케어 루틴"
- Vercel은 **정적 파일을 rewrite보다 먼저 서빙** → `dist/learn/<slug>/index.html`가 SPA 폴백보다 우선.
  안전하게 `vercel.json` rewrite 음수 룩어헤드에 `learn/`도 추가(`/((?!_vercel/|learn/).*)`).
- 앱 노출: **(A) 순수 검색/광고 입구**(앱 UI 미노출) — 사용자 선택. 앱 UX 변화 0. (앱→콘텐츠 링크 없음.)
- CTA: 각 페이지 → `/skin-analysis?from=learn-<slug>`(정밀 리포트, 카메라 부담 없는 무사진 경로 =
  차가운 검색 유저 전환 유리) + 하단 보조 링크 `/start`. 나머지 2개 콘텐츠로 내부링크.

## 콘텐츠 작성

Claude가 **한국어 초안**(해요체, 마케팅 톤은 index.html처럼 "진단" 허용하되 의학적 질환 진단 주장
금지, 효능 단정 0, 신호등/빨강 무관). 리스트·표·FAQ 구조로 AI Overview 인용 형태. 우리 바우만
16타입·루틴이라는 **1차 데이터**(non-commodity). 작성 후 mj 검수.

## 전환 측정 (사용자 요청)

`/learn` page_view(분모) + `learn_cta_click`(분자) GA 이벤트 → 랜딩→앱 CTA 전환율. + CTA의
`?from=learn-<slug>`로 앱쪽 유입 세그먼트. 가정("새 입구라 카니발 없음")을 데이터로 검증.

## 데이터 흐름 / 프라이버시

정적 콘텐츠라 PII 없음. GA params는 slug/target 코드만(A5). 이미지·자유텍스트 0.

## 에러 / 엣지

- `VITE_GA_ID` 없으면 GA 스니펫 생략(빌드는 정상). 
- sitemap.xml이 dist에 없으면(이론상) 플러그인은 새로 생성(graceful).
- 슬러그 충돌/중복은 pages.ts 단일 출처라 빌드 시 검출(중복 slug면 명시 에러).

## 테스트

- `renderContentPage.test.ts`(vitest, 순수): 출력에 `<h1>`·`<title>`·canonical(정확 URL)·FAQPage JSON-LD·
  CTA href(`/skin-analysis?from=learn-…`)·관련링크 포함; 섹션/FAQ 개수 매칭; HowTo는 루틴 페이지만.
- `pages.ts` 무결성 테스트: slug 유니크, 필수 필드 존재, FAQ ≥3.
- 빌드 후 검증: `dist/learn/<slug>/index.html` 3개 존재 + 본문 텍스트 포함 + sitemap에 URL 3개.
- 기존 스위트 전체 통과.

## 비범위 (YAGNI)

16타입 개별 페이지(대규모), 블로그/CMS, 앱 내 콘텐츠 허브 UI, 앱→콘텐츠 링크, 네이버 서치어드바이저,
이미지 일러스트(텍스트 우선). 추후 효과 확인되면 확장.
