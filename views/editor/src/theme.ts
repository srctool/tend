// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { FALLBACK, type Mode, syntax } from "@srctool/tend-shared";

/** Surfaces come from the host's tokens through CSS variables; syntax colours are Atom One. */
export function croftTheme(dark: boolean): Extension {
  const mode: Mode = dark ? "dark" : "light";
  const token = (name: string) => `var(${name}, ${FALLBACK[mode][name]})`;
  const surface = token("--camo-color-surface");
  const text = token("--camo-color-on-surface");
  const dim = token("--camo-color-on-surface-variant");
  const raised = token("--camo-color-surface-container-high");
  const accent = token("--camo-color-primary");
  const c = syntax[mode];
  return [
    EditorView.theme(
      {
        "&": { color: text, backgroundColor: surface },
        ".cm-content": { caretColor: accent },
        ".cm-cursor, .cm-dropCursor": { borderLeftColor: accent },
        "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground":
          { backgroundColor: `color-mix(in srgb, ${accent} 30%, transparent)` },
        ".cm-gutters": { backgroundColor: surface, color: dim, border: "none" },
        ".cm-activeLine": { backgroundColor: `color-mix(in srgb, ${raised} 50%, transparent)` },
        ".cm-activeLineGutter": { backgroundColor: raised },
        ".cm-panels": { backgroundColor: raised, color: text },
        ".cm-goto": { padding: "4px 8px" },
        ".cm-textfield, .cm-button": {
          background: surface,
          color: text,
          border: `1px solid ${dim}`,
        },
        ".cm-searchMatch": { backgroundColor: `color-mix(in srgb, ${accent} 25%, transparent)` },
        ".cm-searchMatch-selected": { outline: `1px solid ${accent}` },
      },
      { dark },
    ),
    syntaxHighlighting(
      HighlightStyle.define([
        { tag: t.comment, color: c.comment, fontStyle: "italic" },
        { tag: [t.keyword, t.modifier], color: c.keyword },
        { tag: [t.string, t.regexp], color: c.string },
        { tag: [t.number, t.bool, t.atom], color: c.number },
        { tag: [t.typeName, t.className, t.namespace], color: c.type },
        { tag: [t.function(t.variableName), t.function(t.propertyName)], color: c.function },
        { tag: [t.propertyName, t.attributeName, t.meta], color: c.property },
        { tag: t.operator, color: c.operator },
        { tag: t.tagName, color: c.property },
        { tag: t.heading, color: c.property, fontWeight: "bold" },
        { tag: [t.link, t.url], color: c.function, textDecoration: "underline" },
        { tag: t.emphasis, fontStyle: "italic" },
        { tag: t.strong, fontWeight: "bold" },
      ]),
    ),
  ];
}
