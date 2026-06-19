// 라우트별 페이지 메타(제목·설명) — 의존성 없는 경량 훅. SPA라 모든 라우트가 index.html의 단일
// 제목을 공유하므로, 화면이 바뀔 때 document.title과 meta description/OG를 갱신해 JS를 렌더하는
// 구글봇이 URL별로 맞는 제목·설명을 보게 한다. (소셜 스크래퍼는 JS 미실행 → og는 index.html 기본값을
// 그대로 봄. 여기 갱신은 구글 렌더뷰·브라우저 탭 제목용.) 프리렌더(P2) 도입 시 빌드타임 주입으로 승급 가능.
import { useEffect } from "react";

export const DEFAULT_DESCRIPTION =
  "그룸픽(groompick)은 사진 한 장으로 얼굴을 분석해 나에게 맞는 그루밍·스킨케어·헤어·스타일을 추천해드립니다. 무료로 지금 진단해보세요.";

function upsertMeta(key: "name" | "property", value: string, content: string): void {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${key}="${value}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(key, value);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

/** 화면 마운트 시 페이지 제목·설명·OG를 설정한다(라우트별 SEO 메타). description 생략 시 기본값. */
export function usePageMeta(title: string, description: string = DEFAULT_DESCRIPTION): void {
  useEffect(() => {
    document.title = title;
    upsertMeta("name", "description", description);
    upsertMeta("property", "og:title", title);
    upsertMeta("property", "og:description", description);
    upsertMeta("name", "twitter:title", title);
    upsertMeta("name", "twitter:description", description);
  }, [title, description]);
}
