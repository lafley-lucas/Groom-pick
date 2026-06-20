# SEO 콘텐츠 랜딩 페이지 (P2 v1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 앱과 분리된 정적 콘텐츠 3페이지(`/learn/<slug>`)를 빌드타임에 생성 — 정보성 검색·AI Overview 유입을 받아 앱으로 보내는 입구.

**Architecture:** 콘텐츠를 구조화 데이터(`content/pages.ts`)로 두고, 순수 함수(`renderContentPage.ts`)가 자기완결 HTML 문자열로 렌더, Vite `writeBundle` 플러그인이 `dist/learn/<slug>/index.html`로 출력하고 sitemap에 등록. 앱 SPA는 불변. 새 런타임 의존성 0.

**Tech Stack:** Vite 5 plugin (Node fs) / TypeScript 순수 함수 / Vitest. React 미사용(정적 HTML 문자열).

## Global Constraints

- 새 무거운 의존성 0 (puppeteer/chromium/SSG 프레임워크 금지). react-dom/server도 미사용 — 순수 문자열.
- 카피: 해요체. 마케팅 맥락 "진단" 허용(index.html과 동일)하되 **의학적 질환 진단 주장·효능 단정 금지**.
- 모든 출력 HTML은 자기완결(해시 asset 의존 0): 인라인 `<style>` + 절대경로 정적자산(`/favicon.ico`, `/icon-512.png`).
- canonical/OG URL 베이스 = `https://groompick.vercel.app`. 콘텐츠 URL = `<base>/learn/<slug>`.
- GA params는 코드만(slug/target). 이미지·PII·자유텍스트 0 (A5).
- 앱→콘텐츠 링크 없음(순수 검색/광고 입구). 콘텐츠→앱 CTA = `/skin-analysis?from=learn-<slug>`.

참조 spec: `docs/superpowers/specs/2026-06-20-seo-content-pages-design.md`

## File Structure

- `frontend/src/content/pages.ts` (생성) — `ContentPage` 타입 + `CONTENT_PAGES`(3개) + `SITE` 상수.
- `frontend/src/content/pages.test.ts` (생성) — 데이터 무결성.
- `frontend/src/content/renderContentPage.ts` (생성) — 순수 렌더 함수.
- `frontend/src/content/renderContentPage.test.ts` (생성) — 렌더 출력 검증.
- `frontend/vite-plugin-content.ts` (생성) — writeBundle 훅(HTML 쓰기 + sitemap 주입).
- `frontend/vite.config.ts` (수정) — 함수형 config + loadEnv + 플러그인 등록.
- `frontend/vercel.json` (수정) — rewrite 음수 룩어헤드에 `learn/` 추가.

---

## Task 1: 콘텐츠 데이터 모듈 (pages.ts)

**Files:**
- Create: `frontend/src/content/pages.ts`
- Test: `frontend/src/content/pages.test.ts`

**Interfaces:**
- Produces: `interface ContentPage`, `const CONTENT_PAGES: ContentPage[]`, `const SITE: string`. 후속 태스크(renderContentPage, 플러그인)가 import.

- [ ] **Step 1: 무결성 테스트 작성**

`frontend/src/content/pages.test.ts`:

```typescript
/** 콘텐츠 데이터 무결성 — slug 유니크·필수필드·FAQ 최소수·CTA 경로. */
import { describe, it, expect } from "vitest";
import { CONTENT_PAGES, SITE } from "./pages";

describe("CONTENT_PAGES", () => {
  it("3페이지, slug 유니크하고 kebab-case", () => {
    expect(CONTENT_PAGES).toHaveLength(3);
    const slugs = CONTENT_PAGES.map((p) => p.slug);
    expect(new Set(slugs).size).toBe(3);
    for (const s of slugs) expect(s).toMatch(/^[a-z0-9-]+$/);
  });

  it("필수 필드 + 최소 분량(섹션≥3, FAQ≥3, 관련링크≥1)", () => {
    for (const p of CONTENT_PAGES) {
      expect(p.title.length).toBeGreaterThan(5);
      expect(p.description.length).toBeGreaterThan(20);
      expect(p.h1.length).toBeGreaterThan(3);
      expect(p.intro.length).toBeGreaterThan(20);
      expect(p.sections.length).toBeGreaterThanOrEqual(3);
      expect(p.faq.length).toBeGreaterThanOrEqual(3);
      expect(p.related.length).toBeGreaterThanOrEqual(1);
      expect(p.cta.href.startsWith("/")).toBe(true);
    }
  });

  it("관련링크 slug는 실재하는 다른 페이지를 가리킨다", () => {
    const slugs = new Set(CONTENT_PAGES.map((p) => p.slug));
    for (const p of CONTENT_PAGES) {
      for (const r of p.related) {
        expect(slugs.has(r.slug)).toBe(true);
        expect(r.slug).not.toBe(p.slug);
      }
    }
  });

  it("SITE는 새 도메인 절대 URL", () => {
    expect(SITE).toBe("https://groompick.vercel.app");
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `cd frontend && npx vitest run src/content/pages.test.ts`
Expected: FAIL — cannot resolve `./pages`.

- [ ] **Step 3: 데이터 모듈 작성**

`frontend/src/content/pages.ts`:

```typescript
// SEO 콘텐츠 랜딩(2026-06-20 spec) 단일 출처. 앱과 분리된 정적 /learn/<slug> 페이지의 데이터.
// 카피: 해요체, 의학적 질환 진단·효능 단정 금지. 우리 바우만 16타입·루틴이라는 1차 데이터.
export const SITE = "https://groompick.vercel.app";

