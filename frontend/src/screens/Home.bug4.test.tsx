/**
 * 홈 재방문 픽업 카드에서 '응, 왔어'(배송확인)를 누르면 — 딜레이(XP 토스트) 없이 즉시 받은 제품의
 * '사용법 가이드'(/guide/:axis)로 이동한다. 눈썹 제품이면 눈썹, 피부 제품이면 피부 가이드(#4).
 * 축은 '현재 열린 퀘스트'가 아니라 '받은 제품의 축'에서 온다(이전엔 /quest로 가 엉뚱한 축이 떴다).
 * XP는 서버에서 적립만 되고, 토스트로 흐름을 막지 않는다.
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

describe("Home — '응, 왔어'(배송확인) → 즉시 제품 축 사용법 가이드 (#4)", () => {
  it("딜레이(토스트) 없이 즉시 /guide/{제품 축}으로 이동", async () => {
    mockGetQuest.mockResolvedValue(skinQuest);
    render(
      <MemoryRouter>
        <Home />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByText("네, 받았어요"));
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/guide/skin"));
    // 토스트(딜레이) 없이 바로 이동 — '+10 XP'를 기다리지 않는다.
    expect(screen.queryByText("+10 XP")).toBeNull();
  });

  it("현재 열린 퀘스트 축과 무관하게 '제품의 축' 가이드로 간다(퀘스트 없어도 동일)", async () => {
    mockGetQuest.mockResolvedValue({ quest: null, locked_axes: [] });
    render(
      <MemoryRouter>
        <Home />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByText("네, 받았어요"));
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/guide/skin"));
  });
});
