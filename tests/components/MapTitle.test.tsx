import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MapTitle, { MAP_TITLE_MS } from "@/components/MapTitle";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("MapTitle", () => {
  it("announces the place title in a status live region without blocking pointer events", () => {
    const { container } = render(<MapTitle title="The Square" />);
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("The Square");
    expect(status).toHaveClass("pointer-events-none");
    expect(container.querySelectorAll("p")).toHaveLength(1);
  });

  it("shows the optional line above the title, in reading order for screen readers", () => {
    render(<MapTitle title="Writing a static blog" above="The Stack" />);
    const status = screen.getByRole("status");
    const lines = status.querySelectorAll("p");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toHaveTextContent("The Stack");
    expect(lines[1]).toHaveTextContent("Writing a static blog");
    expect(status).toHaveTextContent("The StackWriting a static blog");
  });

  it(`stays for ${MAP_TITLE_MS} ms and then disappears`, () => {
    const { container } = render(<MapTitle title="The Square" />);
    act(() => vi.advanceTimersByTime(MAP_TITLE_MS - 1));
    expect(screen.getByRole("status")).toHaveTextContent("The Square");

    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByRole("status")).toBeNull();
    expect(container).toBeEmptyDOMElement();
  });

  it("starts a fresh timer when remounted with a new key", () => {
    const { rerender } = render(<MapTitle key={1} title="First Place" />);
    act(() => vi.advanceTimersByTime(MAP_TITLE_MS));
    expect(screen.queryByRole("status")).toBeNull();

    rerender(<MapTitle key={2} title="Second Place" above="The Queue" />);
    expect(screen.getByRole("status")).toHaveTextContent("Second Place");
    expect(screen.getByText("The Queue")).toBeInTheDocument();

    act(() => vi.advanceTimersByTime(MAP_TITLE_MS - 1));
    expect(screen.getByRole("status")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("says once that it was shown, and not when it went away early", () => {
    const onDone = vi.fn();
    const { unmount } = render(<MapTitle title="The Square" onDone={onDone} />);
    act(() => vi.advanceTimersByTime(MAP_TITLE_MS * 3));
    expect(onDone).toHaveBeenCalledTimes(1);
    unmount();
    render(<MapTitle title="The Square" onDone={onDone} />).unmount();
    act(() => vi.advanceTimersByTime(MAP_TITLE_MS * 3));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("clears its timer when unmounted early", () => {
    const { unmount } = render(<MapTitle title="The Square" />);
    unmount();
    expect(() => act(() => vi.advanceTimersByTime(MAP_TITLE_MS * 2))).not.toThrow();
  });
});
