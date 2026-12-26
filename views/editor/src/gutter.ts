// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// The marks beside changed lines; a click shows the old ones (FR-13).

import { type Extension, RangeSet, StateEffect, StateField, type Text } from "@codemirror/state";
import { EditorView, GutterMarker, gutter, showTooltip, type Tooltip } from "@codemirror/view";
import { en } from "@srctool/tend-shared";

/** A hunk as `scm`'s `diff` answers it. */
export interface Hunk {
  newStart: number;
  newCount: number;
  lines: Array<{ kind: "context" | "added" | "removed"; text: string }>;
}

export interface Mark {
  /** One-based, in the new text. */
  line: number;
  kind: "added" | "changed" | "removed";
  old: string[];
}

export function marksOf(hunks: readonly Hunk[]): Mark[] {
  const marks: Mark[] = [];
  for (const hunk of hunks) {
    // With nothing on the new side, git names the line before the removal.
    let line = hunk.newCount === 0 ? hunk.newStart + 1 : hunk.newStart;
    let old: string[] = [];
    let replaced = false;
    const close = () => {
      if (old.length > 0 && !replaced) marks.push({ line, kind: "removed", old });
      old = [];
      replaced = false;
    };
    for (const { kind, text } of hunk.lines) {
      if (kind === "removed") {
        old.push(text);
        continue;
      }
      if (kind === "added") {
        marks.push({ line, kind: old.length > 0 ? "changed" : "added", old });
        replaced = old.length > 0;
      } else close();
      line++;
    }
    close();
  }
  return marks;
}

class Change extends GutterMarker {
  readonly mark: Mark;

  constructor(mark: Mark) {
    super();
    this.mark = mark;
  }

  override toDOM(): Node {
    const dom = document.createElement("div");
    dom.className = `cm-change cm-change-${this.mark.kind}`;
    dom.title = en.editor.changes[this.mark.kind];
    return dom;
  }
}

export function markers(doc: Text, marks: readonly Mark[]): RangeSet<GutterMarker> {
  return RangeSet.of(
    marks.map((mark) => new Change(mark).range(doc.line(Math.min(mark.line, doc.lines)).from)),
    true,
  );
}

export const setMarks = StateEffect.define<readonly Mark[]>();
const showOld = StateEffect.define<Tooltip | null>();

/** Marks move with the text they mark, until the next save brings new ones. */
export const markField = StateField.define<RangeSet<GutterMarker>>({
  create: () => RangeSet.empty,
  update(set, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setMarks)) return markers(tr.state.doc, effect.value);
    }
    return set.map(tr.changes);
  },
});

const oldLines = StateField.define<Tooltip | null>({
  create: () => null,
  update(tooltip, tr) {
    for (const effect of tr.effects) if (effect.is(showOld)) return effect.value;
    return tr.docChanged || tr.selection ? null : tooltip;
  },
  provide: (field) => showTooltip.from(field),
});

const tooltipFor = (pos: number, old: readonly string[]): Tooltip => ({
  pos,
  above: false,
  create() {
    const dom = document.createElement("pre");
    dom.className = "cm-old";
    dom.textContent = old.join("\n");
    return { dom };
  },
});

export const gitGutter: Extension = [
  markField,
  oldLines,
  gutter({
    class: "cm-git",
    markers: (view) => view.state.field(markField),
    domEventHandlers: {
      mousedown(view, line) {
        let old: string[] = [];
        view.state.field(markField).between(line.from, line.from, (_from, _to, value) => {
          old = (value as Change).mark.old;
        });
        const open = view.state.field(oldLines)?.pos === line.from;
        view.dispatch({
          effects: showOld.of(open || old.length === 0 ? null : tooltipFor(line.from, old)),
        });
        return true;
      },
    },
  }),
  EditorView.baseTheme({
    ".cm-git": { width: "6px", cursor: "pointer" },
    ".cm-change": { width: "3px", height: "100%", marginLeft: "1px" },
    ".cm-change-added": { backgroundColor: "#4caf50" },
    ".cm-change-changed": { backgroundColor: "#4c8dff" },
    // A removal is a tick at the top of the line that follows it.
    ".cm-change-removed": { backgroundColor: "#8c8c8c", height: "4px", width: "5px" },
    ".cm-old": { margin: "0", padding: "4px 8px", maxHeight: "12em", overflow: "auto" },
  }),
];
