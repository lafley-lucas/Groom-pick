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

  it("JSON-LD에서 </script>를 이스케이프해 스크립트 조기종료를 막는다", () => {
    const html = renderContentPage({
      ...baumann,
      faq: [{ q: "주의 </script> 테스트", a: "답변" }, ...baumann.faq],
    });
    // 원문 </script>가 JSON-LD 안에 그대로 들어가면 안 되고, <로 이스케이프돼야 한다.
    const ld = html.slice(html.indexOf('application/ld+json'));
    expect(ld).not.toContain("</script> 테스트");
    expect(html).toContain("\\u003c/script> 테스트");
  });

  it("HTML 특수문자를 이스케이프한다(XSS/깨짐 방지)", () => {
    const html = renderContentPage({
      ...baumann,
      h1: "유분 & <민감>",
    });
    expect(html).toContain("유분 &amp; &lt;민감&gt;");
  });
});
