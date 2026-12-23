// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// Find and replace are CodeMirror's panel (regex, case, whole word); go to line is ours,
// for IntelliJ's `line:column` (FR-3).

import { openSearchPanel, search } from "@codemirror/search";
import {
  EditorSelection,
  type Extension,
  StateEffect,
  StateField,
  type Text,
} from "@codemirror/state";
import { type Command, EditorView, type Panel, showPanel } from "@codemirror/view";
import { en } from "@srctool/tend-shared";

/** `12` or `12:5`, one-based, held inside the document; undefined for anything else. */
export function positionOf(doc: Text, input: string): number | undefined {
  const match = /^\s*(\d+)(?:\s*:\s*(\d+))?\s*$/.exec(input);
  if (!match) return undefined;
  const line = doc.line(Math.min(Math.max(Number(match[1]), 1), doc.lines));
  return line.from + Math.min(Math.max(Number(match[2] ?? 1) - 1, 0), line.length);
}

const showGoToLine = StateEffect.define<boolean>();

function panel(view: EditorView): Panel {
  const dom = document.createElement("div");
  dom.className = "cm-goto";
  const label = dom.appendChild(document.createElement("label"));
  label.textContent = `${en.editor.goToLine} `;
  const input = label.appendChild(document.createElement("input"));
  input.className = "cm-textfield";
  const close = () => {
    view.dispatch({ effects: showGoToLine.of(false) });
    view.focus();
  };
  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "Enter") {
      event.preventDefault();
      const at = positionOf(view.state.doc, input.value);
      if (at === undefined) return;
      view.dispatch({
        selection: EditorSelection.cursor(at),
        effects: EditorView.scrollIntoView(at, { y: "center" }),
        userEvent: "select",
      });
      close();
    }
  });
  return { dom, mount: () => input.focus() };
}

const goToLinePanel = StateField.define<boolean>({
  create: () => false,
  update(open, tr) {
    for (const effect of tr.effects) if (effect.is(showGoToLine)) return effect.value;
    return open;
  },
  provide: (field) => showPanel.from(field, (open) => (open ? panel : null)),
});

export const goToLine: Command = (view) => {
  view.dispatch({ effects: showGoToLine.of(true) });
  view.dom.querySelector<HTMLInputElement>(".cm-goto input")?.focus();
  return true;
};

export const find: Command = openSearchPanel;

export const replace: Command = (view) => {
  openSearchPanel(view);
  view.dom.querySelector<HTMLInputElement>(".cm-search input[name=replace]")?.focus();
  return true;
};

export const searchSupport: Extension = [
  search({ top: true }),
  goToLinePanel,
  // IntelliJ's ⌥⇧click adds a caret; ⌘click is kept for Go to Declaration (M2).
  EditorView.clickAddsSelectionRange.of((event) => event.altKey && event.shiftKey),
];
