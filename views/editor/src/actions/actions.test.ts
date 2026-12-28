// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// One test per editing row of the keymap table. `|` marks a caret, `[` `]` a selection.

import assert from "node:assert/strict";
import { test } from "node:test";

import { history, undo } from "@codemirror/commands";
import { EditorSelection, EditorState, type StateCommand } from "@codemirror/state";
import { KEYMAP, NAVIGATION } from "@srctool/tend-shared";

import { languageFor } from "../language.js";
import { commands, viewCommands } from "./keymap.js";
import { selectionSteps } from "./selection.js";

function parse(marked: string, file = "a.dart"): EditorState {
  let doc = "";
  const ranges = [];
  let start = 0;
  for (const c of marked) {
    if (c === "|") ranges.push(EditorSelection.cursor(doc.length));
    else if (c === "⟨") start = doc.length;
    else if (c === "⟩") ranges.push(EditorSelection.range(start, doc.length));
    else doc += c;
  }
  return EditorState.create({
    doc,
    selection: EditorSelection.create(ranges.length ? ranges : [EditorSelection.cursor(0)]),
    extensions: [
      languageFor(file),
      selectionSteps,
      history(),
      EditorState.allowMultipleSelections.of(true),
    ],
  });
}

function show(state: EditorState): string {
  let out = state.doc.toString();
  for (const r of [...state.selection.ranges].reverse()) {
    const mark = r.empty ? "|" : `⟨${out.slice(r.from, r.to)}⟩`;
    out = out.slice(0, r.from) + mark + out.slice(r.to);
  }
  return out;
}

function run(state: EditorState, ...list: StateCommand[]): EditorState {
  let next = state;
  for (const command of list) {
    command({
      state: next,
      dispatch: (tr) => {
        next = tr.state;
      },
    });
  }
  return next;
}

test("FR-24 duplicate line or selection", () => {
  assert.equal(show(run(parse("a|b\nc"), commands.duplicate)), "ab\na|b\nc");
  assert.equal(show(run(parse("⟨ab⟩c"), commands.duplicate)), "ab⟨ab⟩c");
});

test("FR-24 delete line keeps the column", () => {
  assert.equal(show(run(parse("one\nt|wo\nthree"), commands.deleteLine)), "one\nt|hree");
  assert.equal(show(run(parse("one\ntw|o"), commands.deleteLine)), "on|e");
  assert.equal(show(run(parse("on|ly"), commands.deleteLine)), "|");
});

test("FR-24 line comment toggles and goes down a line", () => {
  const once = run(parse("a|1;\nb2;"), commands.lineComment);
  assert.equal(show(once), "// a1;\nb|2;");
  assert.equal(run(parse("// |a;"), commands.lineComment).doc.toString(), "a;");
});

test("FR-24 block comment", () => {
  assert.equal(run(parse("a ⟨bc⟩ d"), commands.blockComment).doc.toString(), "a /* bc */ d");
});

test("FR-24 extend and shrink selection, without a syntax tree", () => {
  const start = parse("void f() {\n  go(on|e, 2);\n}", "a.dart");
  const word = run(start, commands.extendSelection);
  assert.match(show(word), /go\(⟨one⟩, 2\)/);
  const args = run(word, commands.extendSelection);
  assert.match(show(args), /go\(⟨one, 2⟩\)/);
  assert.equal(show(run(args, commands.shrinkSelection)), show(word));
  let all = start;
  for (let i = 0; i < 12; i++) all = run(all, commands.extendSelection);
  assert.equal(all.selection.main.to - all.selection.main.from, all.doc.length);
});

test("FR-24 move line up and down", () => {
  assert.equal(show(run(parse("a\nb|"), commands.moveLineUp)), "b|\na");
  assert.equal(show(run(parse("a|\nb"), commands.moveLineDown)), "b\na|");
});

test("FR-24 add next occurrence", () => {
  const two = run(parse("x|y = xy"), commands.addNextOccurrence, commands.addNextOccurrence);
  assert.equal(show(two), "⟨xy⟩ = ⟨xy⟩");
});

test("FR-24 add all occurrences takes whole words from a caret", () => {
  assert.equal(
    show(run(parse("i|d + grid + id"), commands.addAllOccurrences)),
    "⟨id⟩ + grid + ⟨id⟩",
  );
  assert.equal(show(run(parse("⟨id⟩ grid"), commands.addAllOccurrences)), "⟨id⟩ gr⟨id⟩");
});

test("FR-24 redo", () => {
  let state = run(parse("a|"), commands.duplicate);
  state = run(state, undo);
  assert.equal(run(state, commands.redo).doc.toString(), "a\na");
});

test("FR-24 every row has one key per platform", () => {
  for (const on of ["mac", "other"] as const) {
    assert.equal(new Set(KEYMAP.map((b) => b[on])).size, KEYMAP.length, on);
  }
  assert.deepEqual(
    Object.keys({ ...commands, ...viewCommands }).sort(),
    KEYMAP.map((b) => b.id)
      .filter((id) => id !== "saveAll" && !(NAVIGATION as readonly string[]).includes(id))
      .sort(),
  );
});
