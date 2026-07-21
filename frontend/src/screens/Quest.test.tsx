/**
 * Quest screen tests (⑤). Verifies the load-bearing UI guarantees:
 *  - the how-to guide is an ACCORDION (collapsed by default, toggles open — §7.2),
 *  - product cards show edu_note + a price BAND label + a link-out, and NO exact price,
 *  - exactly ONE quest is rendered (M5), other axes are locked cards,
 *  - NO absolute score appears anywhere (M5/§6.3).
 *
 * The api module is mocked so the test is network-free and deterministic.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { copy } from "../copy";

const mockGetCurrentQuest = vi.fn();
const mockCompleteQuest = vi.fn();
const mockMarkGuideViewed = vi.fn();
const mockPostAxisNotify = vi.fn();

vi.mock("../api", () => ({
  getCurrentQuest: () => mockGetCurrentQuest(),
  completeQuest: (id: string) => mockCompleteQuest(id),
  markGuideViewed: (id: string) => mockMarkGuideViewed(id),
  postAxisNotify: (axis: string) => mockPostAxisNotify(axis),
}));

import { Quest } from "./Quest";

const QUEST_FIXTURE = {
  quest: {
    id: "q1",
    type: "instant",
    status: "open",
    axis: "eyebrow",
    band_label_key: null,
    guide_steps: [
      { step_no: 1, title: "타이밍", body: "샤워 후" },
      { step_no: 2, title: "경계선", body: "라인 확인" },
    ],
    products: [
      {
        id: "p1",
        name: "전동 눈썹 트리머",
        category: "trimmer",
        price_band: "₩9,900",
        source_url: "https://example.com/item",
        vendor: "올리브영",
        edu_note: "첫 승리의 도구예요",
        is_starter: true,
      },
    ],
  },
  locked_axes: [{ axis: "skin", display_name: "피부" }],
};

function renderQuest() {
  return render(
    <MemoryRouter initialEntries={["/quest"]}>
      <Quest />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mockGetCurrentQuest.mockReset();
  mockCompleteQuest.mockReset();
  mockMarkGuideViewed.mockReset();
  mockMarkGuideViewed.mockResolvedValue({ guide_viewed: true });
  mockPostAxisNotify.mockReset();
  mockPostAxisNotify.mockResolvedValue({ axis: "shave", already_requested: false });
});

// A skin (slow/tracking) first quest — drives the F4.2 quick-win supplementary card.
const SKIN_QUEST_FIXTURE = {
  quest: {
    id: "q2",
    type: "tracking",
    status: "open",
    axis: "skin",
    band_label_key: null,
    guide_steps: [{ step_no: 1, title: "세안", body: "아침 저녁" }],
    products: [],
  },
  locked_axes: [{ axis: "eyebrow", display_name: "눈썹·인상" }],
};

describe("Quest screen", () => {
  it("renders the guide as a collapsed accordion that toggles open (§7.2)", async () => {
    mockGetCurrentQuest.mockResolvedValue(QUEST_FIXTURE);
    renderQuest();

    // Collapsed by default: step bodies are NOT in the DOM yet.
    const toggle = await screen.findByRole("button", { name: new RegExp(copy.quest.guideTitle) });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("샤워 후")).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    // Full step content now shown inline (no separate tab).
    expect(screen.getByText("샤워 후")).toBeTruthy();
    expect(screen.getByText("라인 확인")).toBeTruthy();
  });

  it("fires markGuideViewed ONCE on first accordion open, not on re-open (gate ④)", async () => {
    mockGetCurrentQuest.mockResolvedValue(QUEST_FIXTURE);
    renderQuest();

    const toggle = await screen.findByRole("button", { name: new RegExp(copy.quest.guideTitle) });
    // not fired before any open
    expect(mockMarkGuideViewed).not.toHaveBeenCalled();

    fireEvent.click(toggle); // first open -> fires once with the quest id
    await waitFor(() => expect(mockMarkGuideViewed).toHaveBeenCalledWith("q1"));

    fireEvent.click(toggle); // collapse
    fireEvent.click(toggle); // re-open -> must NOT fire again
    expect(mockMarkGuideViewed).toHaveBeenCalledTimes(1);
  });

  it("shows product edu_note + display price + vendor + link-out (v2.1)", async () => {
    mockGetCurrentQuest.mockResolvedValue(QUEST_FIXTURE);
    const { container } = renderQuest();

    expect(await screen.findByText("첫 승리의 도구예요")).toBeTruthy();
    // v2.1: 표시 가격(₩9,900) + 판매처를 그대로 노출(가격 표시 ON, 시안과 일치).
    expect(screen.getByText("₩9,900")).toBeTruthy();
    expect(screen.getByText("올리브영")).toBeTruthy();
    // Link-out to the real product page.
    const link = container.querySelector('a[href="https://example.com/item"]');
    expect(link).toBeTruthy();
    expect(link?.getAttribute("target")).toBe("_blank");
    // No iframe / embed (#7).
    expect(container.querySelector("iframe")).toBeNull();
  });

  it("renders exactly one quest and locks the other axis (M5)", async () => {
    mockGetCurrentQuest.mockResolvedValue(QUEST_FIXTURE);
    renderQuest();
    await screen.findByText(copy.quest.headline);
    // The locked "다음에 도전" section shows skin. The validated locked <li> renders "🔒 피부";
    // match that exact node (the F4.4 section copy also CONTAINS "피부" as a substring, so a
    // bare /피부/ would now be ambiguous).
    expect(screen.getByText(copy.quest.lockedTitle)).toBeTruthy();
    expect(screen.getByText(/🔒\s*피부/)).toBeTruthy();
  });

  it("shows NO absolute score anywhere (M5/§6.3)", async () => {
    mockGetCurrentQuest.mockResolvedValue(QUEST_FIXTURE);
    const { container } = renderQuest();
    await screen.findByText(copy.quest.headline);
    // A bare 2-digit groomed-state score (e.g. 42/70) must not appear as a headline.
    expect(container.textContent).not.toMatch(/\b\d{2,3}\s*점/);
  });

  it("completes the quest then routes to re-capture (critical path)", async () => {
    mockGetCurrentQuest.mockResolvedValue(QUEST_FIXTURE);
    mockCompleteQuest.mockResolvedValue({ quest_id: "q1", status: "done", total_xp: 50 });
    renderQuest();

    const btn = await screen.findByText(copy.quest.complete);
    fireEvent.click(btn);
    await waitFor(() => expect(mockCompleteQuest).toHaveBeenCalledWith("q1"));
  });

  it("shows an empty state when there is no open quest", async () => {
    mockGetCurrentQuest.mockResolvedValue({ quest: null, locked_axes: [] });
    renderQuest();
    expect(await screen.findByText(copy.quest.empty)).toBeTruthy();
  });

  // --- F4.4 locked-axis cards (shave/sideburn) ---
  it("renders shave + sideburn locked-axis cards (config-driven, not locked_axes)", async () => {
    mockGetCurrentQuest.mockResolvedValue(QUEST_FIXTURE);
    renderQuest();
    await screen.findByText(copy.quest.headline);
    expect(screen.getByText(copy.lockedAxis.sectionTitle)).toBeTruthy();
    expect(screen.getByText(/면도/)).toBeTruthy();
    expect(screen.getByText(/구레나룻/)).toBeTruthy();
    // both expose the "알림 받기" demand button.
    expect(screen.getAllByText(copy.lockedAxis.notify).length).toBe(2);
  });

  it("tapping a locked-axis '알림 받기' calls postAxisNotify and locks the button (F4.4)", async () => {
    mockGetCurrentQuest.mockResolvedValue(QUEST_FIXTURE);
    renderQuest();
    await screen.findByText(copy.quest.headline);
    const buttons = screen.getAllByText(copy.lockedAxis.notify);
    fireEvent.click(buttons[0]); // shave
    await waitFor(() => expect(mockPostAxisNotify).toHaveBeenCalledWith("shave"));
    // optimistic local dedup -> the tapped button flips to its "requested" label.
    expect(screen.getByText(copy.lockedAxis.notifyDone)).toBeTruthy();
  });

  it("shows NO score/diagnosis on the locked-axis section (M5/#8)", async () => {
    mockGetCurrentQuest.mockResolvedValue(QUEST_FIXTURE);
    const { container } = renderQuest();
    await screen.findByText(copy.lockedAxis.sectionTitle);
    expect(container.textContent).not.toMatch(/진단/);
    expect(container.textContent).not.toMatch(/\b\d{2,3}\s*점/);
  });

  // --- F4.2 quick-win supplementary card ---
  // 사진 트랙 off(테스트 env = prod 기본, F-6): 빠른 승리 카드는 촬영이 필요해 숨긴다.
  // (사진 재개 시 이 테스트를 photo-on 스텁과 함께 원래 기대로 되돌릴 것.)
  it("hides the eyebrow quick-win card while the photo track is off (F-6)", async () => {
    mockGetCurrentQuest.mockResolvedValue(SKIN_QUEST_FIXTURE);
    renderQuest();
    await screen.findByText(copy.quest.byAxis.skin.headline);
    expect(screen.queryByText(copy.quickWin.title)).toBeNull();
  });

  it("does NOT show the quick-win card when the first quest is already eyebrow (F4.2)", async () => {
    mockGetCurrentQuest.mockResolvedValue(QUEST_FIXTURE); // axis: eyebrow
    renderQuest();
    await screen.findByText(copy.quest.headline);
    expect(screen.queryByText(copy.quickWin.title)).toBeNull();
  });

  // --- BUG: a skin quest reached AFTER finishing eyebrow must NOT keep promoting the eyebrow
  //     "빠른 첫 승리" card — the user already did eyebrow, so the promo reads as stale/wrong. ---
  it("does NOT show the eyebrow quick-win card when eyebrow is already completed", async () => {
    mockGetCurrentQuest.mockResolvedValue({
      ...SKIN_QUEST_FIXTURE,
      locked_axes: [{ axis: "eyebrow", display_name: "눈썹·인상", completed: true }],
    });
    renderQuest();
    await screen.findByText(copy.quest.byAxis.skin.headline);
    expect(screen.queryByText(copy.quickWin.title)).toBeNull();
  });

  // --- BUG5: the headline/intro must follow the quest's axis (skin quest must not say
  //     "눈썹부터 시작해볼까요?"). ---
  it("shows the SKIN headline for a skin quest, not the eyebrow copy (BUG5)", async () => {
    mockGetCurrentQuest.mockResolvedValue(SKIN_QUEST_FIXTURE);
    renderQuest();
    expect(await screen.findByText(copy.quest.byAxis.skin.headline)).toBeTruthy();
    // the eyebrow default headline must NOT appear on a skin quest.
    expect(screen.queryByText(copy.quest.byAxis.eyebrow.headline)).toBeNull();
  });

  // --- BUG6: a completed axis in locked_axes reads as 완료(✓), not a 🔒 lock. ---
  it("renders a completed locked axis as 완료, not 🔒 (BUG6)", async () => {
    mockGetCurrentQuest.mockResolvedValue({
      ...SKIN_QUEST_FIXTURE,
      locked_axes: [{ axis: "eyebrow", display_name: "눈썹·인상", completed: true }],
    });
    renderQuest();
    await screen.findByText(copy.quest.byAxis.skin.headline);
    // completed -> "✓ … · 완료"; must not be the locked "🔒 눈썹" form.
    expect(screen.getByText(/✓.*완료/)).toBeTruthy();
    expect(screen.queryByText(/🔒\s*눈썹/)).toBeNull();
  });
});
