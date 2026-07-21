// 리커트 5점 컴포넌트 — 3요소(context/statement/anchors) 전부 렌더(F-3), 탭=선택.
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import LikertScale from "./LikertScale";

const PROPS = {
  context: "아침 세안 후 아무것도 안 바르고 3시간 뒤",
  statement: "T존(이마·코)에 기름이 눈에 띄게 돈다",
  anchors: { "1": "오히려 당기고 푸석하다", "5": "기름종이가 흥건할 정도" },
  scaleLabels: { "1": "전혀 아니다", "5": "정확히 그렇다" },
};

describe("LikertScale", () => {
  it("context·statement·anchors 3요소를 전부 렌더한다(F-3)", () => {
    render(<LikertScale {...PROPS} onSelect={() => {}} />);
    expect(screen.getByText(PROPS.context)).toBeInTheDocument();
    expect(screen.getByText(PROPS.statement)).toBeInTheDocument();
    expect(screen.getByText(/오히려 당기고 푸석하다/)).toBeInTheDocument();
    expect(screen.getByText(/기름종이가 흥건할 정도/)).toBeInTheDocument();
  });

  it("5개 선택지, 공통 라벨은 1·5 아래에만", () => {
    render(<LikertScale {...PROPS} onSelect={() => {}} />);
    expect(screen.getAllByRole("radio")).toHaveLength(5);
    expect(screen.getByText("전혀 아니다")).toBeInTheDocument();
    expect(screen.getByText("정확히 그렇다")).toBeInTheDocument();
  });

  it("탭 1회로 raw 값이 그대로 올라간다(반전 없음 — F-2)", () => {
    const onSelect = vi.fn();
    render(<LikertScale {...PROPS} onSelect={onSelect} />);
    fireEvent.click(screen.getByRole("radio", { name: /^4점/ }));
    expect(onSelect).toHaveBeenCalledWith(4);
  });
});
