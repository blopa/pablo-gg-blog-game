import { render, renderHook, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ControlsContext, setFallbackControls, useControls, useKeys } from "@/components/ControlsContext";
import { realUiData } from "./helpers";

const { controls } = realUiData();

describe("ControlsContext", () => {
  it("gives the overlays the bindings the game provides", () => {
    const rebound = { ...controls, world: { ...controls.world, pause: { keys: ["P"], pad: ["start"] } } };
    const { result } = renderHook(() => useKeys(), { wrapper: ({ children }) => <ControlsContext.Provider value={rebound}>{children}</ControlsContext.Provider> });
    expect(result.current("pause", { key: "p" })).toBe(true);
    expect(result.current("pause", { key: "Escape" })).toBe(false);
  });

  it("matches a key to an action of either context, in either case", () => {
    const { result } = renderHook(() => useKeys());
    expect(result.current("attack", { key: "z" })).toBe(true);
    expect(result.current("confirm", { key: "Enter" })).toBe(true);
    expect(result.current("confirm", { key: "z" })).toBe(false);
  });

  it("falls back to the bindings the tests set when nothing provides any, and refuses to guess when there are none", () => {
    expect(renderHook(() => useControls()).result.current.world.attack.keys).toEqual(["Z", "X"]);
    setFallbackControls(null);
    function Probe() {
      useControls();
      return <p>ok</p>;
    }
    expect(() => render(<Probe />)).toThrow("No key bindings");
    expect(screen.queryByText("ok")).toBeNull();
    setFallbackControls(controls);
  });
});
