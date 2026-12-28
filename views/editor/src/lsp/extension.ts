// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// Completion, hover, problems and Reformat Code (FR-18) for a file with a language server.

import { autocompletion, type CompletionContext } from "@codemirror/autocomplete";
import { lintGutter, nextDiagnostic, previousDiagnostic, setDiagnostics } from "@codemirror/lint";
import { EditorState, type Extension, Prec } from "@codemirror/state";
import { type EditorView, hoverTooltip, keymap } from "@codemirror/view";

import type { Lsp } from "./client.js";
import {
  changesOf,
  hoverText,
  offsetOf,
  positionOf,
  problemsOf,
  suggestionsOf,
} from "./convert.js";

export function lspExtensions(uri: string, lsp: Lsp): Extension {
  const complete = async (context: CompletionContext) => {
    const word = context.matchBefore(/[\p{L}\p{N}_$]*/u);
    const from = word?.from ?? context.pos;
    const dot = context.state.sliceDoc(Math.max(from - 1, 0), from) === ".";
    if (!context.explicit && from === context.pos && !dot) return null;
    const { doc } = context.state;
    const found = suggestionsOf(
      await lsp.request(uri, "textDocument/completion", {
        position: positionOf(doc, context.pos),
      }),
    );
    if (context.aborted || found.length === 0) return null;
    return {
      from,
      options: found
        .sort((a, b) => a.sortText.localeCompare(b.sortText))
        .map(({ label, insert, range, detail, type }) => ({
          label,
          ...(detail ? { detail } : {}),
          ...(type ? { type } : {}),
          // A server may replace from before the word, such as a `.` turned into `?.`.
          apply: (view: EditorView, _: unknown, at: number, to: number) => {
            const start = range ? Math.min(offsetOf(doc, range.start), at) : at;
            view.dispatch({
              changes: { from: start, to, insert },
              selection: { anchor: start + insert.length },
              userEvent: "input.complete",
            });
          },
        })),
    };
  };
  const source = [{ autocomplete: complete }];

  const reformat = (view: EditorView) => {
    const { doc } = view.state;
    void lsp
      .request(uri, "textDocument/formatting", {
        options: { tabSize: view.state.tabSize, insertSpaces: true },
      })
      .then((edits) => {
        // Edits for a text that has moved on would land in the wrong places.
        if (view.state.doc !== doc) return;
        const changes = changesOf(doc, edits);
        if (changes.length > 0) view.dispatch({ changes, userEvent: "input.format" });
      });
    return true;
  };

  return [
    EditorState.languageData.of(() => source),
    autocompletion(),
    lintGutter(),
    hoverTooltip(async (view, pos) => {
      const text = hoverText(
        await lsp.request(uri, "textDocument/hover", {
          position: positionOf(view.state.doc, pos),
        }),
      );
      if (!text) return null;
      return {
        pos,
        create: () => {
          const dom = document.createElement("div");
          dom.className = "cm-tooltip-doc";
          dom.textContent = text;
          return { dom };
        },
      };
    }),
    Prec.high(
      keymap.of([
        { key: "Mod-Alt-l", run: reformat, preventDefault: true },
        // IntelliJ's next and previous highlighted error.
        { key: "F2", run: nextDiagnostic, preventDefault: true },
        { key: "Shift-F2", run: previousDiagnostic, preventDefault: true },
      ]),
    ),
  ];
}

export function showProblems(view: EditorView, items: unknown): void {
  view.dispatch(setDiagnostics(view.state, problemsOf(view.state.doc, items)));
}
