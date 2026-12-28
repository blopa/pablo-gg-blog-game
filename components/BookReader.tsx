"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { GameApiError, type PostDetail, type PostSummary, fetchPost, fetchPostIndex } from "@/lib/api";
import { formatPostDate } from "@/lib/journal";
import { type MenuAction, MENU_DIRECTIONS } from "@/lib/controls";
import { readPad } from "@/lib/input";
import { fill } from "@/lib/text";
import type { Locale } from "@/lib/i18n";
import { onBlog } from "@/lib/site";
import BookMarkdown from "./BookMarkdown";
import { useControls, useKeys } from "./ControlsContext";
import { LoadError } from "./Journal";
import { LayerProvider, PANEL_SCREEN, useFocusTrap, useOverlayLayer } from "./overlayLayer";
import useGamepad from "./useGamepad";
import type { GameStrings } from "@/lib/strings";

type Props = {
  /** The id of the post (post-ids.ts), whatever the language of the page. */
  postId: string;
  lang: Locale;
  labels: GameStrings;
  onClose: () => void;
  /** The posts found so far, newest first: the book leafs through them. */
  found?: readonly { id: string; title: string }[];
  onTurn?: (postId: string) => void;
  /** Called when the end of the post was on screen. */
  onRead?: (postId: string) => void;
  /** Where each post was left (pixels from the top), kept by whoever keeps the book: it opens there again. */
  bookmarks?: Map<string, number>;
};

type Load =
  | { status: "loading"; summary?: PostSummary }
  | { status: "ready"; post: PostDetail }
  | { status: "error"; error: GameApiError; summary?: PostSummary };

/** Pixels moved by an arrow key, and per second by a full push of the stick. */
const LINE = 56;
const STICK_SPEED = 700;
/** The end counts as seen this close to it (pixels), and a post too short to scroll after this long (ms). */
const END = 24;
const SHORT_POST_MS = 2500;

const NO_POSTS: readonly { id: string; title: string }[] = [];

/**
 * Reads a blog post in the game. The post comes from the copy of the blog the game carries (api.ts) and its markdown is rendered
 * in the browser (BookMarkdown). It scrolls with the arrows, Page Up and Page Down, Space (Shift+Space
 * goes up), Home and End, or the stick and d-pad. Left and right turn to the next post found. Escape or B
 * close it, and "Read on the blog" opens the real page in a new tab. It remembers where a post was left.
 */
