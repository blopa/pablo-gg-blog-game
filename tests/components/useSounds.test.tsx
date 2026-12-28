import { act, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import useSounds, { MUTED_KEY } from "@/components/useSounds";
import { type GameEvents, createEmitter } from "@/lib/events";
import * as soundPlayerModule from "@/lib/sound-player";
import type { SoundPlayer } from "@/lib/sound-player";
import type { Sounds } from "@/lib/sounds";

const sampleSounds: Sounds = {
  coin: [{ wave: "square", from: 660, ms: 60 }],
  select: [{ wave: "triangle", from: 500, ms: 40 }],
};

function makeMemoryStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => [...map.keys()][index] ?? null,
    removeItem: (key: string) => void map.delete(key),
    setItem: (key: string, value: string) => void map.set(key, value),
  };
}

function makeFakePlayer() {
  let muted = false;
  return {
    play: vi.fn<SoundPlayer["play"]>(),
    setMuted: vi.fn<SoundPlayer["setMuted"]>((next: boolean) => {
      muted = next;
    }),
    muted: () => muted,
    resume: vi.fn<SoundPlayer["resume"]>(),
    loop: vi.fn<SoundPlayer["loop"]>(),
    hold: vi.fn<SoundPlayer["hold"]>(),
    dispose: vi.fn<SoundPlayer["dispose"]>(),
  };
}

let players: ReturnType<typeof makeFakePlayer>[];

beforeEach(() => {
  players = [];
  vi.spyOn(soundPlayerModule, "createSoundPlayer").mockImplementation(() => {
    const player = makeFakePlayer();
    players.push(player);
    return player;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useSounds", () => {
  it("does not create a player when sounds is null and creates one once sounds arrive", () => {
    const events = createEmitter<GameEvents>();
    const storage = makeMemoryStorage();
    const { result, rerender } = renderHook(
      ({ sounds }: { sounds: Sounds | null }) => useSounds(events, sounds, storage),
      { initialProps: { sounds: null as Sounds | null } },
    );

    expect(players).toHaveLength(0);
    expect(() => {
      result.current.play("coin");
      events.emit("sfx", { name: "coin" });
    }).not.toThrow();

    rerender({ sounds: sampleSounds });
    expect(players).toHaveLength(1);

    result.current.play("coin");
    expect(players[0].play).toHaveBeenCalledWith("coin");
  });

  it("plays valid sfx events with pitch and ignores unknown names", () => {
    const events = createEmitter<GameEvents>();
    const storage = makeMemoryStorage();
    renderHook(() => useSounds(events, sampleSounds, storage));

    events.emit("sfx", { name: "coin", pitch: 1.25 });
    events.emit("sfx", { name: "select" });
    events.emit("sfx", { name: "not_a_real_sound" });

    expect(players[0].play).toHaveBeenCalledTimes(2);
    expect(players[0].play).toHaveBeenNthCalledWith(1, "coin", { pitch: 1.25 });
    expect(players[0].play).toHaveBeenNthCalledWith(2, "select", undefined);
  });

  it("calls resume once on the first pointerdown or keydown of the window", () => {
    const events = createEmitter<GameEvents>();
    const storage = makeMemoryStorage();
    const { unmount } = renderHook(() => useSounds(events, sampleSounds, storage));

    expect(players[0].resume).not.toHaveBeenCalled();
    fireEvent.pointerDown(window);
    expect(players[0].resume).toHaveBeenCalledTimes(1);

    // Subsequent events do not call resume again.
    fireEvent.pointerDown(window);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(players[0].resume).toHaveBeenCalledTimes(1);
    unmount();

    // Keydown also unlocks when it comes first.
    const events2 = createEmitter<GameEvents>();
    renderHook(() => useSounds(events2, sampleSounds, storage));
    fireEvent.keyDown(window, { key: "a" });
    expect(players[1].resume).toHaveBeenCalledTimes(1);
    fireEvent.pointerDown(window);
    expect(players[1].resume).toHaveBeenCalledTimes(1);
  });

  it("reads and persists muted state under pablo-gg-game-muted and tolerates failing or null storage", () => {
    const events = createEmitter<GameEvents>();
    const storage = makeMemoryStorage({ [MUTED_KEY]: "true" });
    const { result } = renderHook(() => useSounds(events, sampleSounds, storage));

    expect(result.current.muted).toBe(true);
    expect(players[0].setMuted).toHaveBeenCalledWith(true);

    act(() => result.current.toggle());
    expect(result.current.muted).toBe(false);
    expect(players[0].setMuted).toHaveBeenLastCalledWith(false);
    expect(storage.getItem(MUTED_KEY)).toBe("false");

    act(() => result.current.toggle());
    expect(result.current.muted).toBe(true);
    expect(storage.getItem(MUTED_KEY)).toBe("true");

    // Null storage and throwing storage never throw.
    const { result: noStore } = renderHook(() => useSounds(events, sampleSounds, null));
    expect(noStore.current.muted).toBe(false);
    act(() => noStore.current.toggle());
    expect(noStore.current.muted).toBe(true);

    const brokenStorage: Storage = {
      length: 0,
      clear: () => {
        throw new Error("blocked");
      },
      getItem: () => {
        throw new Error("blocked");
      },
      key: () => null,
      removeItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    const { result: broken } = renderHook(() => useSounds(events, sampleSounds, brokenStorage));
    expect(broken.current.muted).toBe(false);
    expect(() => act(() => broken.current.toggle())).not.toThrow();
    expect(broken.current.muted).toBe(true);
  });

  it("disposes the player and cleans up listeners on unmount", () => {
    const events = createEmitter<GameEvents>();
    const storage = makeMemoryStorage();
    const { unmount } = renderHook(() => useSounds(events, sampleSounds, storage));

    unmount();
    expect(players[0].dispose).toHaveBeenCalledTimes(1);

    fireEvent.pointerDown(window);
    events.emit("sfx", { name: "coin" });
    expect(players[0].resume).not.toHaveBeenCalled();
    expect(players[0].play).not.toHaveBeenCalled();
  });

  it("keeps the rain going as loud as the game says, also in a player that comes later", () => {
    const events = createEmitter<GameEvents>();
    const { rerender } = renderHook(({ sounds }: { sounds: Sounds | null }) => useSounds(events, sounds, makeMemoryStorage()), { initialProps: { sounds: null as Sounds | null } });
    events.emit("ambience", { name: "rain", level: 0.4 });
    rerender({ sounds: sampleSounds });
    expect(players[0].loop).toHaveBeenCalledWith("rain", 0.4);
    events.emit("ambience", { name: "rain", level: 0 });
    expect(players[0].loop).toHaveBeenLastCalledWith("rain", 0);
    events.emit("ambience", { name: "coin", level: 1 });
    expect(players[0].loop).toHaveBeenCalledTimes(2);
  });

  it("is quiet while the tab is hidden", () => {
    const events = createEmitter<GameEvents>();
    const { unmount } = renderHook(() => useSounds(events, sampleSounds, makeMemoryStorage()));
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    fireEvent(document, new Event("visibilitychange"));
    expect(players[0].hold).toHaveBeenLastCalledWith(true);
    hidden.mockReturnValue(false);
    fireEvent(document, new Event("visibilitychange"));
    expect(players[0].hold).toHaveBeenLastCalledWith(false);
    unmount();
    fireEvent(document, new Event("visibilitychange"));
    expect(players[0].hold).toHaveBeenCalledTimes(2);
  });
});
