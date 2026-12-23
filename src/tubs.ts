// The tub's stripe colours. The window, the pop-up and the manual page all read
// this list, so the page can never show a colour the app doesn't have.

import type { Theme } from "./api";

export type TubColor = "blue" | "red" | "cheddar" | "butter" | "mint" | "lilac" | "rose";

export const TUBS: { id: TubColor; name: string; light: string; dark: string }[] = [
  { id: "blue", name: "Blue", light: "#5490cd", dark: "#3a6aa8" },
  { id: "red", name: "Classic red", light: "#d23a28", dark: "#b8392a" },
  { id: "cheddar", name: "Cheddar", light: "#f08a2c", dark: "#c76c1d" },
  { id: "butter", name: "Butter", light: "#f5c02e", dark: "#bf921a" },
  { id: "mint", name: "Mint", light: "#2fa37c", dark: "#2b8a69" },
  { id: "lilac", name: "Lilac", light: "#9a72e8", dark: "#7a57c4" },
  { id: "rose", name: "Rose", light: "#e96f9b", dark: "#b94f77" },
];

export const tubOf = (id: TubColor) => TUBS.find((t) => t.id === id) ?? TUBS[0];

/** Puts the stripes on the page. */
export function paint(id: TubColor, theme: Theme) {
  const st = document.documentElement.style;
  st.setProperty("--s1", tubOf(id)[theme]);
  // The alarm flashes red, which a red tub would hide.
  st.setProperty("--flash", id === "red" ? "var(--gold)" : "var(--berry)");
}
