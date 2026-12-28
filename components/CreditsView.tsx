"use client";

import type { Credit } from "@/lib/credits";
import { fill, localize } from "@/lib/text";
import type { Locale } from "@/lib/i18n";
import MenuList from "./MenuList";
import type { GameStrings } from "@/lib/strings";

/**
 * The credits, one entry per line of content/credits.json: the name opens its page in a new tab (so the
 * game stays where it is), with what it was used for and its license under it. A menu like the others: the
 * keyboard and the gamepad move and open, and the last item closes.
 */
export default function CreditsView({ credits, lang, labels, onClose }: { credits: Credit[]; lang: Locale; labels: Pick<GameStrings, "credits" | "credits_license" | "credits_hint" | "close">; onClose: () => void }) {
  const items = credits.map((credit) => ({
    id: `credit:${credit.name}`,
    label: credit.name,
    href: credit.url,
    external: true,
    detail: [localize(credit.what, lang), credit.license ? fill(labels.credits_license, { license: localize(credit.license, lang) }) : "", labels.credits_hint].filter(Boolean).join(" · "),
  }));
  return <MenuList label={labels.credits} items={[...items, { id: "close", label: labels.close }]} onSelect={(id) => id === "close" && onClose()} />;
}
