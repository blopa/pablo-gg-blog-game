"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { type GameApiError } from "@/lib/api";
import { formatPostDate, journalPosts } from "@/lib/journal";
import type { NamedConditions } from "@/lib/dialog/types";
import { type QuestCatalog, questEntries } from "@/lib/quests";
import { readFlag } from "@/lib/post-ids";
import { type GameState, hasFlag } from "@/lib/state";
import { fill, localize } from "@/lib/text";
import type { Locale } from "@/lib/i18n";
import { useKeys } from "./ControlsContext";
import { LayerProvider, PANEL_SCREEN, useFocusTrap, useOverlayLayer } from "./overlayLayer";
import type { BlogState } from "./useBlog";
import { apiErrorText } from "./useBlog";
import useGamepad from "./useGamepad";
import type { GameStrings } from "@/lib/strings";

type Props = {
  labels: GameStrings;
  lang: Locale;
  state: GameState;
  /** The quest definitions (content/quests): titles, descriptions and goals. */
  quests: QuestCatalog;
  conditions?: NamedConditions;
  blog: BlogState;
  /** The name of a category in the page's language. */
  categoryLabel: (category: string) => string;
  onOpenPost: (id: string) => void;
  onRetry: () => void;
  onClose: () => void;
};

type Tab = "posts" | "quests";

/**
 * The journal: the posts found so far, by category, newest first, with a counter; and the quests. Arrows
 * (or the d-pad) move, left and right change the tab, Enter or A open the post in the book, Escape, J or B
 * close. Posts still locked are not named anywhere, only counted.
 */
