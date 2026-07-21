/** 30초 피부타입 테스트 (핸드오프 copy_skintype PART B) — 3문항 → 서버 판정 → 결과 카드.
 *  판정은 서버 권위(B3 결정론) — 화면은 보기 코드만 보내고 응답을 그린다(재계산 0).
 *  CP-SKIN-1(3문항 탭 진행) / CP-SKIN-3("~에 가까워" 톤·공유) / CP-SKIN-4(무사진 루틴) 커버. */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import SkinTypeTest from "./SkinTypeTest";
import { getSkinType, postSkinType, type SkinTypeResponse } from "../api";

vi.mock("../api", () => ({
  getSkinType: vi.fn(),
  postSkinType: vi.fn(),
}));

const mockedGet = vi.mocked(getSkinType);
const mockedPost = vi.mocked(postSkinType);

function product(name: string) {
  return {
    id: `p-${name}`,
    name,
    category: "gentle_cleanser",
    price_band: "₩9,900",
    source_url: "https://example.com",
    edu_note: "약산성이라 세안 후 안 당겨요.",
    is_starter: true,
  };
}

function res(
  skin_type: SkinTypeResponse["skin_type"],
  sensitive: SkinTypeResponse["sensitive_flag"] = "none",
  productName?: string,
): SkinTypeResponse {
  return {
    skin_type,
    sensitive_flag: sensitive,
    steps: productName
      ? [
          {
            category: "cleansing",
            time_of_day: "both",
            product_primary: product(productName),
            product_alt: null,
            rest: [],
          },
        ]
      : [],
  };
}

const EMPTY: SkinTypeResponse = { skin_type: null, sensitive_flag: null, steps: [] };

// 마운트 GET(저장 결과 조회)·클릭 후 POST가 마이크로태스크로 풀리므로 act로 감싸 플러시한다
// (act 경고 0 — 출력 청결 유지).
async function renderScreen() {
  await act(async () => {
    render(
      <MemoryRouter initialEntries={["/skin-type"]}>
        <Routes>
          <Route path="/skin-type" element={<SkinTypeTest />} />
          <Route path="/start" element={<div>start-probe</div>} />
          <Route path="/test/precision" element={<div>precision-probe</div>} />
          <Route path="/" element={<div>home-probe</div>} />
        </Routes>
      </MemoryRouter>,
    );
  });
}

async function clickAsync(el: Element) {
  await act(async () => {
    fireEvent.click(el);
  });
}

async function answerAll(codes: { q1: RegExp; q2: RegExp; q3: RegExp }) {
  await clickAsync(await screen.findByText(codes.q1));
  await clickAsync(await screen.findByText(codes.q2));
  await clickAsync(await screen.findByText(codes.q3));
}

