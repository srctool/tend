// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// Each pane keeps its own editor state per file (cursor, scroll, undo). What is typed in
// one is applied to the others, outside their undo history.

import {
  Annotation,
  type EditorState,
  type Text,
  Transaction,
  type TransactionSpec,
} from "@codemirror/state";

export const fromOtherPane = Annotation.define<boolean>();

/** The spec that repeats `tr` in another pane, or undefined if there is nothing to repeat. */
export function mirror(tr: Transaction): TransactionSpec | undefined {
  if (!tr.docChanged || tr.annotation(fromOtherPane)) return undefined;
  return {
    changes: tr.changes,
    annotations: [fromOtherPane.of(true), Transaction.addToHistory.of(false)],
  };
}

/** The one change that turns `before` into `after`, so cursors outside it stay put. */
export function replaceWith(before: Text, after: Text): TransactionSpec {
  const a = before.toString();
  const b = after.toString();
  let from = 0;
  while (from < a.length && a[from] === b[from]) from++;
  let end = 0;
  while (end < a.length - from && end < b.length - from && a.at(-1 - end) === b.at(-1 - end)) {
    end++;
  }
  return {
    changes: { from, to: a.length - end, insert: after.slice(from, b.length - end) },
    annotations: [fromOtherPane.of(true), Transaction.addToHistory.of(false)],
  };
}

export const paneKey = (group: number, uri: string) => `${group} ${uri}`;

export class Panes {
  readonly states = new Map<string, EditorState>();

  /** Brings every other hidden or shown state of `uri` up to date, except the `skip` ones. */
  apply(uri: string, spec: TransactionSpec, skip: readonly string[]): void {
    for (const [key, state] of this.states) {
      if (key.endsWith(` ${uri}`) && !skip.includes(key)) {
        this.states.set(key, state.update(spec).state);
      }
    }
  }

  drop(group: number, uri: string): void {
    this.states.delete(paneKey(group, uri));
  }
}
