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
  // <를 <로 이스케이프 — <script> 블록 안에 </script> 등이 들어가도 조기 종료되지 않게(유효 JSON 유지).
  return JSON.stringify({ "@context": "https://schema.org", "@graph": graph }, null, 2).replace(
    /</g,
    "\\u003c",
  );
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
