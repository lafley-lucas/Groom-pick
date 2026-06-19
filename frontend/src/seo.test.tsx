/** usePageMeta — 라우트별 document.title/description/OG 설정. */
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { usePageMeta, DEFAULT_DESCRIPTION } from "./seo";

function Probe({ t, d }: { t: string; d?: string }) {
  usePageMeta(t, d);
  return null;
}

describe("usePageMeta", () => {
  it("title·description·og:title을 라우트 제목으로 설정한다", () => {
    render(<Probe t="피부타입 테스트 | 그룸픽" d="설명문입니다" />);
    expect(document.title).toBe("피부타입 테스트 | 그룸픽");
    expect(document.querySelector('meta[name="description"]')?.getAttribute("content")).toBe("설명문입니다");
    expect(document.querySelector('meta[property="og:title"]')?.getAttribute("content")).toBe("피부타입 테스트 | 그룸픽");
    expect(document.querySelector('meta[property="og:description"]')?.getAttribute("content")).toBe("설명문입니다");
  });

  it("description 생략 시 기본 설명을 쓴다", () => {
    render(<Probe t="홈" />);
    expect(document.querySelector('meta[name="description"]')?.getAttribute("content")).toBe(DEFAULT_DESCRIPTION);
  });
});
