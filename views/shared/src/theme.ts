// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

export type Mode = "light" | "dark";
export type SyntaxRole =
  | "text"
  | "comment"
  | "keyword"
  | "string"
  | "number"
  | "type"
  | "function"
  | "property"
  | "operator";

/** Atom One, used where the host sets no token. */
export const FALLBACK: Record<Mode, Record<string, string>> = {
  light: {
    "--camo-color-surface": "#fafafa",
    "--camo-color-on-surface": "#383a42",
    "--camo-color-on-surface-variant": "#696c77",
    "--camo-color-outline-variant": "#dbdbdc",
    "--camo-color-surface-container-high": "#e5e5e6",
    "--camo-color-primary": "#4078f2",
  },
  dark: {
    "--camo-color-surface": "#282c34",
    "--camo-color-on-surface": "#abb2bf",
    "--camo-color-on-surface-variant": "#8b919e",
    "--camo-color-outline-variant": "#3a3f4b",
    "--camo-color-surface-container-high": "#2c313a",
    "--camo-color-primary": "#528bff",
  },
};

/** Atom One's hues; the ones under 4.5:1 on their surface are darkened or lightened to pass. */
export const syntax: Record<Mode, Record<SyntaxRole, string>> = {
  light: {
    text: "#383a42",
    comment: "#717276",
    keyword: "#a626a4",
    string: "#40813f",
    number: "#986801",
    type: "#9b6a01",
    function: "#3a6cdb",
    property: "#c2493e",
    operator: "#017aad",
  },
  dark: {
    text: "#abb2bf",
    comment: "#8e939c",
    keyword: "#c678dd",
    string: "#98c379",
    number: "#d19a66",
    type: "#e5c07b",
    function: "#61afef",
    property: "#e1727a",
    operator: "#56b6c2",
  },
};

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two `#rrggbb` colours. */
export function contrast(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

export function isDark(tokens: Record<string, string>): boolean {
  const surface = tokens["--camo-color-surface"];
  return surface?.startsWith("#") === true && luminance(surface) < 0.2;
}

/** Sets the host's `--camo-*` tokens on `el`, so CSS follows a theme change by itself. */
export function applyTheme(el: HTMLElement, tokens: Record<string, string>): void {
  for (const [name, value] of Object.entries(tokens)) {
    if (name.startsWith("--camo-")) el.style.setProperty(name, value);
  }
}
