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
