import type { Locale } from "@/lib/i18n";
import { blogHome } from "@/lib/site";
import type { GameStrings } from "@/lib/strings";
import GameCanvas from "./GameCanvas";
import type { CategoryNames } from "./GameOverlays";

/**
 * The page: the game fills the window, with a way back to the blog. `strings` are the game's own words (content/i18n),
 * `categories` what the blog calls its categories in the page's language.
 */
export default function GameView({ strings: t, categories, locale }: { strings: GameStrings; categories: CategoryNames; locale: Locale }) {
  return (
    <div className="fixed inset-0 z-30 bg-neutral">
      <h1 className="sr-only">{t.title}</h1>
      <GameCanvas lang={locale} labels={t} categories={categories} />
      <a href={blogHome(locale)} className="btn btn-sm absolute top-3 left-3 border-base-300 bg-base-100/80 backdrop-blur">
        {t.back}
      </a>
    </div>
  );
}
