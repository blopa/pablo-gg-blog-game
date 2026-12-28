import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DialogBox from "@/components/DialogBox";
import { mockGamepad, mockReducedMotion } from "./helpers";

const base = { speaker: "Elder", text: "Hello there", label: "Conversation", continueLabel: "Continue" };
// 1000 / 50 = 20 ms per letter.
const props = { ...base, charsPerSecond: 50 };
const typedText = (container: HTMLElement) => container.querySelector("p[aria-hidden='true']")!.textContent;
const press = (key: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(window, { key, ...init });

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("DialogBox", () => {
  it("is a labelled dialog with the speaker's name and the whole line for screen readers", () => {
    render(<DialogBox {...props} />);
    const dialog = screen.getByRole("dialog", { name: "Conversation" });
    expect(dialog).toHaveTextContent("Elder");
    expect(dialog).toHaveAccessibleDescription("Hello there");
  });

  it("types the line one letter at a time", () => {
    const { container } = render(<DialogBox {...props} />);
    expect(typedText(container)).toBe("");
    act(() => vi.advanceTimersByTime(60));
    expect(typedText(container)).toBe("Hel");
    act(() => vi.advanceTimersByTime(1000));
    expect(typedText(container)).toBe("Hello there");
  });

  it("starts the next line from nothing", () => {
    const { container, rerender } = render(<DialogBox {...props} />);
    act(() => vi.advanceTimersByTime(1000));
    rerender(<DialogBox {...props} text="Bye" />);
    expect(typedText(container)).toBe("");
    act(() => vi.advanceTimersByTime(1000));
    expect(typedText(container)).toBe("Bye");
  });

  it("completes the line on the first press and moves on with the second", () => {
    const onAdvance = vi.fn();
    const { container } = render(<DialogBox {...props} onAdvance={onAdvance} />);
    act(() => vi.advanceTimersByTime(40));
    press(" ");
    expect(typedText(container)).toBe("Hello there");
    expect(onAdvance).not.toHaveBeenCalled();
    press(" ");
    expect(onAdvance).toHaveBeenCalledTimes(1);
  });

  it.each(["Enter", " ", "e", "E"])("advances with %j", (key) => {
    const onAdvance = vi.fn();
    render(<DialogBox {...props} onAdvance={onAdvance} />);
    press(key);
    press(key);
    expect(onAdvance).toHaveBeenCalledTimes(1);
  });

  it("ignores other keys, held keys and keys with a modifier", () => {
    const onAdvance = vi.fn();
    render(<DialogBox {...props} onAdvance={onAdvance} />);
    press("x");
    press("Enter", { repeat: true });
    press("Enter", { ctrlKey: true });
    press("Enter");
    press("Enter");
    expect(onAdvance).toHaveBeenCalledTimes(1);
  });

  it("still advances on a key the game already prevented: Phaser captures Space before the page sees it", () => {
    const onAdvance = vi.fn();
    render(<DialogBox {...props} onAdvance={onAdvance} />);
    for (let press = 0; press < 2; press++) {
      const event = new KeyboardEvent("keydown", { key: " ", cancelable: true });
      event.preventDefault();
      fireEvent(window, event);
    }
    expect(onAdvance).toHaveBeenCalledTimes(1);
  });

  it("completes the line and then moves on when it is clicked", () => {
    const onAdvance = vi.fn();
    const { container } = render(<DialogBox {...props} onAdvance={onAdvance} />);
    fireEvent.click(screen.getByRole("dialog"));
    expect(typedText(container)).toBe("Hello there");
    fireEvent.click(screen.getByRole("dialog"));
    expect(onAdvance).toHaveBeenCalledTimes(1);
  });

  it("shows the whole line at once, and moves on at the first press, with reduced motion", () => {
    const restore = mockReducedMotion(true);
    const onAdvance = vi.fn();
    const { container } = render(<DialogBox {...props} onAdvance={onAdvance} />);
    expect(typedText(container)).toBe("Hello there");
    press("Enter");
    expect(onAdvance).toHaveBeenCalledTimes(1);
    restore();
  });

  it("closes on Escape", () => {
    const onClose = vi.fn();
    render(<DialogBox {...props} onClose={onClose} />);
    press("Escape");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("moves focus into the box and gives it back when it goes away", () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();
    const { unmount } = render(<DialogBox {...props} />);
    expect(screen.getByRole("dialog")).toHaveFocus();
    unmount();
    expect(outside).toHaveFocus();
    outside.remove();
  });

  it("shows an expression icon next to the name, and no icon without one", () => {
    const { container, rerender } = render(<DialogBox {...props} expression="love" />);
    expect(container.querySelector("img")).toHaveAttribute("src", "/game/ui/expression_love.png");
    rerender(<DialogBox {...props} />);
    expect(container.querySelector("img")).toBeNull();
  });

  it("offers to continue only once the line is complete and there is somewhere to go", () => {
    const { container, rerender } = render(<DialogBox {...props} onAdvance={() => {}} />);
    expect(screen.queryByText("Continue")).toBeNull();
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByText("Continue")).toBeInTheDocument();
    rerender(<DialogBox {...props} />);
    expect(screen.queryByText("Continue")).toBeNull();
    expect(container).toBeTruthy();
  });

  it("keeps line breaks and uses the code look when text is marked as code", () => {
    const snippet = "const x = 1;\n  return x + 2;";
    const { container, rerender } = render(<DialogBox {...props} text={snippet} code />);
    act(() => vi.advanceTimersByTime(1000));
    const dialog = screen.getByRole("dialog", { name: "Conversation" });
    const visible = container.querySelector("p[aria-hidden='true']")!;
    const described = document.getElementById(dialog.getAttribute("aria-describedby")!)!;
    expect(visible.textContent).toBe(snippet);
    expect(described.textContent).toBe(snippet);
    expect(visible).toHaveClass("whitespace-pre-wrap", "font-mono", "text-sm", "break-words");

    rerender(<DialogBox {...props} text={snippet} code={false} />);
    const plain = container.querySelector("p[aria-hidden='true']")!;
    expect(plain).toHaveClass("whitespace-pre-wrap");
    expect(plain).not.toHaveClass("font-mono");
  });

  describe("as a question", () => {
    it("shows the answers only after the line is complete, and does not advance", () => {
      const onAdvance = vi.fn();
      render(
        <DialogBox {...props} onAdvance={undefined}>
          <button>Answer</button>
        </DialogBox>,
      );
      expect(screen.queryByText("Answer")).toBeNull();
      press("Enter");
      expect(screen.getByText("Answer")).toBeInTheDocument();
      press("Enter");
      expect(onAdvance).not.toHaveBeenCalled();
    });

    it("hands the keys to the answers once they show", () => {
      const onAdvance = vi.fn();
      render(
        <DialogBox {...props} onAdvance={onAdvance}>
          <button>Answer</button>
        </DialogBox>,
      );
      press("Enter");
      press("Enter");
      press("e");
      expect(onAdvance).not.toHaveBeenCalled();
    });

    it("leaves Enter, Space and E untouched once the answers show, so they can use them", () => {
      render(
        <DialogBox {...props}>
          <button>Answer</button>
        </DialogBox>,
      );
      press("Enter");
      for (const key of ["Enter", " ", "e"]) {
        const event = new KeyboardEvent("keydown", { key, cancelable: true });
        window.dispatchEvent(event);
        expect(event.defaultPrevented, key).toBe(false);
      }
    });
  });

  describe("with a gamepad", () => {
    it("completes the line and moves on with A, but not for a button already held", () => {
      const pad = mockGamepad({ a: true });
      const onAdvance = vi.fn();
      const { container } = render(<DialogBox {...props} onAdvance={onAdvance} />);
      act(() => vi.advanceTimersByTime(100));
      expect(typedText(container)).not.toBe("");
      expect(onAdvance).not.toHaveBeenCalled();

      pad.hold({});
      act(() => vi.advanceTimersByTime(50));
      pad.hold({ a: true });
      act(() => vi.advanceTimersByTime(50));
      expect(typedText(container)).toBe("Hello there");
      expect(onAdvance).not.toHaveBeenCalled();

      pad.hold({});
      act(() => vi.advanceTimersByTime(50));
      pad.hold({ a: true });
      act(() => vi.advanceTimersByTime(50));
      expect(onAdvance).toHaveBeenCalledTimes(1);
      pad.restore();
    });

    it("closes with B", () => {
      const pad = mockGamepad();
      const onClose = vi.fn();
      render(<DialogBox {...props} onClose={onClose} />);
      pad.hold({ b: true });
      act(() => vi.advanceTimersByTime(50));
      expect(onClose).toHaveBeenCalledTimes(1);
      pad.restore();
    });
  });
});
