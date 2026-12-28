import type { ItemCatalog } from "@/lib/items";
import type { Dialog } from "@/lib/dialog/types";

export const t = (en: string, ptBr = `${en} (pt)`) => ({ en, "pt-br": ptBr });

export const items: ItemCatalog = {
  herb: { id: "herb", name: t("Herb"), description: t("A herb"), icon: "ui/plant.png", stackable: true },
  basket: { id: "basket", name: t("Basket"), description: t("A basket"), icon: "ui/basket.png", stackable: false },
  coin: { id: "coin", name: t("Coin"), description: t("A coin"), icon: "ui/hammer.png", stackable: true },
};

/** A dialogue that uses every node type. */
export const elder: Dialog = {
  id: "elder",
  speaker: t("Elder"),
  start: "entry",
  nodes: {
    entry: {
      type: "branch",
      cases: [
        { if: { flag: "elder.done" }, next: "thanks_again" },
        { if: { flag: "met_elder" }, next: "back" },
      ],
      else: "intro",
    },
    intro: { type: "say", text: t("Hello."), expression: "chat", next: "met" },
    met: { type: "effect", effects: [{ type: "set_flag", flag: "met_elder" }, { type: "add_counter", counter: "talks", amount: 1 }], next: "menu" },
    back: { type: "say", text: t("Back again?"), next: "menu" },
    thanks_again: { type: "say", text: t("Thanks again."), speaker: t("Grateful elder"), next: "done" },
    menu: {
      type: "choice",
      text: t("What now?"),
      options: [
        { text: t("Who are you?"), next: "who" },
        { text: t("I have an herb"), if: { item: "herb" }, ifFalse: "disable", next: "ask" },
        { text: t("Secret"), if: { and: [{ flag: "met_elder" }, { not: { flag: "elder.done" } }, { or: [{ counter: "talks", atLeast: 5 }, { item: "coin", atLeast: 2 }] }] }, next: "who" },
        { text: t("Bye"), next: "done" },
      ],
    },
    who: { type: "say", text: t("The elder."), next: "menu" },
    ask: { type: "request_item", text: t("Give me an herb."), item: "herb", count: 2, onRight: "right", onWrong: "wrong", onCancel: "cancel" },
    right: { type: "effect", effects: [{ type: "give_item", item: "coin", count: 3 }, { type: "complete_quest", quest: "herbs" }, { type: "set_flag", flag: "elder.done" }, { type: "heal", amount: "full" }], next: "thanks" },
    thanks: { type: "say", text: t("Thank you."), next: "done" },
    wrong: { type: "say", text: t("Not that."), next: "menu" },
    cancel: { type: "say", text: t("No rush."), next: "menu" },
    done: { type: "end" },
  },
};
