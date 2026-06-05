/**
 * Share-card screen tests (⑧, B5/§6.3). Verifies the load-bearing guarantees:
 *  - a verified card renders band-label transitions + the growth-journey level, NO number (M5),
 *  - the card is framed as the user's OWN record, never a friend comparison (#6),
 *  - a verify failure (forged/tampered/expired token -> the API rejects) renders the
 *    tamper-safe "확인할 수 없어요" fallback instead of leaking why (B5).
 *
 * The api module is mocked so the test is network-free and deterministic.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { copy } from "../copy";
import type { ShareCardPayload } from "../api";

const mockGetShareCard = vi.fn();

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return {
    ...actual,
    getShareCard: (token: string) => mockGetShareCard(token),
  };
});

import ShareCard from "./ShareCard";

const CARD: ShareCardPayload = {
  kind: "before_after",
  issued_at: "2026-05-31",
  level: 3,
  level_name: "관리 적응 중",
  comparable: true,
  axes: [
    { axis: "eyebrow", band_before: "start", band_after: "ongoing", direction: "up", improvement: true },
    { axis: "skin", band_before: "ongoing", band_after: "ongoing", direction: "same", improvement: false },
  ],
};

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ShareCard />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mockGetShareCard.mockReset();
});

describe("ShareCard screen", () => {
  it("renders band-label transitions + the growth-journey level (M5/§6.3)", async () => {
    mockGetShareCard.mockResolvedValue({ card: CARD });
    renderAt("/share?token=valid.sig");
    // 2밴드(핸드오프 §7): start·ongoing 모두 "관리 필요" — 개선 축은 방향 표시(올라감)로 전달(M5: 숫자 없음).
    expect(await screen.findByText(copy.rescanValid.dir.up)).toBeTruthy();
    // …and the growth-journey stage name. (The payload type carries NO score field at all,
    // so an absolute groomed-state number is structurally impossible to leak here — §6.3.)
    expect(screen.getByText(/관리 적응 중/)).toBeTruthy();
  });

  it("frames the card as the user's own record, not a friend comparison (#6)", async () => {
    mockGetShareCard.mockResolvedValue({ card: CARD });
    renderAt("/share?token=valid.sig");
    expect(await screen.findByText(copy.shareCard.ownOnlyNote)).toBeTruthy();
  });

  it("shows the tamper-safe fallback when verification fails (B5)", async () => {
    // A forged/tampered/expired token -> the server rejects -> getShareCard throws.
    mockGetShareCard.mockRejectedValue(new Error("request failed: 404"));
    renderAt("/share?token=forged");
    await waitFor(() =>
      expect(screen.getByText(copy.shareCard.invalidHead)).toBeTruthy(),
    );
    // never reveal why it failed.
    expect(screen.queryByText(/시작 단계/)).toBeNull();
  });

  it("treats a missing token as invalid (no API call)", async () => {
    renderAt("/share");
    await waitFor(() =>
      expect(screen.getByText(copy.shareCard.invalidHead)).toBeTruthy(),
    );
    expect(mockGetShareCard).not.toHaveBeenCalled();
  });
});