beforeEach(() => {
  mockedGet.mockResolvedValue(EMPTY);
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("SkinTypeTest — 설문 플로우 (CP-SKIN-1)", () => {
  it("renders Q1 with its 4 options and the non-diagnosis note (#8)", async () => {
    await renderScreen();
    expect(await screen.findByText(/아무것도 안 바르면/)).toBeTruthy();
    expect(screen.getByText(/당기고 푸석해/)).toBeTruthy();
    expect(screen.getByText(/기름지고/)).toBeTruthy();
    expect(screen.getByText(/얼굴 전체가 번들/)).toBeTruthy();
    expect(screen.getByText(/편안해요/)).toBeTruthy();
    expect(screen.getByText(/진단이 아니에요/)).toBeTruthy();
  });

  it("walks Q1→Q2→Q3, posts the option codes, and shows the verdict", async () => {
    mockedPost.mockResolvedValue(res("combination", "none"));
    await renderScreen();
    await answerAll({ q1: /기름지고/, q2: /보습이 꼭 필요/, q3: /끄떡없어요/ });

    expect(mockedPost).toHaveBeenCalledWith({ q1: "B", q2: "A", q3: "C" });
    // CP-SKIN-3: 단정("~야/~다") 아닌 "~에 가까워" 톤.
    expect(await screen.findByText(/복합성에 가까워/)).toBeTruthy();
    expect(screen.getByText(/T존은 기름지고/)).toBeTruthy();
  });

  it("shows the sensitive line only when the flag is set", async () => {
    mockedPost.mockResolvedValue(res("dry", "mild"));
    await renderScreen();
    await answerAll({ q1: /당기고 푸석해/, q2: /가끔/, q3: /가끔/ });

    expect(await screen.findByText(/건성에 가까워/)).toBeTruthy();
    // 예민 플래그는 본문 줄이 아닌 작은 칩(태그)으로 노출.
    expect(screen.getByText(/자극에 예민한 편/)).toBeTruthy();
  });
});

describe("SkinTypeTest — 결과·루틴 (CP-SKIN-4)", () => {
  it("reveals the no-photo routine with weighted products behind the CTA", async () => {
    mockedPost.mockResolvedValue(res("oily", "none", "코스알엑스 약산성 굿모닝 젤"));
    await renderScreen();
    await answerAll({ q1: /얼굴 전체가 번들/, q2: /거의 없고/, q3: /끄떡없어요/ });

    fireEvent.click(await screen.findByText(/이 타입에 맞는 루틴 보기/));
    expect(await screen.findByText(/코스알엑스 약산성 굿모닝 젤/)).toBeTruthy();
  });

  // 사진 트랙 off(테스트 env = prod 기본, F-6): 업셀 브릿지는 v2 정밀 리포트로 간다.
  it("offers the precision bridge (정확도 업셀 → /test/precision, 사진 off)", async () => {
    mockedPost.mockResolvedValue(res("normal"));
    await renderScreen();
    await answerAll({ q1: /편안해요/, q2: /거의 없고/, q3: /끄떡없어요/ });

    fireEvent.click(await screen.findByText(/정밀 리포트로 더 정확하게/));
    expect(await screen.findByText("precision-probe")).toBeTruthy();
  });
});

describe("SkinTypeTest — 저장 결과 재진입·다시 해보기", () => {
  it("shows the stored verdict immediately and restarts on 다시 해보기", async () => {
    mockedGet.mockResolvedValue(res("oily", "strong"));
    await renderScreen();

    expect(await screen.findByText(/지성에 가까워/)).toBeTruthy();
    expect(mockedPost).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("다시"));
    expect(await screen.findByText(/아무것도 안 바르면/)).toBeTruthy();
  });

  it("falls back to the survey when the stored lookup fails (GET은 보너스)", async () => {
    mockedGet.mockRejectedValue(new Error("offline"));
    await renderScreen();
    expect(await screen.findByText(/아무것도 안 바르면/)).toBeTruthy();
  });
});

describe("SkinTypeTest — 제출 실패", () => {
  it("shows a retry that re-posts the same answers", async () => {
    mockedPost.mockRejectedValueOnce(new Error("network")).mockResolvedValue(res("dry"));
    await renderScreen();
    await answerAll({ q1: /당기고 푸석해/, q2: /보습이 꼭 필요/, q3: /끄떡없어요/ });

    await clickAsync(await screen.findByText(/다시 시도/));
    expect(await screen.findByText(/건성에 가까워/)).toBeTruthy();
    expect(mockedPost).toHaveBeenCalledTimes(2);
    expect(mockedPost).toHaveBeenLastCalledWith({ q1: "A", q2: "A", q3: "C" });
  });
});

describe("SkinTypeTest — 결과 공유 (CP-SKIN-3 바이럴 훅)", () => {
  it("uses navigator.share when available", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, share });
    mockedPost.mockResolvedValue(res("combination"));
    await renderScreen();
    await answerAll({ q1: /기름지고/, q2: /가끔/, q3: /끄떡없어요/ });

    await clickAsync(await screen.findByText("공유"));
    expect(share).toHaveBeenCalledOnce();
    expect(share.mock.calls[0][0].text).toMatch(/복합성/);
    vi.unstubAllGlobals();
  });

  it("falls back to clipboard copy when share is unavailable", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, share: undefined, clipboard: { writeText } });
    mockedPost.mockResolvedValue(res("dry"));
    await renderScreen();
    await answerAll({ q1: /당기고 푸석해/, q2: /보습이 꼭 필요/, q3: /끄떡없어요/ });

    await clickAsync(await screen.findByText("공유"));
    expect(await screen.findByText(/복사됨/)).toBeTruthy();
    expect(writeText).toHaveBeenCalledOnce();
    expect(writeText.mock.calls[0][0]).toMatch(/건성/);
    vi.unstubAllGlobals();
  });
});