export interface ContentSection {
  heading: string;
  body: string;
  bullets?: string[];
}
export interface ContentFaq {
  q: string;
  a: string;
}
export interface HowToStep {
  name: string;
  text: string;
}
export interface ContentPage {
  slug: string;
  title: string; // <title> + og:title
  description: string; // meta description + og:description
  h1: string;
  intro: string;
  sections: ContentSection[];
  faq: ContentFaq[];
  howto?: { name: string; steps: HowToStep[] };
  cta: { label: string; href: string }; // href는 경로만 — render가 ?from=learn-<slug> 부착
  related: { slug: string; label: string }[];
}

export const CONTENT_PAGES: ContentPage[] = [
  {
    slug: "baumann-skin-types",
    title: "바우만 16타입이란? 남자 피부 유형 완전 정리 | 그룸픽",
    description:
      "바우만 피부유형은 유분·민감·색소·노화 4개 축으로 피부를 16가지로 나눠요. 남자 피부 기준으로 각 축과 16타입을 쉽게 정리했어요.",
    h1: "바우만 16타입이란? 남자 피부 유형 한눈에 정리",
    intro:
      "바우만 피부유형(Baumann Skin Type)은 피부를 네 개의 축으로 보고 16가지로 나누는 분류예요. '지성/건성'만 따지는 것보다 훨씬 정밀해서, 같은 지성이라도 민감한지·색소가 잘 남는지까지 구분해요. 남자 피부 기준으로 각 축이 무슨 뜻인지 정리했어요.",
    sections: [
      {
        heading: "4개의 축으로 읽어요",
        body: "바우만 타입은 아래 네 글자의 조합이에요. 각 축에서 한쪽을 골라 'OSPW'처럼 네 글자가 돼요.",
        bullets: [
          "유분 — O(지성, oily) vs D(건성, dry)",
          "민감 — S(민감, sensitive) vs R(저항, resistant)",
          "색소 — P(색소 잘 남음, pigmented) vs N(잘 안 남음, non-pigmented)",
          "노화 — W(주름 경향, wrinkle) vs T(탱탱, tight)",
        ],
      },
      {
        heading: "유분 축 (O/D) — 가장 기본",
        body: "세안 후 30분 두었을 때 전체적으로 번들거리면 O(지성), 당기고 푸석하면 D(건성)에 가까워요. T존만 기름지고 볼은 당기면 '복합성'으로, 남자에게 가장 흔한 편이에요.",
      },
      {
        heading: "민감 축 (S/R) — 남자 면도가 변수",
        body: "면도 후 화끈거리거나 붉어지고, 새 제품에 쉽게 따가우면 S(민감)에 가까워요. 웬만한 자극에 멀쩡하면 R(저항). 면도를 자주 하는 남자 피부는 민감 쪽으로 기우는 경우가 많아요.",
      },
      {
        heading: "색소(P/N)·노화(W/T) 축",
        body: "여드름·상처 자국이 거뭇하게 오래 남으면 P, 금방 옅어지면 N이에요. 자외선을 많이 받고 나이대가 올라갈수록 W(주름 경향) 쪽이고, 관리·차단이 잘 되어 있으면 T에 가까워요.",
      },
      {
        heading: "16타입은 이렇게 조합돼요",
        body: "네 축에서 한 글자씩 골라 16가지(2×2×2×2)가 나와요. 예를 들어 OSPW는 '지성·민감·색소·주름 경향', DRNT는 '건성·저항·비색소·탱탱'이에요. 내 조합을 알면 클렌저 제형부터 선크림 선택까지 기준이 잡혀요.",
      },
    ],
    faq: [
      {
        q: "바우만 타입은 어떻게 정하나요?",
        a: "유분·민감·색소·노화 네 축을 각각 자가 설문으로 체크해 조합해요. 그룸픽은 64문항 정밀 설문으로 네 축 점수를 매겨 16타입 중 하나로 알려드려요.",
      },
      {
        q: "남자도 바우만 타입이 의미가 있나요?",
        a: "네. 특히 면도로 인한 민감(S/R) 축과 유분(O/D) 축이 남자 피부에서 갈리는 폭이 커서, 타입을 알면 클렌저·보습 제형 선택이 훨씬 쉬워져요.",
      },
      {
        q: "타입은 평생 그대로인가요?",
        a: "계절·나이·생활습관(자외선·면도)에 따라 일부 축은 변할 수 있어요. 특히 노화·색소 축은 관리에 따라 달라지니, 가끔 다시 체크해보는 걸 추천해요.",
      },
      {
        q: "지성인데 속은 당겨요. 무슨 타입인가요?",
        a: "겉은 번들거리는데 속이 당기는 '수분부족 지성'은 복합성으로 보는 게 안전해요. 오일을 과하게 걷어내는 제품 대신 약산성·순한 클렌저가 더 잘 맞아요.",
      },
    ],
    cta: { label: "64문항으로 내 16타입 정밀 분석하기", href: "/skin-analysis" },
    related: [
      { slug: "mens-skin-type-test", label: "남자 피부타입 테스트 (지성·건성·복합성)" },
      { slug: "mens-skincare-routine", label: "피부타입별 스킨케어 루틴" },
    ],
  },
  {
    slug: "mens-skin-type-test",
    title: "남자 피부타입 테스트 — 지성·건성·복합성·민감 자가체크 | 그룸픽",
    description:
      "세안 후 30분이면 알 수 있어요. 지성·건성·복합성·민감 남자 피부타입을 집에서 자가체크하는 법과 타입별 특징을 정리했어요. 무료.",
    h1: "남자 피부타입 테스트 — 집에서 30초 자가체크",
    intro:
      "내 피부가 지성인지 건성인지조차 헷갈리면 화장품 고르기가 매번 도박이에요. 세안 후 30분만 관찰하면 큰 갈래는 잡혀요. 네 가지 타입의 특징과 집에서 체크하는 법을 정리했어요.",
    sections: [
      {
        heading: "집에서 체크하는 법",
        body: "아침에 세안하고 아무것도 안 바른 채 30분 둔 뒤 얼굴을 봐요. 이때의 느낌이 가장 정직한 신호예요.",
        bullets: [
          "전체가 번들거림 → 지성",
          "전체가 당기고 푸석 → 건성",
          "T존(이마·코)만 기름, 볼·턱은 보통/당김 → 복합성",
          "어디에 뭘 발라도 잘 붉어지고 따가움 → 민감(위 타입과 별개로 겹칠 수 있음)",
        ],
      },
      {
        heading: "지성 — 번들거리고 모공이 신경 쓰여요",
        body: "유분이 많아 한낮이면 기름종이가 필요한 타입. 무거운 크림보다 가벼운 젤·로션, 약산성 클렌저가 잘 맞아요. 기름을 과하게 걷어내면 오히려 더 분비되니 주의해요.",
      },
      {
        heading: "건성 — 당기고 각질이 일어요",
        body: "수분·유분이 부족해 세안 후 금세 당기는 타입. 순한 클렌저로 짧게 씻고, 보습은 크림·밤처럼 리치한 제형으로 잡아줘요. 뜨거운 물 세안은 피하는 게 좋아요.",
      },
      {
        heading: "복합성 — T존은 기름, 볼은 당김",
        body: "남자에게 가장 흔한 타입. 부위별로 달라서 한 제품으로 안 되면 T존은 가볍게, 볼·턱은 촉촉하게 나눠 발라요. 약산성·순한 클렌저가 무난해요.",
      },
      {
        heading: "민감 — 면도 후 붉고 따가워요",
        body: "면도·새 제품·향에 쉽게 반응하는 피부. 무향·저자극 제품을 고르고, 자극되는 단계를 줄이는 게 핵심이에요. 선크림은 무기자차·저자극 표기를 확인해요.",
      },
    ],
    faq: [
      {
        q: "지성과 복합성은 어떻게 구분하나요?",
        a: "얼굴 '전체'가 번들거리면 지성, 'T존만' 기름지고 볼·턱은 보통이거나 당기면 복합성이에요. 세안 후 30분 관찰이 가장 확실해요.",
      },
      {
        q: "민감성은 따로 타입인가요?",
        a: "민감은 지성·건성·복합성과 겹쳐서 나타나요. 예를 들어 '민감한 지성'일 수 있어요. 그래서 그룸픽은 유분 축과 민감 축을 따로 봐요.",
      },
      {
        q: "계절마다 타입이 바뀌는 것 같아요.",
        a: "환절기·겨울엔 건조가 심해져 평소 지성도 속당김이 생길 수 있어요. 계절이 바뀌면 보습 제형을 조절하고, 가끔 다시 체크해보세요.",
      },
      {
        q: "더 정확하게 알고 싶어요.",
        a: "자가체크는 큰 갈래를 잡는 용도예요. 그룸픽 64문항 정밀 분석은 유분·민감·색소·노화 네 축을 점수로 매겨 바우만 16타입으로 더 정확히 알려드려요.",
      },
    ],
    cta: { label: "내 피부타입 정밀하게 알아보기", href: "/skin-analysis" },
    related: [
      { slug: "baumann-skin-types", label: "바우만 16타입이란?" },
      { slug: "mens-skincare-routine", label: "피부타입별 스킨케어 루틴" },
    ],
  },
  {
    slug: "mens-skincare-routine",
    title: "남자 피부타입별 스킨케어 루틴 (지성·건성·복합성) | 그룸픽",
    description:
      "남자 스킨케어는 클렌저·토너·보습·선크림 4단계면 충분해요. 지성·건성·복합성 타입별 제형 선택과 아침·저녁 루틴을 정리했어요.",
    h1: "남자 피부타입별 스킨케어 루틴 — 4단계면 충분해요",
    intro:
      "남자 스킨케어는 복잡할 필요가 없어요. 클렌저 → 토너 → 보습 → 선크림, 이 네 단계만 타입에 맞게 고르면 대부분 해결돼요. 아침·저녁 기본 루틴과 타입별 제형 선택을 정리했어요.",
    sections: [
      {
        heading: "기본 4단계 (아침·저녁)",
        body: "아침은 보호(세안·보습·선크림), 저녁은 정리(세안·보습)가 핵심이에요. 선크림은 아침에만 발라요.",
        bullets: [
          "클렌저 — 아침·저녁, 약산성·순한 제형 권장",
          "토너 — 선택. 속당김이 있으면 수분 한 겹",
          "보습 — 아침·저녁, 타입에 맞는 제형",
          "선크림 — 아침 필수(색소·노화의 가장 큰 레버)",
        ],
      },
      {
        heading: "지성 — 가볍게, 약산성으로",
        body: "젤·로션처럼 가벼운 보습 + 약산성/오일 컨트롤 클렌저가 잘 맞아요. 기름이 싫다고 보습을 건너뛰면 유분이 더 늘 수 있으니 가벼운 보습은 꼭 해요.",
      },
      {
        heading: "건성 — 촉촉하게, 짧게 세안",
        body: "크림·밤처럼 리치한 보습으로 수분을 잡아주고, 순한 클렌저로 짧게 씻어요. 토너로 수분을 한 겹 더 깔아주면 당김이 줄어요.",
      },
      {
        heading: "복합성 — 부위별로 나눠서",
        body: "T존은 가벼운 제형, 볼·턱은 촉촉한 제형으로 나눠 발라요. 클렌저는 약산성·순한 것으로 통일하면 무난해요.",
      },
    ],
    howto: {
      name: "남자 아침 스킨케어 루틴 4단계",
      steps: [
        { name: "세안", text: "약산성·순한 클렌저로 미온수 세안해요. 뜨거운 물은 피해요." },
        { name: "토너(선택)", text: "속당김이 있으면 토너로 수분을 한 겹 깔아줘요." },
        { name: "보습", text: "타입에 맞는 제형으로 보습해요. 지성은 가볍게, 건성은 촉촉하게." },
        { name: "선크림", text: "아침 마지막에 선크림을 발라요. 색소·노화를 막는 가장 큰 레버예요." },
      ],
    },
    faq: [
      {
        q: "남자도 토너·에센스 다 필요한가요?",
        a: "필수는 클렌저·보습·선크림이에요. 토너는 속당김이 있을 때 수분을 더하는 선택 단계로 보면 돼요. 단계를 늘리기보다 기본을 꾸준히 하는 게 더 중요해요.",
      },
      {
        q: "선크림은 꼭 발라야 하나요?",
        a: "네. 색소(잡티·자국)와 주름의 가장 큰 원인이 자외선이라, 아침 선크림 한 단계가 다른 어떤 단계보다 효과가 커요. 민감하면 무기자차·저자극을 고르세요.",
      },
      {
        q: "기름이 많은데 보습을 꼭 해야 하나요?",
        a: "네. 보습을 건너뛰면 피부가 마르지 않으려 유분을 더 분비할 수 있어요. 지성은 무거운 크림 대신 가벼운 젤·로션으로 가볍게 보습하세요.",
      },
      {
        q: "내 타입에 맞는 제품을 추천받고 싶어요.",
        a: "그룸픽에서 설문 또는 사진으로 피부를 분석하면, 타입에 맞춰 단계별 제품을 추천해드려요. 가입 없이 무료로 시작할 수 있어요.",
      },
    ],
    cta: { label: "내 피부에 맞는 루틴·제품 받기", href: "/start" },
    related: [
      { slug: "mens-skin-type-test", label: "남자 피부타입 테스트" },
      { slug: "baumann-skin-types", label: "바우만 16타입이란?" },
    ],
  },
];
```

- [ ] **Step 4: 통과 확인**

Run: `cd frontend && npx vitest run src/content/pages.test.ts`
Expected: PASS (4 passed).

- [ ] **Step 5: 커밋**

```bash
git add frontend/src/content/pages.ts frontend/src/content/pages.test.ts
git commit -m "feat(seo): 콘텐츠 랜딩 3페이지 데이터(바우만/타입테스트/루틴)"
```

---

## Task 2: renderContentPage 순수 함수

**Files:**
- Create: `frontend/src/content/renderContentPage.ts`
- Test: `frontend/src/content/renderContentPage.test.ts`

**Interfaces:**
- Consumes: `ContentPage`, `SITE` from `./pages`.
- Produces: `renderContentPage(page: ContentPage, opts?: { gaId?: string }): string` (완성 HTML 문서 문자열).

- [ ] **Step 1: 테스트 작성**

`frontend/src/content/renderContentPage.test.ts`:

```typescript
/** renderContentPage — 자기완결 HTML: 메타/canonical/JSON-LD/CTA/GA. */
import { describe, it, expect } from "vitest";
import { renderContentPage } from "./renderContentPage";
import { CONTENT_PAGES } from "./pages";

