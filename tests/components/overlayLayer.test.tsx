import { act, fireEvent, render, screen } from "@testing-library/react";
import { useEffect, useRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { LayerProvider, layerCount, useFocusTrap, useIsTopLayer, useLayerCount, useOverlayLayer } from "@/components/overlayLayer";

function Layer({ name, log }: { name: string; log: string[] }) {
  const isTop = useOverlayLayer();
  return (
    <LayerProvider value={isTop}>
      <button onClick={() => log.push(`${name}:${isTop()}`)}>{name}</button>
      <Child name={name} log={log} />
    </LayerProvider>
  );
}
function Child({ name, log }: { name: string; log: string[] }) {
  const isTop = useIsTopLayer();
  return <button onClick={() => log.push(`${name}-child:${isTop()}`)}>{name}-child</button>;
}
function Count() {
  return <p data-testid="count">{useLayerCount()}</p>;
}

describe("the overlay stack", () => {
  it("counts the overlays that are open, and starts empty", () => {
    expect(layerCount()).toBe(0);
    const { rerender, unmount } = render(<Count />);
    expect(screen.getByTestId("count")).toHaveTextContent("0");
    rerender(
      <>
        <Count />
        <Layer name="a" log={[]} />
      </>,
    );
    expect(screen.getByTestId("count")).toHaveTextContent("1");
    unmount();
    expect(layerCount()).toBe(0);
  });

  it("makes only the last overlay to open the top one, and gives the top back when it closes", () => {
    const log: string[] = [];
    const view = render(
      <>
        <Layer name="pause" log={log} />
        <Layer name="journal" log={log} />
      </>,
    );
    fireEvent.click(screen.getByText("pause"));
    fireEvent.click(screen.getByText("journal"));
    expect(log).toEqual(["pause:false", "journal:true"]);

    log.length = 0;
    view.rerender(<Layer name="pause" log={log} />);
    fireEvent.click(screen.getByText("pause"));
    expect(log).toEqual(["pause:true"]);
  });

  it("passes the overlay's place down to the components inside it", () => {
    const log: string[] = [];
    render(
      <>
        <Layer name="under" log={log} />
        <Layer name="over" log={log} />
      </>,
    );
    fireEvent.click(screen.getByText("under-child"));
    fireEvent.click(screen.getByText("over-child"));
    expect(log).toEqual(["under-child:false", "over-child:true"]);
  });

  it("is true for a component outside any overlay", () => {
    function Probe() {
      return <p data-testid="top">{String(useIsTopLayer()())}</p>;
    }
    render(<Probe />);
    expect(screen.getByTestId("top")).toHaveTextContent("true");
  });

  it("is no longer anyone's top once unmounted", () => {
    const grab = vi.fn();
    function Grab({ onTop }: { onTop: (isTop: () => boolean) => void }) {
      const isTop = useOverlayLayer();
      useEffect(() => onTop(isTop), [isTop, onTop]);
      return null;
    }
    const { unmount } = render(<Grab onTop={grab} />);
    const isTop = grab.mock.calls[0][0] as () => boolean;
    expect(isTop()).toBe(true);
    unmount();
    expect(isTop()).toBe(false);
  });
});

describe("useFocusTrap", () => {
  function Trap({ top = true }: { top?: boolean }) {
    const root = useRef<HTMLDivElement>(null);
    useFocusTrap(root, () => top);
    return (
      <div>
        <button>outside</button>
        <div ref={root} tabIndex={-1} data-testid="root">
          <button>first</button>
          <button>last</button>
        </div>
      </div>
    );
  }
  const tab = (shiftKey = false) => {
    const event = new KeyboardEvent("keydown", { key: "Tab", shiftKey, cancelable: true });
    act(() => void window.dispatchEvent(event));
    return event;
  };

  it("wraps Tab from the last element to the first, and Shift+Tab the other way", () => {
    render(<Trap />);
    screen.getByText("last").focus();
    expect(tab().defaultPrevented).toBe(true);
    expect(screen.getByText("first")).toHaveFocus();
    expect(tab(true).defaultPrevented).toBe(true);
    expect(screen.getByText("last")).toHaveFocus();
  });

  it("pulls focus that is outside into the overlay", () => {
    render(<Trap />);
    screen.getByText("outside").focus();
    tab();
    expect(screen.getByText("first")).toHaveFocus();
  });

  it("lets Tab move normally in the middle", () => {
    render(<Trap />);
    screen.getByText("first").focus();
    expect(tab().defaultPrevented).toBe(false);
  });

  it("does nothing while it is not the top overlay", () => {
    render(<Trap top={false} />);
    screen.getByText("outside").focus();
    expect(tab().defaultPrevented).toBe(false);
    expect(screen.getByText("outside")).toHaveFocus();
  });
});