export default function Journal({ labels, lang, state, quests: catalog, conditions, blog, categoryLabel, onOpenPost, onRetry, onClose }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const isTop = useOverlayLayer();
  const is = useKeys();
  useFocusTrap(root, isTop);
  const listId = useId();
  const [tab, setTab] = useState<Tab>("posts");
  const [current, setCurrent] = useState(0);

  const posts = useMemo(() => (blog.status === "ready" ? journalPosts(state, blog.index) : null), [state, blog]);
  const quests = useMemo(() => questEntries(state, catalog, conditions), [state, catalog, conditions]);
  const flat = useMemo(() => posts?.groups.flatMap((group) => group.posts) ?? [], [posts]);
  const selected = Math.min(current, Math.max(0, flat.length - 1));

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    root.current?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, []);

  useEffect(() => {
    document.getElementById(`${listId}-${selected}`)?.scrollIntoView?.({ block: "nearest" });
  }, [listId, selected, tab]);

  const live = useRef({ tab, flat, selected, blog, onOpenPost, onRetry, onClose });
  useEffect(() => {
    live.current = { tab, flat, selected, blog, onOpenPost, onRetry, onClose };
  });

  const step = (by: number) => {
    const { flat: list, tab: now } = live.current;
    if (now === "posts" && list.length > 0) setCurrent((value) => Math.min(list.length - 1, Math.max(0, Math.min(value, list.length - 1) + by)));
  };
  const switchTab = () => setTab((value) => (value === "posts" ? "quests" : "posts"));
  const activate = () => {
    const { tab: now, flat: list, selected: index, blog: data, onOpenPost: open, onRetry: retry } = live.current;
    if (now !== "posts") return;
    if (data.status === "error") retry();
    else if (list[index]) open(list[index].id);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || !isTop()) return;
      if (is("menu_up", event)) step(-1);
      else if (is("menu_down", event)) step(1);
      else if (is("menu_left", event) || is("menu_right", event)) switchTab();
      else if (is("confirm", event) && !event.repeat) activate();
      else if ((is("cancel", event) || is("journal", event)) && !event.repeat) live.current.onClose();
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isTop, is]);

  useGamepad(
    { up: () => step(-1), down: () => step(1), left: switchTab, right: switchTab, confirm: activate, cancel: () => live.current.onClose(), journal: () => live.current.onClose() },
    true,
    isTop,
  );

  const tabs: { id: Tab; label: string }[] = [
    { id: "posts", label: labels.journal_posts },
    { id: "quests", label: labels.journal_quests },
  ];

  // Where each post sits in the flat list the cursor moves over.
  const positions = new Map(flat.map((entry, position) => [entry.id, position]));
  return (
    <LayerProvider value={isTop}>
      <div className={`${PANEL_SCREEN} bg-neutral/60 p-3`}>
        <div ref={root} role="dialog" aria-modal="true" aria-label={labels.journal} tabIndex={-1} className="pixel-box pixel-box-light flex max-h-full w-full max-w-2xl flex-col text-sm outline-none">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div role="tablist" aria-label={labels.tabs} className="flex gap-1">
              {tabs.map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  id={`${listId}-tab-${id}`}
                  aria-selected={tab === id}
                  aria-controls={`${listId}-panel`}
                  tabIndex={-1}
                  onClick={() => setTab(id)}
                  className={`px-3 py-1 font-bold outline-offset-1 ${tab === id ? "bg-[var(--game-select)] outline-2 outline-[var(--game-focus)]" : "opacity-70"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            {tab === "posts" && posts && (
              <p className="font-bold" aria-live="polite">
                {fill(labels.journal_found, { found: posts.found, total: posts.total })}
              </p>
            )}
            <button type="button" className="btn btn-sm" onClick={onClose}>
              {labels.close}
            </button>
          </div>

          <div id={`${listId}-panel`} role="tabpanel" aria-labelledby={`${listId}-tab-${tab}`} className="min-h-24 overflow-y-auto pr-1">
            {tab === "posts" ? (
              <PostsPanel
                labels={labels}
                lang={lang}
                blog={blog}
                posts={posts}
                selected={selected}
                listId={listId}
                categoryLabel={categoryLabel}
                positions={positions}
                isRead={(id) => hasFlag(state, readFlag(id))}
                onSelect={setCurrent}
                onOpen={onOpenPost}
                onRetry={onRetry}
              />
            ) : (
              <QuestsPanel labels={labels} lang={lang} quests={quests} />
            )}
          </div>
        </div>
      </div>
    </LayerProvider>
  );
}

function PostsPanel({
  labels,
  lang,
  blog,
  posts,
  selected,
  listId,
  categoryLabel,
  positions,
  isRead,
  onSelect,
  onOpen,
  onRetry,
}: {
  labels: GameStrings;
  lang: Locale;
  blog: BlogState;
  posts: ReturnType<typeof journalPosts> | null;
  selected: number;
  listId: string;
  categoryLabel: (category: string) => string;
  positions: Map<string, number>;
  isRead: (id: string) => boolean;
  onSelect: (index: number) => void;
  onOpen: (id: string) => void;
  onRetry: () => void;
}) {
  if (blog.status === "loading") return <p role="status" className="py-6 text-center text-[var(--game-ink-dim)]">{labels.loading_posts}</p>;
  if (blog.status === "error") return <LoadError labels={labels} error={blog.error} onRetry={onRetry} />;
  if (!posts || posts.found === 0) return <p className="py-6 text-center text-[var(--game-ink-dim)]">{labels.journal_no_posts}</p>;

  return (
    <div role="listbox" aria-label={labels.journal_posts} aria-activedescendant={`${listId}-${selected}`} className="flex flex-col gap-2">
      {posts.groups.map((group) => (
        <div key={group.category} role="group" aria-label={categoryLabel(group.category)}>
          <h3 aria-hidden="true" className="mb-1 text-xs font-bold tracking-wide text-[var(--game-ink-dim)] uppercase">
            {categoryLabel(group.category)}
          </h3>
          <div className="flex flex-col gap-1">
            {group.posts.map((entry) => {
              const position = positions.get(entry.id) ?? 0;
              const { summary } = entry;
              return (
                <div
                  key={entry.id}
                  id={`${listId}-${position}`}
                  role="option"
                  aria-selected={position === selected}
                  onMouseEnter={() => onSelect(position)}
                  onClick={() => onOpen(entry.id)}
                  className={`cursor-pointer px-2 py-1 ${position === selected ? "bg-[var(--game-select)] outline-2 -outline-offset-2 outline-[var(--game-focus)]" : ""}`}
                >
                  <p className="font-bold">{summary.title}</p>
                  {summary.subtitle && <p className="text-[var(--game-ink-dim)]">{summary.subtitle}</p>}
                  <p className="text-xs text-[var(--game-ink-dim)]">
                    {formatPostDate(summary.date, lang)} · {fill(labels.min_read, { minutes: summary.readingTime })}
                    {!isRead(entry.id) && <span className="font-bold text-[var(--game-ink)]"> · {labels.unread}</span>}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/** A readable name for a quest the catalog does not know (one removed since the save, or the quest of a post since deleted): "elder_herb" is "Elder herb". */
const fallbackName = (id: string) => {
  const words = id.replace(/^post\./, "").replace(/[_.-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

function QuestsPanel({ labels, lang, quests }: { labels: GameStrings; lang: Locale; quests: ReturnType<typeof questEntries> }) {
  if (quests.length === 0) return <p className="py-6 text-center text-[var(--game-ink-dim)]">{labels.journal_no_quests}</p>;
  return (
    <ul aria-label={labels.journal_quests} className="flex flex-col gap-2">
      {quests.map(({ id, status, quest, objectives, ready }) => (
        <li key={id} className="px-2 py-1">
          <div className="flex items-center justify-between gap-2">
            <span className={status === "done" ? "line-through opacity-70" : "font-bold"}>{quest ? localize(quest.title, lang) : fallbackName(id)}</span>
            <span className="text-xs text-[var(--game-ink-dim)]">{status === "done" ? labels.quest_done : ready ? labels.quest_ready : labels.quest_active}</span>
          </div>
          {quest && status === "active" && <p className="text-[var(--game-ink-dim)]">{localize(quest.description, lang)}</p>}
          {objectives.length > 0 && (
            <ul aria-label={labels.quest_objectives} className="mt-1 flex flex-col gap-0.5 text-xs">
              {objectives.map((objective) => (
                <li key={objective.text.en} className={objective.done ? "opacity-70" : ""}>
                  <span aria-hidden="true">{objective.done ? "☑" : "☐"} </span>
                  <span className={objective.done ? "line-through" : ""}>{localize(objective.text, lang)}</span>
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The sentence for a failed request, and a button to try again. */
export function LoadError({ labels, error, onRetry }: { labels: GameStrings; error: GameApiError; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-2 py-6 text-center">
      <p>{apiErrorText(error, labels)}</p>
      <button type="button" className="btn btn-sm btn-primary" onClick={onRetry}>
        {labels.retry}
      </button>
    </div>
  );
}
