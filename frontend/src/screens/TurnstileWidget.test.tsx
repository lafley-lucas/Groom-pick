// TurnstileWidget dev/no-op 경로 (G3). 테스트 환경엔 VITE_TURNSTILE_SITE_KEY 가 없으므로
// 위젯은 아무것도 렌더하지 않고 onToken 도 호출하지 않는다 — 백엔드 noop 통과 흐름과 일치.
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import TurnstileWidget, { turnstileEnabled } from "./TurnstileWidget";

describe("TurnstileWidget (no site key → no-op)", () => {
  it("is disabled when no VITE_TURNSTILE_SITE_KEY is set", () => {
    expect(turnstileEnabled).toBe(false);
  });

  it("renders nothing and never emits a token without a site key", () => {
    const onToken = vi.fn();
    const { container } = render(<TurnstileWidget onToken={onToken} />);
    expect(container.firstChild).toBeNull();
    expect(onToken).not.toHaveBeenCalled();
  });
});
