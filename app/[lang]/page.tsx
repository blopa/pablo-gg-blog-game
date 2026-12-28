import type { Metadata } from "next";
import { notFound } from "next/navigation";
import GameView from "@/components/GameView";
import { categoryNames, readBlog } from "@/lib/blog";
import { hasLocale, hreflang, locales } from "@/lib/i18n";
import { loadGameStrings } from "@/lib/strings";

export async function generateMetadata({ params }: PageProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const t = loadGameStrings(lang);
  return {
    title: t.title,
    description: t.description,
    keywords: t.keywords.split(", "),
    alternates: {
      canonical: `${lang}/`,
      languages: { ...Object.fromEntries(locales.map((l) => [hreflang[l], `${l}/`])), "x-default": "en/" },
    },
    openGraph: { title: t.title, description: t.description, type: "website", locale: hreflang[lang].replace("-", "_") },
    // Not announced anywhere yet: the game is still being built. Remove this when it is.
    robots: { index: false },
  };
}

export default async function GamePage({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const names = categoryNames(await readBlog());
  const categories = Object.fromEntries(Object.entries(names).map(([id, name]) => [id, name[lang]]));
  return <GameView strings={loadGameStrings(lang)} categories={categories} locale={lang} />;
}
