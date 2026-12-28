"use client";

import { useCallback, useEffect, useState } from "react";
import { GameApiError, type PostIndex, fetchPostIndex } from "@/lib/api";
import type { Locale } from "@/lib/i18n";

export type BlogState =
  | { status: "loading" }
  | { status: "ready"; index: PostIndex }
  | { status: "error"; error: GameApiError };

/** The blog's post list for the language of the page, fetched once (api.ts caches it). `retry` asks again after an error. */
export default function useBlog(lang: Locale): { blog: BlogState; retry: () => void } {
  const [blog, setBlog] = useState<BlogState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetchPostIndex(lang).then(
      (index) => !cancelled && setBlog({ status: "ready", index }),
      (error) => !cancelled && setBlog({ status: "error", error: error instanceof GameApiError ? error : new GameApiError("network", String(error)) }),
    );
    return () => {
      cancelled = true;
    };
  }, [lang, attempt]);

  const retry = useCallback(() => {
    setBlog({ status: "loading" });
    setAttempt((count) => count + 1);
  }, []);
  return { blog, retry };
}

/** The sentence for an API error, from the game's labels. */
export function apiErrorText(
  error: GameApiError,
  labels: { error_network: string; error_not_found: string; error_generic: string },
): string {
  if (error.kind === "network") return labels.error_network;
  if (error.kind === "not_found") return labels.error_not_found;
  return labels.error_generic;
}
