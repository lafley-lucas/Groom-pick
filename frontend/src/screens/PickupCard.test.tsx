/** PickupCard (재방문 픽업, §6.2 / CP-9) — 단계별 카피, 확정 시 액션 적재 + onResolved, "아직"은 중립 숨김. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import type { PickupCard as PickupCardData } from "../api";

const mockPost = vi.fn();

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return {
    ...actual,
    postProductAction: (i: unknown) => mockPost(i),
  };
});

import PickupCard from "./PickupCard";

function purchaseCard(): PickupCardData {
  return {
    product_id: "p1",
    product_name: "독도 클렌저",
    axis: "skin",
    stage: "purchase",
    confirm_action: "purchase_confirmed",
  };
}

function deliveryCard(): PickupCardData {
  return { ...purchaseCard(), stage: "delivery", confirm_action: "delivery_confirmed" };
}

beforeEach(() => {
  mockPost.mockReset();
  mockPost.mockResolvedValue({ recorded: "ok", product_id: "p1" });
});

describe("PickupCard", () => {
  it("purchase stage asks '주문하셨어요?' with the product name", () => {
    render(<PickupCard card={purchaseCard()} onResolved={() => {}} />);
    expect(screen.getByText(/독도 클렌저 보러 가셨네요\. 주문하셨어요\?/)).toBeTruthy();
    expect(screen.getByText("네, 주문했어요")).toBeTruthy();
  });

  it("delivery stage asks '제품 도착했나요?'", () => {
    render(<PickupCard card={deliveryCard()} onResolved={() => {}} />);
    expect(screen.getByText(/제품 도착했나요\?/)).toBeTruthy();
    expect(screen.getByText("네, 받았어요")).toBeTruthy();
  });

  it("confirming records the stage's confirm_action and calls onResolved", async () => {
    const onResolved = vi.fn();
    render(<PickupCard card={purchaseCard()} onResolved={onResolved} />);
    fireEvent.click(screen.getByText("네, 주문했어요"));
    await waitFor(() => expect(mockPost).toHaveBeenCalled());
    expect(mockPost.mock.calls[0][0]).toMatchObject({
      productId: "p1",
      action: "purchase_confirmed",
      axis: "skin",
    });
    await waitFor(() => expect(onResolved).toHaveBeenCalled());
  });

  it("'아직' hides the card without any server write (#4 중립 톤)", () => {
    render(<PickupCard card={purchaseCard()} onResolved={() => {}} />);
    fireEvent.click(screen.getByText("아직"));
    expect(screen.queryByText(/주문하셨어요\?/)).toBeNull();
    expect(mockPost).not.toHaveBeenCalled();
  });
});
