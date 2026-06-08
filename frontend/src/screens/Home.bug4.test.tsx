/**
 * BUG4 / #1: 홈 재방문 픽업 카드에서 '응, 왔어'(배송확인)를 누르면 — 포인트 토스트(+XP)가 뜨고,
 * 토스트가 끝난 뒤 '사용법 → 변화 기록'으로 이어진다.
 *   - 받은 제품 '그 축' 퀘스트가 열려 있으면 → /quest(가이드=사용법) → 거기서 완료/재촬영 시 전/후 기록.
 *   - 그 축 퀘스트가 없으면 → 막다른 빈 퀘스트 대신 /capture로 바로 가서 전/후 기록(checkAxis).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const navigateMock = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => navigateMock };
});

const mockGetQuest = vi.fn();
const mockPost = vi.fn();
vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return {
    ...actual,
    getProgress: () =>
      Promise.resolve({
        level: 1,
        level_name: "관리 입문",
        total_xp: 10,
        xp_into_level: 10,
        xp_per_level: 100,
        total_score: 0,
        streak_days: 0,
        collection: [],
        rewards: [],
        all_card_codes: [],
      }),
    getCurrentQuest: () => mockGetQuest(),
    getHomePickup: () =>
      Promise.resolve({
        card: {
          product_id: "p1",
          product_name: "독도 클렌저",
          axis: "skin",
          stage: "delivery",
          confirm_action: "delivery_confirmed",
        },
      }),
    postProductAction: (i: unknown) => mockPost(i),
  };
});

import Home from "./Home";

const skinQuest = {
  quest: { id: "q1", type: "tracking", status: "open", axis: "skin", band_label_key: null, guide_steps: [], products: [] },
  locked_axes: [],
};

beforeEach(() => {
  navigateMock.mockReset();
  mockGetQuest.mockReset();
  mockPost.mockReset();
  mockPost.mockResolvedValue({
    recorded: "delivery_confirmed",
    product_id: "p1",
    xp_awarded: 10,
    total_xp: 20,
    level: 1,
    level_name: "관리 입문",
    leveled_up: false,
  });
});

describe("Home — 배송확인 후 사용법→변화기록 연결 (BUG4/#1)", () => {
  it("그 축 퀘스트가 열려 있으면: +XP 토스트 후 /quest(사용법)로 이동", async () => {
    mockGetQuest.mockResolvedValue(skinQuest); // 열린 skin 퀘스트 = 배송 제품 축과 동일
    render(
      <MemoryRouter>
        <Home />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByText("응, 왔어"));
    // 배송확인도 포인트를 보여준다(이전 버그: 토스트 없이 빠져나감).
    expect(await screen.findByText("+10 XP")).toBeTruthy();
    expect(navigateMock).not.toHaveBeenCalled(); // 토스트 중엔 이동 보류
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/quest"), { timeout: 2500 });
  });

  it("그 축 퀘스트가 없으면: 막다른 빈 퀘스트 대신 /capture로 바로 가 전/후 기록", async () => {
    mockGetQuest.mockResolvedValue({ quest: null, locked_axes: [] });
    render(
      <MemoryRouter>
        <Home />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByText("응, 왔어"));
    expect(await screen.findByText("+10 XP")).toBeTruthy();
    await waitFor(
      () => expect(navigateMock).toHaveBeenCalledWith("/capture", { state: { checkAxis: "skin" } }),
      { timeout: 2500 },
    );
  });
});
