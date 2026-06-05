/**
 * Intake submit-failure handling (§9-A "no dead end").
 *
 * Regression guard for the silent-catch bug: when the q3 submit (postIntake) fails, the
 * old code swallowed the error and stranded the user on q3 with ZERO feedback (looked like
 * "the survey won't proceed"). The questionnaire is the FIRST required API call, so a dead
 * backend / transient 5xx must surface a recoverable message — never a silent dead end.
 *
 * api + router are mocked so the test is network-free and deterministic.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { copy } from "../copy";

const mockPostIntake = vi.fn();
const mockPostConvert = vi.fn();

vi.mock("../api", () => ({
  postIntake: (answers: unknown) => mockPostIntake(answers),
  postConvert: (id: string) => mockPostConvert(id),
}));

import Intake from "./Intake";

function renderIntake() {
  return render(
    <MemoryRouter>
      <Intake />
    </MemoryRouter>,
  );
}

// Walk q1 -> q2 -> q3, then tap the given q3 time option (which triggers submit()).
function answerThroughQ3() {
  fireEvent.click(screen.getByText(copy.intake.q1.options[0].label)); // 피부
  fireEvent.click(screen.getByText(copy.intake.q2.options[1].label)); // 세수·기본만
  fireEvent.click(screen.getByText(copy.intake.q3.options[1].label)); // 5분쯤
}

beforeEach(() => {
  mockPostIntake.mockReset();
  mockPostConvert.mockReset();
});

describe("Intake submit failure (§9-A no dead end)", () => {
  it("surfaces a recoverable error and stays on q3 when submit fails (not silent)", async () => {
    mockPostIntake.mockRejectedValue(new Error("backend down"));
    renderIntake();
    answerThroughQ3();

    // the error message is shown (the bug: nothing appeared)
    expect(await screen.findByText(copy.intake.submitError)).toBeTruthy();
    // and we did NOT advance to the bridge
    expect(screen.queryByText(copy.bridge.head)).toBeNull();
    // q3 options are still present so the user can retry
    expect(screen.getByText(copy.intake.q3.options[1].label)).toBeTruthy();
  });

  it("retry after a failure proceeds to the bridge", async () => {
    mockPostIntake
      .mockRejectedValueOnce(new Error("transient"))
      .mockResolvedValueOnce({
        id: "intake-1",
        inferred_axis: "skin",
        converted_to_selfie: false,
        bridge_copy_key: "skin",
      });
    renderIntake();
    answerThroughQ3();

    // first attempt failed -> error visible
    await screen.findByText(copy.intake.submitError);

    // re-tap the same option -> second call resolves -> bridge appears
    fireEvent.click(screen.getByText(copy.intake.q3.options[1].label));
    expect(await screen.findByText(copy.bridge.head)).toBeTruthy();
    await waitFor(() => expect(mockPostIntake).toHaveBeenCalledTimes(2));
  });
});
