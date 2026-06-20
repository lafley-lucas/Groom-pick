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
