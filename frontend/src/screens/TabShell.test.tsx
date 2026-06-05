/** TabShell smoke — 하단 3탭(홈/기록/프로필)이 렌더되고 children을 감싼다. */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { TabShell } from "./TabShell";

describe("TabShell", () => {
  it("renders the three bottom tabs and the wrapped content", () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <TabShell>
          <div>content-here</div>
        </TabShell>
      </MemoryRouter>,
    );
    expect(screen.getByText("홈")).toBeTruthy();
    expect(screen.getByText("기록")).toBeTruthy();
    expect(screen.getByText("프로필")).toBeTruthy();
    expect(screen.getByText("content-here")).toBeTruthy();
  });

  it("marks the active tab via aria-current", () => {
    render(
      <MemoryRouter initialEntries={["/progress"]}>
        <TabShell>
          <div>x</div>
        </TabShell>
      </MemoryRouter>,
    );
    const active = screen.getByText("기록").closest("button");
    expect(active?.getAttribute("aria-current")).toBe("page");
  });
});
