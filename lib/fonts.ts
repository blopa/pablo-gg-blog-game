import { Press_Start_2P, Roboto, Roboto_Mono } from "next/font/google";

/** The text of the posts, in the book. */
export const roboto = Roboto({
  variable: "--font-roboto",
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "700"],
});

/** The code in them. */
export const robotoMono = Roboto_Mono({
  variable: "--font-roboto-mono",
  subsets: ["latin"],
});

/** The pixel font of the game's menus. */
export const pressStart = Press_Start_2P({
  variable: "--font-press-start",
  subsets: ["latin", "latin-ext"],
  weight: "400",
});

export const fontVariables = `${roboto.variable} ${robotoMono.variable} ${pressStart.variable}`;
