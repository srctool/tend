// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { bracketMatching } from "@codemirror/language";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view";

import { languageFor } from "./language.js";
import { croftTheme } from "./theme.js";

const theme = new Compartment();

export interface EditorOptions {
  filename: string;
  dark: boolean;
}

export function createEditor(parent: HTMLElement, doc: string, opts: EditorOptions): EditorView {
  return new EditorView({
    parent,
    state: EditorState.create({
      doc,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        history(),
        drawSelection(),
        bracketMatching(),
        highlightSelectionMatches(),
        EditorState.allowMultipleSelections.of(true),
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap]),
        languageFor(opts.filename),
        theme.of(croftTheme(opts.dark)),
      ],
    }),
  });
}

/** Swaps the theme in place, so cursor and scroll stay where they are. */
export function setDark(view: EditorView, dark: boolean): void {
  view.dispatch({ effects: theme.reconfigure(croftTheme(dark)) });
}