const baumann = CONTENT_PAGES.find((p) => p.slug === "baumann-skin-types")!;
const routine = CONTENT_PAGES.find((p) => p.slug === "mens-skincare-routine")!;

describe("renderContentPage", () => {
  it("h1·title·canonical을 페이지 데이터로 채운다", () => {
    const html = renderContentPage(baumann);
    expect(html).toContain(`<title>${baumann.title}</title>`);
    expect(html).toContain(`<h1>${baumann.h1}</h1>`);
    expect(html).toContain(
      '<link rel="canonical" href="https://groompick.vercel.app/learn/baumann-skin-types"',
    );
  });

  it("CTA는 /skin-analysis?from=learn-<slug>로 간다", () => {
    const html = renderContentPage(baumann);
    expect(html).toContain('href="/skin-analysis?from=learn-baumann-skin-types"');
    expect(html).toContain(baumann.cta.label);
  });

  it("모든 FAQ 질문이 본문에 + FAQPage JSON-LD 포함", () => {
    const html = renderContentPage(baumann);
    for (const f of baumann.faq) expect(html).toContain(f.q);
    expect(html).toContain('"@type": "FAQPage"');
  });

  it("howto 있는 페이지만 HowTo JSON-LD를 낸다", () => {
    expect(renderContentPage(routine)).toContain('"@type": "HowTo"');
    expect(renderContentPage(baumann)).not.toContain('"@type": "HowTo"');
  });

  it("관련 글 링크가 /learn/<slug>로 들어간다", () => {
    const html = renderContentPage(baumann);
    for (const r of baumann.related) expect(html).toContain(`href="/learn/${r.slug}"`);
  });

  it("gaId 없으면 GA 스니펫 없음, 있으면 measurement id 포함", () => {
    expect(renderContentPage(baumann)).not.toContain("googletagmanager.com/gtag");
    const withGa = renderContentPage(baumann, { gaId: "G-TEST123" });
    expect(withGa).toContain("googletagmanager.com/gtag/js?id=G-TEST123");
    expect(withGa).toContain("learn_cta_click");
  });

  it("HTML 특수문자를 이스케이프한다(XSS/깨짐 방지)", () => {
    const html = renderContentPage({
      ...baumann,
      h1: "유분 & <민감>",
    });
    expect(html).toContain("유분 &amp; &lt;민감&gt;");
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `cd frontend && npx vitest run src/content/renderContentPage.test.ts`
Expected: FAIL — cannot resolve `./renderContentPage`.

- [ ] **Step 3: 구현 작성**

`frontend/src/content/renderContentPage.ts`:

```typescript
// 콘텐츠 페이지 → 자기완결 정적 HTML 문자열(순수 함수, 의존성 0). React/DOM 미사용.
// 자기완결: 인라인 <style>(웜 크림 테마 미니) + 절대경로 정적자산. canonical/OG/JSON-LD/GA 포함.
import { SITE, type ContentPage } from "./pages";

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// 웜 크림 테마 미니 CSS(tokens.css 값 직접 인라인 — 해시 asset 의존 0).
const STYLE = `
:root{--bg:#F4EDE2;--surface:#FDFAF4;--text:#2E2418;--text2:#6C5D4B;--muted:#776752;--accent:#8F6A35;--ink:#FFF9EF;--border:#EADFCC}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font-family:'Pretendard Variable',Pretendard,-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic','Segoe UI',sans-serif;-webkit-font-smoothing:antialiased;line-height:1.7}
main{max-width:720px;margin:0 auto;padding:40px 20px 72px}
h1{font-size:28px;font-weight:700;letter-spacing:-0.02em;margin:0 0 8px}
h2{font-size:19px;font-weight:600;margin:32px 0 8px}
p{color:var(--text2);margin:8px 0}
ul{color:var(--text2);padding-left:20px}
li{margin:4px 0}
.intro{font-size:16px;color:var(--text2)}
.cta{display:block;text-align:center;margin:24px 0;padding:16px;border-radius:16px;background:var(--accent);color:var(--ink);font-weight:600;text-decoration:none;box-shadow:0 10px 26px rgba(143,106,53,.28)}
.faq dt{font-weight:600;margin-top:16px}
.faq dd{margin:4px 0 0;color:var(--text2)}
.related{margin-top:32px;padding-top:16px;border-top:1px solid var(--border)}
.related a{display:block;color:var(--accent);text-decoration:none;margin:6px 0;font-weight:600}
.kicker{font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:var(--muted);font-weight:600}
footer{margin-top:40px;color:var(--muted);font-size:12px}
a{color:var(--accent)}
`.trim();

function jsonLd(page: ContentPage): string {
  const graph: unknown[] = [
    {
      "@type": "FAQPage",
      mainEntity: page.faq.map((f) => ({
        "@type": "Question",
        name: f.q,
        acceptedAnswer: { "@type": "Answer", text: f.a },
      })),
    },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "그룸픽", item: `${SITE}/` },
        { "@type": "ListItem", position: 2, name: page.h1, item: `${SITE}/learn/${page.slug}` },
      ],
    },
  ];
  if (page.howto) {
    graph.push({
      "@type": "HowTo",
      name: page.howto.name,
      step: page.howto.steps.map((s, i) => ({
        "@type": "HowToStep",
        position: i + 1,
        name: s.name,
        text: s.text,
      })),
    });
  }
  return JSON.stringify({ "@context": "https://schema.org", "@graph": graph });
}

function gaSnippet(gaId: string, slug: string): string {
  // 인라인 스크립트(CSP 'unsafe-inline' 허용). pageview + CTA 클릭 이벤트.
  return `<script async src="https://www.googletagmanager.com/gtag/js?id=${gaId}"></script>
<script>
window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}
gtag('js',new Date());gtag('config','${gaId}');
document.addEventListener('DOMContentLoaded',function(){
  document.querySelectorAll('a[data-cta]').forEach(function(a){
    a.addEventListener('click',function(){gtag('event','learn_cta_click',{page:'${slug}',target:a.getAttribute('href')});});
  });
});
</script>`;
}

export function renderContentPage(page: ContentPage, opts: { gaId?: string } = {}): string {
  const url = `${SITE}/learn/${page.slug}`;
  const ctaHref = `${page.cta.href}?from=learn-${page.slug}`;
  const sections = page.sections
    .map((s) => {
      const bullets = s.bullets
        ? `<ul>${s.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>`
        : "";
      return `<section><h2>${esc(s.heading)}</h2><p>${esc(s.body)}</p>${bullets}</section>`;
    })
    .join("\n");
  const faq = `<section class="faq"><h2>자주 묻는 질문</h2><dl>${page.faq
    .map((f) => `<dt>${esc(f.q)}</dt><dd>${esc(f.a)}</dd>`)
    .join("")}</dl></section>`;
  const related = `<nav class="related"><h2>이어서 보면 좋아요</h2>${page.related
    .map((r) => `<a href="/learn/${r.slug}">${esc(r.label)}</a>`)
    .join("")}</nav>`;
  const cta = (extra: string) =>
    `<a class="cta" data-cta href="${ctaHref}">${esc(page.cta.label)}${extra}</a>`;

  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
<meta name="theme-color" content="#F4EDE2" />
<link rel="icon" href="/favicon.ico" sizes="any" />
<title>${esc(page.title)}</title>
<meta name="description" content="${esc(page.description)}" />
<link rel="canonical" href="${url}" />
<meta name="robots" content="index, follow" />
<meta property="og:type" content="article" />
<meta property="og:title" content="${esc(page.title)}" />
<meta property="og:description" content="${esc(page.description)}" />
<meta property="og:url" content="${url}" />
<meta property="og:image" content="${SITE}/icon-512.png" />
<meta property="og:locale" content="ko_KR" />
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.css" />
<style>${STYLE}</style>
<script type="application/ld+json">${jsonLd(page)}</script>
${opts.gaId ? gaSnippet(opts.gaId, page.slug) : ""}
</head>
<body>
<main>
<p class="kicker">그룸픽 · 알아보기</p>
<h1>${esc(page.h1)}</h1>
<p class="intro">${esc(page.intro)}</p>
${cta("")}
${sections}
${page.howto ? `<section><h2>${esc(page.howto.name)}</h2><ol>${page.howto.steps.map((s) => `<li><strong>${esc(s.name)}</strong> — ${esc(s.text)}</li>`).join("")}</ol></section>` : ""}
${faq}
${cta(" →")}
${related}
<footer>그룸픽(groompick) — 사진 한 장 또는 설문으로 시작하는 남성 맞춤 그루밍·스킨케어. 본 내용은 일반 정보이며 의학적 진단이 아니에요.</footer>
</main>
</body>
</html>`;
}
```

- [ ] **Step 4: 통과 확인**

Run: `cd frontend && npx vitest run src/content/renderContentPage.test.ts && npx tsc --noEmit`
Expected: PASS (7 passed), tsc 0 에러.

- [ ] **Step 5: 커밋**

```bash
git add frontend/src/content/renderContentPage.ts frontend/src/content/renderContentPage.test.ts
git commit -m "feat(seo): renderContentPage 순수 함수(메타/JSON-LD/CTA/GA)"
```

---

## Task 3: Vite 플러그인 + config + vercel rewrite + 빌드 검증

**Files:**
- Create: `frontend/vite-plugin-content.ts`
- Modify: `frontend/vite.config.ts`
- Modify: `frontend/vercel.json`

**Interfaces:**
- Consumes: `renderContentPage`, `CONTENT_PAGES`, `SITE` from `./src/content/...`.
- Produces: Vite `Plugin` `contentPages(gaId?: string)` — `writeBundle`에서 `dist/learn/<slug>/index.html` + sitemap 주입.

- [ ] **Step 1: 플러그인 작성**

`frontend/vite-plugin-content.ts`:

```typescript
// 빌드 산출물에 정적 콘텐츠 페이지를 굽는 Vite 플러그인. writeBundle(빌드 후)에서
// dist/learn/<slug>/index.html를 쓰고, sitemap.xml에 /learn URL을 주입한다. dev/serve엔 미적용.
import { writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "vite";
import { CONTENT_PAGES, SITE } from "./src/content/pages";
import { renderContentPage } from "./src/content/renderContentPage";

export function contentPages(gaId?: string): Plugin {
  return {
    name: "groompick-content-pages",
    apply: "build",
    writeBundle(options) {
      const outDir = options.dir ?? resolve(process.cwd(), "dist");
      // 1) 각 콘텐츠 페이지 → dist/learn/<slug>/index.html
      for (const page of CONTENT_PAGES) {
        const dir = resolve(outDir, "learn", page.slug);
        mkdirSync(dir, { recursive: true });
        writeFileSync(resolve(dir, "index.html"), renderContentPage(page, { gaId }), "utf-8");
      }
      // 2) sitemap.xml에 /learn URL 주입(중복 방지)
      const sitemapPath = resolve(outDir, "sitemap.xml");
      if (existsSync(sitemapPath)) {
        let xml = readFileSync(sitemapPath, "utf-8");
        if (!xml.includes("/learn/")) {
          const urls = CONTENT_PAGES.map(
            (p) =>
              `  <url>\n    <loc>${SITE}/learn/${p.slug}</loc>\n    <changefreq>monthly</changefreq>\n    <priority>0.7</priority>\n  </url>`,
          ).join("\n");
          xml = xml.replace("</urlset>", `${urls}\n</urlset>`);
          writeFileSync(sitemapPath, xml, "utf-8");
        }
      }
    },
  };
}
```

- [ ] **Step 2: vite.config.ts를 함수형으로 전환 + 플러그인 등록**

`frontend/vite.config.ts` 전체 교체(기존 server/test 블록 보존):

```typescript
/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { contentPages } from "./vite-plugin-content";

// Dev server on :5173 (matches FRONTEND_ORIGIN in backend .env.example).
// /api is proxied to the FastAPI backend so the browser never needs CORS in dev.
export default defineConfig(({ mode }) => {
  // VITE_GA_ID를 빌드 시점에 읽어 정적 콘텐츠 페이지의 GA 스니펫에 주입(없으면 GA 생략).
  const env = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [react(), contentPages(env.VITE_GA_ID || undefined)],
    server: {
      port: 5173,
      proxy: {
        "/api": "http://127.0.0.1:8000",
      },
    },
    test: {
      environment: "jsdom",
      globals: true,
      setupFiles: ["./src/test/setup.ts"],
      // 테스트는 개발자의 .env.local(실제 Turnstile/Supabase 키)에 의존하면 안 된다 — 비워서 고정한다.
      env: {
        VITE_TURNSTILE_SITE_KEY: "",
        VITE_SUPABASE_URL: "",
        VITE_SUPABASE_ANON_KEY: "",
        VITE_API_BASE_URL: "",
      },
    },
  };
});
```

- [ ] **Step 3: vercel.json rewrite에 learn/ 제외 추가**

`frontend/vercel.json`에서 rewrite source를 교체(정적 콘텐츠가 SPA 폴백에 안 먹히도록 — 안전장치):

```json
    { "source": "/((?!_vercel/|learn/).*)", "destination": "/index.html" }
```
(기존 `{ "source": "/((?!_vercel/).*)", "destination": "/index.html" }` 한 줄을 위로 교체.)

- [ ] **Step 4: 빌드 + 산출물 검증**

Run: `cd frontend && npm run build`
Expected: 빌드 성공.

Run(검증):
```bash
cd frontend
ls dist/learn/baumann-skin-types/index.html dist/learn/mens-skin-type-test/index.html dist/learn/mens-skincare-routine/index.html
grep -c "바우만" dist/learn/baumann-skin-types/index.html
grep -c "/learn/baumann-skin-types" dist/sitemap.xml
grep -c "FAQPage" dist/learn/mens-skincare-routine/index.html
```
Expected: 3개 파일 존재, "바우만" 매칭 ≥1, sitemap에 URL 1, FAQPage 1.

- [ ] **Step 5: 커밋**

```bash
git add frontend/vite-plugin-content.ts frontend/vite.config.ts frontend/vercel.json
git commit -m "feat(seo): /learn 정적 콘텐츠 빌드 플러그인 + sitemap 주입 + rewrite 제외"
```

---

## Task 4: 전체 회귀 + 타입체크

**Files:** 없음(검증 전용)

- [ ] **Step 1: 프론트 전체 테스트 + 타입체크 + 빌드**

Run: `cd frontend && npx vitest run && npx tsc --noEmit && npm run build`
Expected: 전부 PASS(신규 content 테스트 포함), tsc 0, 빌드 성공.

- [ ] **Step 2: dist 정적 페이지 최종 확인**

Run: `cd frontend && grep -o "<title>[^<]*</title>" dist/learn/mens-skin-type-test/index.html`
Expected: `<title>남자 피부타입 테스트 — 지성·건성·복합성·민감 자가체크 | 그룸픽</title>`

- [ ] **Step 3: 변경 없음 확인**

Run: `git status`
Expected: clean(앞 태스크 커밋 완료, dist는 .gitignore).

---

## 배포 노트 (사용자 확인 후)

- 마이그레이션 없음. main 머지 시 Vercel 자동 배포 → `/learn/*` 라이브.
- 배포 후: ① 라이브 URL 3개 200 + 본문 확인, ② sitemap에 /learn 포함 확인, ③ **GSC에서 sitemap 재제출 + /learn URL 색인요청**(직접), ④ GA에서 `learn_cta_click`·`/learn` page_view 확인.
- 콘텐츠는 mj 검수 후 문구 조정 가능(pages.ts만 고치면 빌드가 반영).

## 비범위 (YAGNI)

16타입 개별 페이지, CMS, 앱 내 콘텐츠 허브 UI, 앱→콘텐츠 링크, 네이버, 이미지 일러스트.
