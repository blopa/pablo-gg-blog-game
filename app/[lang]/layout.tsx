import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import "../globals.css";
import { cssImageVars } from "@/lib/asset-base";
import { fontVariables } from "@/lib/fonts";
import { hasLocale, hreflang, locales } from "@/lib/i18n";
import { SITE_URL } from "@/lib/site";

export const dynamicParams = false;

export function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

// Relative urls in the pages' metadata (canonical, hreflang) resolve against where the game is published.
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  authors: [{ name: "Pablo Montenegro", url: "https://pablo.gg" }],
};

export const viewport: Viewport = { themeColor: "#212121" };

// The stylesheet draws its pictures with var(--img-*) (lib/asset-base.ts): they are set here, on <html>, so the urls
// carry the base path and the boxes are there in the page rendered at build time, before any JavaScript runs.
export default async function RootLayout({ children, params }: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();

  return (
    <html lang={hreflang[lang]} className={fontVariables} style={cssImageVars() as CSSProperties}>
      <body>{children}</body>
    </html>
  );
}
