// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import { toggleComment } from "@codemirror/commands";
import { EditorSelection, type EditorState, type StateCommand, type Text } from "@codemirror/state";

/** The same column on line `number`, or that line's end if it is shorter. */
function onLine(doc: Text, number: number, column: number): number {
  const line = doc.line(Math.min(Math.max(number, 1), doc.lines));
  return Math.min(line.from + column, line.to);
}

/** With no selection the line is copied and the caret goes to the copy; else the selection is. */
export const duplicate: StateCommand = ({ state, dispatch }) => {
  const update = state.changeByRange((range) => {
    if (!range.empty) {
      const text = state.sliceDoc(range.from, range.to);
      return {
        changes: { from: range.to, insert: text },
        range: EditorSelection.range(range.to, range.to + text.length),
      };
    }
    const line = state.doc.lineAt(range.head);
    return {
      changes: { from: line.to, insert: state.lineBreak + line.text },
      range: EditorSelection.cursor(range.head + line.length + 1),
    };
  });
  dispatch(state.update(update, { scrollIntoView: true, userEvent: "input" }));
  return true;
};

/** Removes every touched line; the caret keeps its column on the line that moves up. */
export const deleteLines: StateCommand = ({ state, dispatch }) => {
  const { doc } = state;
  const main = state.selection.main;
  const first = doc.lineAt(main.from);
  const last = doc.lineAt(main.to);
  const column = main.head - doc.lineAt(main.head).from;
  // The last line has no break after it, so the one before goes instead.
  const from = last.number === doc.lines && first.number > 1 ? first.from - 1 : first.from;
  const to = last.number === doc.lines ? last.to : last.to + 1;
  const changes = state.changes({ from, to });
  const after = changes.apply(doc);
  dispatch(
    state.update({
      changes,
      selection: EditorSelection.cursor(onLine(after, first.number, column)),
      scrollIntoView: true,
      userEvent: "delete.line",
    }),
  );
  return true;
};

/** As IntelliJ: after commenting with a caret, the caret is on the next line. */
export const lineComment: StateCommand = ({ state, dispatch }) => {
  let next: EditorState = state;
  const done = toggleComment({
    state,
    dispatch: (tr) => {
      next = tr.state;
      dispatch(tr);
    },
  });
  const main = next.selection.main;
  if (done && state.selection.main.empty) {
    const line = next.doc.lineAt(main.head);
    if (line.number < next.doc.lines) {
      const column = state.selection.main.head - state.doc.lineAt(state.selection.main.head).from;
      dispatch(next.update({ selection: { anchor: onLine(next.doc, line.number + 1, column) } }));
    }
  }
  return done;
};
