// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { bracketMatching, indentUnit } from "@codemirror/language";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { DEFAULTS, type Prefs } from "@srctool/tend-shared";

import { editorKeymap, platform } from "./actions/keymap.js";
import { searchSupport } from "./actions/search.js";
import { languageFor } from "./language.js";
import { croftTheme } from "./theme.js";

const theme = new Compartment();
const settings = new Compartment();

function fromPrefs({ fontSize, fontFamily, tabSize }: Prefs): Extension {
  return [
    EditorState.tabSize.of(tabSize),
    indentUnit.of(" ".repeat(tabSize)),
    EditorView.theme({
      "&": { fontSize: `${fontSize}px` },
      ...(fontFamily ? { ".cm-scroller": { fontFamily: `${fontFamily}, monospace` } } : {}),
    }),
  ];
}

export interface EditorOptions {
  filename: string;
  dark: boolean;
}

export function editorExtensions(opts: EditorOptions): Extension[] {
  return [
    lineNumbers(),
    highlightActiveLine(),
    highlightActiveLineGutter(),
    history(),
    drawSelection(),
    bracketMatching(),
    highlightSelectionMatches(),
    EditorState.allowMultipleSelections.of(true),
    searchSupport,
    editorKeymap(platform()),
    keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap]),
    languageFor(opts.filename),
    theme.of(croftTheme(opts.dark)),
    settings.of(fromPrefs(DEFAULTS)),
  ];
}

export function createEditor(parent: HTMLElement, doc: string, opts: EditorOptions): EditorView {
  return new EditorView({
    parent,
    state: EditorState.create({ doc, extensions: editorExtensions(opts) }),
  });
}

/** Swaps the theme in place, so cursor and scroll stay where they are. */
export function setDark(view: EditorView, dark: boolean): void {
  view.dispatch({ effects: theme.reconfigure(croftTheme(dark)) });
}

export function setPrefs(view: EditorView, prefs: Prefs): void {
  view.dispatch({ effects: settings.reconfigure(fromPrefs(prefs)) });
}