export default function BookReader({ postId, lang, labels, onClose, found = NO_POSTS, onTurn, onRead, bookmarks }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const isTop = useOverlayLayer();
  const is = useKeys();
  const controls = useControls();
  useFocusTrap(root, isTop);
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const index = await fetchPostIndex(lang);
      const summary = index.get(postId)?.summary;
      if (!summary) throw new GameApiError("invalid", `The blog has no post "${postId}"`);
      if (!cancelled) setLoad({ status: "loading", summary });
      const post = await fetchPost(summary.api);
      if (!cancelled) setLoad({ status: "ready", post });
    })().catch((error) => {
      if (cancelled) return;
      setLoad((now) => ({
        status: "error",
        error: error instanceof GameApiError ? error : new GameApiError("network", String(error)),
        summary: now.status === "loading" ? now.summary : undefined,
      }));
    });
    return () => {
      cancelled = true;
    };
  }, [postId, lang, attempt]);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    root.current?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, []);

  const retry = () => {
    setLoad({ status: "loading" });
    setAttempt((count) => count + 1);
  };

  const position = found.findIndex((entry) => entry.id === postId);
  const newer = position > 0 ? found[position - 1] : undefined;
  const older = position >= 0 ? found[position + 1] : undefined;
  const live = useRef({ onClose, onTurn, onRead, newer, older });
  useEffect(() => {
    live.current = { onClose, onTurn, onRead, newer, older };
  });
  const turn = (to: "newer" | "older") => {
    const post = live.current[to];
    if (post) live.current.onTurn?.(post.id);
  };

  // How far down the post the player is, and whether its end was on screen.
  const [progress, setProgress] = useState(0);
  const finished = useRef(false);
  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    live.current.onRead?.(postId);
  }, [postId]);
  const onScroll = () => {
    const page = scroller.current;
    if (!page || load.status !== "ready") return;
    bookmarks?.set(postId, page.scrollTop);
    const left = page.scrollHeight - page.clientHeight;
    setProgress(left <= 0 ? 100 : Math.min(100, Math.round((page.scrollTop / left) * 100)));
    if (page.scrollTop >= left - END) finish();
  };
  const ready = load.status === "ready";
  useEffect(() => {
    const page = scroller.current;
    if (!ready || !page) return;
    page.scrollTop = bookmarks?.get(postId) ?? 0;
    // A post that fits on the page never scrolls. Its pictures get a moment to load before that is believed.
    const timer = setTimeout(() => {
      if (page.scrollHeight - page.clientHeight > END) return;
      setProgress(100);
      finish();
    }, SHORT_POST_MS);
    return () => clearTimeout(timer);
  }, [ready, postId, bookmarks, finish]);

  const scrollBy = (top: number) => scroller.current?.scrollBy({ top, behavior: "auto" });
  const page = () => (scroller.current?.clientHeight ?? 400) * 0.9;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || !isTop()) return;
      const { key } = event;
      if (is("cancel", event)) {
        if (event.repeat) return;
        live.current.onClose();
      } else if (is("menu_down", event)) scrollBy(LINE);
      else if (is("menu_up", event)) scrollBy(-LINE);
      else if (is("menu_left", event)) {
        if (!event.repeat) turn("newer");
      } else if (is("menu_right", event)) {
        if (!event.repeat) turn("older");
      } else if (key === "PageDown") scrollBy(page());
      else if (key === "PageUp") scrollBy(-page());
      else if (key === " ") scrollBy(event.shiftKey ? -page() : page());
      else if (key === "Home") scroller.current?.scrollTo({ top: 0, behavior: "auto" });
      else if (key === "End") scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "auto" });
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isTop, is]);

  // The stick and the d-pad scroll smoothly, by how far they are pushed.
  useEffect(() => {
    let last = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const seconds = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!isTop()) return;
      const { move } = readPad<MenuAction>(navigator.getGamepads?.()[0], controls.menu, MENU_DIRECTIONS);
      if (move.y !== 0) scrollBy(move.y * STICK_SPEED * seconds);
    }, 16);
    return () => clearInterval(timer);
  }, [isTop, controls]);

  useGamepad({ cancel: () => live.current.onClose(), left: () => turn("newer"), right: () => turn("older") }, true, isTop);

  const summary = load.status === "ready" ? load.post : load.summary;
  return (
    <LayerProvider value={isTop}>
      <div className={`${PANEL_SCREEN} bg-neutral/70 p-2 sm:p-4`}>
        <div
          ref={root}
          role="dialog"
          aria-modal="true"
          aria-label={summary?.title ?? labels.book}
          tabIndex={-1}
          className="pixel-frame flex h-full max-h-[52rem] w-full max-w-3xl flex-col bg-base-100 px-4 font-sans py-3 text-base-content outline-none sm:px-6 sm:py-4"
        >
          <header className="flex items-center gap-2 pb-2">
            <h2 className="min-w-0 flex-1 truncate text-sm font-bold sm:text-base">{summary?.title ?? labels.book}</h2>
            {summary && (
              <a href={onBlog(summary.url)} target="_blank" rel="noreferrer" className="btn btn-sm btn-primary">
                {labels.read_on_blog} ↗
              </a>
            )}
            <button type="button" className="btn btn-sm" onClick={onClose}>
              {labels.close}
            </button>
          </header>

          <div aria-hidden="true" data-progress={progress} className="h-1 bg-base-300">
            <div className="h-full bg-primary" style={{ width: `${progress}%` }} />
          </div>

          <div ref={scroller} onScroll={onScroll} tabIndex={0} role="region" aria-label={summary?.title ?? labels.book} aria-busy={load.status === "loading"} className="flex-1 overflow-y-auto py-3 pr-2 outline-offset-2">
            {load.status === "loading" && (
              <p role="status" className="py-8 text-center">
                {labels.book_loading}
              </p>
            )}
            {load.status === "error" && <LoadError labels={labels} error={load.error} onRetry={retry} />}
            {load.status === "ready" && (
              <article>
                <h3 className="text-xl font-bold">{load.post.title}</h3>
                {load.post.subtitle && <p className="opacity-70">{load.post.subtitle}</p>}
                <p className="mb-4 text-xs opacity-70">
                  {formatPostDate(load.post.date, lang)} · {fill(labels.min_read, { minutes: load.post.readingTime })}
                </p>
                <div className="post-content">
                  <BookMarkdown content={load.post.content} postUrl={onBlog(load.post.url)} labels={labels} />
                </div>
              </article>
            )}
          </div>

          {(newer || older) && (
            <nav aria-label={labels.journal_posts} className="flex items-center justify-between gap-3 border-t border-base-300 pt-2">
              {newer ? (
                <button type="button" className="btn btn-sm min-w-0 flex-1 justify-start" title={newer.title} onClick={() => turn("newer")}>
                  <span aria-hidden="true">←</span>
                  <span className="sr-only">{labels.book_newer}: </span>
                  <span className="truncate font-normal">{newer.title}</span>
                </button>
              ) : (
                <span className="flex-1" />
              )}
              <span className="shrink-0 text-xs opacity-70">
                {position + 1}/{found.length}
              </span>
              {older ? (
                <button type="button" className="btn btn-sm min-w-0 flex-1 justify-end" title={older.title} onClick={() => turn("older")}>
                  <span className="sr-only">{labels.book_older}: </span>
                  <span className="truncate font-normal">{older.title}</span>
                  <span aria-hidden="true">→</span>
                </button>
              ) : (
                <span className="flex-1" />
              )}
            </nav>
          )}
        </div>
      </div>
    </LayerProvider>
  );
}
