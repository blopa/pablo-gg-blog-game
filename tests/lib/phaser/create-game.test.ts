import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEmitter, type GameEvents } from "@/lib/events";
import type { SaveStore } from "@/lib/save";
import { fitScreen } from "@/lib/screen";

type ScaleConfig = { mode: number; width: number; height: number; zoom: number };
type GameConfig = {
  parent: HTMLElement;
  pixelArt: boolean;
  scale: ScaleConfig;
  scene: unknown[];
};

const { created, MockGame } = vi.hoisted(() => {
  type MockInstance = {
    readonly config: GameConfig;
    isBooted: boolean;
    readonly registry: Map<string, unknown>;
    readonly scale: {
      width: number;
      height: number;
      zoom: number;
      setZoom: ReturnType<typeof vi.fn<(zoom: number) => void>>;
      resize: ReturnType<typeof vi.fn<(width: number, height: number) => void>>;
    };
    readonly events: {
      once: (name: string, fn: () => void) => void;
      emit: (name: string) => void;
    };
  };

  const created: MockInstance[] = [];

  class MockGame implements MockInstance {
    readonly config: GameConfig;
    isBooted = false;
    readonly registry = new Map<string, unknown>();
    readonly scale: MockInstance["scale"];
    private readonly onceHandlers = new Map<string, (() => void)[]>();
    readonly events: MockInstance["events"];

    constructor(config: GameConfig) {
      this.config = config;
      const { width, height, zoom } = config.scale;
      this.scale = {
        width,
        height,
        zoom,
        setZoom: vi.fn((nextZoom: number) => {
          this.scale.zoom = nextZoom;
        }),
        resize: vi.fn((nextWidth: number, nextHeight: number) => {
          this.scale.width = nextWidth;
          this.scale.height = nextHeight;
        }),
      };
      this.events = {
        once: (name: string, fn: () => void) => {
          const list = this.onceHandlers.get(name) ?? [];
          list.push(fn);
          this.onceHandlers.set(name, list);
        },
        emit: (name: string) => {
          const list = this.onceHandlers.get(name) ?? [];
          this.onceHandlers.delete(name);
          for (const fn of list) fn();
        },
      };
      created.push(this);
    }
  }

  return { created, MockGame };
});

vi.mock("phaser", () => ({
  default: {
    AUTO: 0,
    Scale: { NONE: 0 },
    Scene: class {},
    Game: MockGame,
  },
}));

import { createGame } from "@/lib/phaser/createGame";

const fakeSaves: SaveStore = {
  load: () => null,
  save: () => "saved",
  clear: () => {},
};

describe("createGame", () => {
  let rect = { width: 1152, height: 648 };
  let triggerObserver = () => {};
  let disconnect = vi.fn();
  const observed: Element[] = [];
  let parent: HTMLElement;

  beforeEach(() => {
    created.length = 0;
    observed.length = 0;
    rect = { width: 1152, height: 648 };
    disconnect = vi.fn();
    Object.defineProperty(window, "devicePixelRatio", { value: 1, configurable: true });
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          triggerObserver = callback;
        }
        observe(target: Element) {
          observed.push(target);
        }
        disconnect() {
          disconnect();
        }
      },
    );
    parent = document.createElement("div");
    parent.getBoundingClientRect = () =>
      ({ ...rect, top: 0, left: 0, right: rect.width, bottom: rect.height, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete (window as unknown as { __game?: unknown }).__game;
  });

  it("keeps the canvas at its native game size and scales it as a whole by an integer zoom", () => {
    const events = createEmitter<GameEvents>();
    createGame(parent, events, fakeSaves, "pt-br");

    expect(created).toHaveLength(1);
    const [game] = created;
    const expected = fitScreen(1152, 648, 1);
    expect(expected).toEqual({ pixel: 3, width: 384, height: 216 });
    expect(game.config.pixelArt).toBe(true);
    expect(game.config.scale).toEqual({ mode: 0, width: 384, height: 216, zoom: 3 });
    expect(Number.isInteger(game.config.scale.zoom * window.devicePixelRatio)).toBe(true);
    expect(game.registry.get("events")).toBe(events);
    expect(game.registry.get("saves")).toBe(fakeSaves);
    expect(game.registry.get("lang")).toBe("pt-br");
    expect(game.registry.get("store")).toBeDefined();
    expect(observed).toEqual([parent]);
  });

  it("resizes the canvas and zoom when the element changes once booted, and skips unchanged fits", () => {
    createGame(parent, undefined, fakeSaves);
    const [game] = created;

    // Resizes before Phaser finishes booting are ignored.
    rect = { width: 1920, height: 1080 };
    triggerObserver();
    expect(game.scale.setZoom).not.toHaveBeenCalled();
    expect(game.scale.resize).not.toHaveBeenCalled();

    // Once booted, a new element size updates zoom and native canvas dimensions.
    game.isBooted = true;
    rect = { width: 1280, height: 720 };
    triggerObserver();
    const fit = fitScreen(1280, 720, 1);
    expect(game.scale.setZoom).toHaveBeenCalledWith(fit.pixel);
    expect(game.scale.resize).toHaveBeenCalledWith(fit.width, fit.height);

    // Repeating with the same fit does not resize again.
    game.scale.setZoom.mockClear();
    game.scale.resize.mockClear();
    triggerObserver();
    expect(game.scale.setZoom).not.toHaveBeenCalled();
    expect(game.scale.resize).not.toHaveBeenCalled();

    // Also reacts to window resize events when dimensions change again (e.g. a 360x640 phone).
    rect = { width: 360, height: 640 };
    window.dispatchEvent(new Event("resize"));
    const phoneFit = fitScreen(360, 640, 1);
    expect(game.scale.setZoom).toHaveBeenCalledWith(phoneFit.pixel);
    expect(game.scale.resize).toHaveBeenCalledWith(phoneFit.width, phoneFit.height);
    expect(Number.isInteger(phoneFit.pixel * window.devicePixelRatio)).toBe(true);
  });

  it("stops watching the element when the game is destroyed", () => {
    createGame(parent, undefined, fakeSaves);
    const [game] = created;
    game.isBooted = true;

    game.events.emit("destroy");
    expect(disconnect).toHaveBeenCalledTimes(1);

    rect = { width: 1920, height: 1080 };
    window.dispatchEvent(new Event("resize"));
    expect(game.scale.setZoom).not.toHaveBeenCalled();
    expect(game.scale.resize).not.toHaveBeenCalled();
  });
});
