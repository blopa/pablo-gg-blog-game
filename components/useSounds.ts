"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Emitter, GameEvents } from "@/lib/events";
import { type SoundPlayer, createSoundPlayer } from "@/lib/sound-player";
import { LOOPING_SOUNDS, SOUND_NAMES, type SoundName, type Sounds } from "@/lib/sounds";

export const MUTED_KEY = "pablo-gg-game-muted";

const KNOWN_SOUNDS: ReadonlySet<string> = new Set(SOUND_NAMES);

function resolveStorage(storage: Storage | null | undefined): Storage | null {
  if (storage !== undefined) return storage;
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

function readMuted(storage: Storage | null | undefined): boolean {
  try {
    const raw = resolveStorage(storage)?.getItem(MUTED_KEY);
    return raw === "true" || raw === "1";
  } catch {
    return false;
  }
}

function writeMuted(storage: Storage | null | undefined, muted: boolean): void {
  try {
    resolveStorage(storage)?.setItem(MUTED_KEY, String(muted));
  } catch {
    // Ignore storage failures (private mode, quota, blocked cookies).
  }
}

/**
 * Wires the Web Audio sound player to the game's event bus: plays every known "sfx" event,
 * resumes audio on the first pointerdown/keydown, persists muted state, and disposes on unmount.
 */
export function useSounds(
  events: Emitter<GameEvents>,
  sounds: Sounds | null,
  storage?: Storage | null,
): { muted: boolean; toggle: () => void; play: (name: SoundName) => void } {
  const [muted, setMuted] = useState<boolean>(() => readMuted(storage));
  const mutedRef = useRef(muted);
  const storageRef = useRef(storage);
  const playerRef = useRef<SoundPlayer | null>(null);
  /** The loops the game wants going, for a player that comes after they were asked for. */
  const loopsRef = useRef(new Map<SoundName, number>());

  useEffect(() => {
    storageRef.current = storage;
  }, [storage]);

  useEffect(() => {
    if (!sounds) {
      playerRef.current = null;
      return;
    }
    const player = createSoundPlayer(sounds);
    player.setMuted(mutedRef.current);
    playerRef.current = player;
    for (const [name, level] of loopsRef.current) player.loop(name, level);

    const unlock = () => {
      player.resume();
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    // The rain does not go on in a tab nobody is looking at.
    const onVisibility = () => player.hold(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      document.removeEventListener("visibilitychange", onVisibility);
      if (playerRef.current === player) playerRef.current = null;
      player.dispose();
    };
  }, [sounds]);

  useEffect(() => {
    return events.on("sfx", ({ name, pitch }) => {
      if (!KNOWN_SOUNDS.has(name)) return;
      playerRef.current?.play(name as SoundName, pitch !== undefined ? { pitch } : undefined);
    });
  }, [events]);

  useEffect(() => {
    return events.on("ambience", ({ name, level }) => {
      const loop = LOOPING_SOUNDS.find((known) => known === name);
      if (!loop) return;
      loopsRef.current.set(loop, level);
      playerRef.current?.loop(loop, level);
    });
  }, [events]);

  const toggle = useCallback(() => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMuted(next);
    playerRef.current?.setMuted(next);
    writeMuted(storageRef.current, next);
  }, []);

  const play = useCallback((name: SoundName) => {
    if (!KNOWN_SOUNDS.has(name)) return;
    playerRef.current?.play(name);
  }, []);

  return { muted, toggle, play };
}

export default useSounds;
