import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import AxisSpectrum from "./AxisSpectrum";

const axis = {
  axis_name: "유분 균형", first_label: "지성", second_label: "건성",
  pole: "O", sum: 58, strength_band: "strong_first", strength_label: "매우 강함",
};

describe("AxisSpectrum", () => {
  it("축 이름·양극 라벨·강도 라벨을 보여준다", () => {
    render(<AxisSpectrum axis={axis} />);
    expect(screen.getByText("유분 균형")).toBeInTheDocument();
    expect(screen.getByText("지성")).toBeInTheDocument();
    expect(screen.getByText("건성")).toBeInTheDocument();
    expect(screen.getByText("매우 강함")).toBeInTheDocument();
  });

  it("숫자 합(sum)을 화면에 노출하지 않는다", () => {
    render(<AxisSpectrum axis={axis} />);
    expect(screen.queryByText("58")).not.toBeInTheDocument();
  });

  it("강도 밴드에 따라 활성 극(첫 라벨)을 굵게 강조한다", () => {
    render(<AxisSpectrum axis={axis} />);
    expect(screen.getByText("지성")).toHaveStyle({ fontWeight: 700 });
    expect(screen.getByText("건성")).toHaveStyle({ fontWeight: 600 });
  });
});
