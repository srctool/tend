// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// Extend and shrink selection, and occurrences. Stream languages (Dart, Kotlin, Swift,
// Objective-C) have no tree to walk, so brackets and lines take part as well.

import { syntaxTree } from "@codemirror/language";
import { selectNextOccurrence } from "@codemirror/search";
import {
  EditorSelection,
  type EditorState,
  type SelectionRange,
  type StateCommand,
  StateEffect,
  StateField,
} from "@codemirror/state";

const grown = StateEffect.define<EditorSelection>();
const shrunk = StateEffect.define<null>();

/** The selections Extend went through, so that Shrink retraces them. */
export const selectionSteps = StateField.define<EditorSelection[]>({
  create: () => [],
  update(steps, tr) {
    for (const effect of tr.effects) {
      if (effect.is(grown)) return [...steps, effect.value];
      if (effect.is(shrunk)) return steps.slice(0, -1);
    }
    return tr.selection || tr.docChanged ? [] : steps;
  },
});

const PAIRS: Record<string, string> = { ")": "(", "]": "[", "}": "{" };

function quoted(state: EditorState, at: number): boolean {
  return /string|comment/i.test(syntaxTree(state).resolveInner(at, 1).name);
}

function brackets(state: EditorState, range: SelectionRange): Array<[number, number]> {
  const text = state.doc.toString();
  const open: Array<[string, number]> = [];
  const found: Array<[number, number]> = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    if (c === "(" || c === "[" || c === "{") {
      if (!quoted(state, i)) open.push([c, i]);
    } else if (PAIRS[c] && open.at(-1)?.[0] === PAIRS[c] && !quoted(state, i)) {
      const [, start] = open.pop() as [string, number];
      if (start <= range.from && i + 1 >= range.to) found.push([start + 1, i], [start, i + 1]);
    }
  }
  return found;
}

/** The smallest of word, syntax node, bracket pair, lines and file that is larger. */
function larger(state: EditorState, range: SelectionRange): [number, number] | undefined {
  const candidates: Array<[number, number]> = [[0, state.doc.length]];
  const word = state.wordAt(range.from);
  if (word) candidates.push([word.from, word.to]);
  for (
    let node = syntaxTree(state).resolveInner(range.from, 1) as ReturnType<
      ReturnType<typeof syntaxTree>["resolveInner"]
    > | null;
    node;
    node = node.parent
  ) {
    candidates.push([node.from, node.to]);
  }
  const first = state.doc.lineAt(range.from);
  const last = state.doc.lineAt(range.to);
  candidates.push([first.from, last.to], ...brackets(state, range));
  const size = range.to - range.from;
  return candidates
    .filter(([from, to]) => from <= range.from && to >= range.to && to - from > size)
    .sort((a, b) => a[1] - a[0] - (b[1] - b[0]))[0];
}

export const extendSelection: StateCommand = ({ state, dispatch }) => {
  const next = larger(state, state.selection.main);
  if (!next) return true;
  dispatch(
    state.update({
      selection: EditorSelection.range(next[0], next[1]),
      effects: grown.of(state.selection),
      userEvent: "select",
    }),
  );
  return true;
};

export const shrinkSelection: StateCommand = ({ state, dispatch }) => {
  const previous = state.field(selectionSteps, false)?.at(-1);
  if (previous) {
    dispatch(state.update({ selection: previous, effects: shrunk.of(null), userEvent: "select" }));
  }
  return true;
};

export const addNextOccurrence: StateCommand = (target) => {
  selectNextOccurrence(target);
  return true;
};

/** From a caret: the whole word, wherever it is a whole word. From a selection: that text. */
export const addAllOccurrences: StateCommand = ({ state, dispatch }) => {
  const main = state.selection.main;
  const range = main.empty ? state.wordAt(main.head) : main;
  if (!range || range.empty) return true;
  const needle = state.sliceDoc(range.from, range.to);
  const text = state.doc.toString();
  const found: SelectionRange[] = [];
  for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + needle.length)) {
    const end = at + needle.length;
    const word = state.wordAt(at);
    if (!main.empty || (word?.from === at && word.to === end)) {
      found.push(EditorSelection.range(at, end));
    }
  }
  const at = found.findIndex((r) => r.from === range.from);
  dispatch(
    state.update({
      selection: EditorSelection.create(found, Math.max(at, 0)),
      userEvent: "select",
    }),
  );
  return true;
};
