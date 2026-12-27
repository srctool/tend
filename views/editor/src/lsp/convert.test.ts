// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { test } from "node:test";

import { Text } from "@codemirror/state";

import {
  changesOf,
  hoverText,
  offsetOf,
  plain,
  positionOf,
  problemsOf,
  suggestionsOf,
} from "./convert.js";

const doc = Text.of(["var a = 1;", "  a.😀x"]);
const range = (line: number, from: number, to: number) => ({
  start: { line, character: from },
  end: { line, character: to },
});

test("FR-18 maps positions both ways and keeps them inside the text", () => {
  assert.equal(offsetOf(doc, { line: 1, character: 2 }), 13);
  assert.deepEqual(positionOf(doc, 13), { line: 1, character: 2 });
  assert.equal(offsetOf(doc, { line: 0, character: 99 }), 10);
  assert.equal(offsetOf(doc, { line: 9, character: 0 }), doc.length);
});

test("FR-18 reads diagnostics, errors unless said otherwise", () => {
  const items = [
    { range: range(0, 4, 5), message: "unused", severity: 2, source: "dart" },
    { range: range(1, 2, 3), message: "bad" },
    { message: "no range" },
  ];
  assert.deepEqual(problemsOf(doc, items), [
    { from: 4, to: 5, severity: "warning", message: "unused", source: "dart" },
    { from: 13, to: 14, severity: "error", message: "bad" },
  ]);
});

test("FR-18 reads completions and drops snippet placeholders", () => {
  assert.equal(plain("print(${1:object})$0"), "print(object)");
  assert.equal(plain("${1|a,b|} \\$x"), "a $x");
  const [first, second] = suggestionsOf({
    items: [
      { label: "toString", kind: 2, insertText: "toString()$0", insertTextFormat: 2 },
      { label: "abs", textEdit: { newText: "abs", range: range(1, 4, 5) }, sortText: "0" },
    ],
  });
  assert.deepEqual(first, {
    label: "toString",
    insert: "toString()",
    type: "method",
    sortText: "toString",
  });
  assert.deepEqual(second?.range, range(1, 4, 5));
});

test("FR-18 reads a hover in any of its shapes", () => {
  assert.equal(
    hoverText({ contents: { kind: "markdown", value: "```dart\nint a\n```" } }),
    "int a",
  );
  assert.equal(hoverText({ contents: ["one", { language: "dart", value: "two" }] }), "one\n\ntwo");
  assert.equal(hoverText(null), "");
});

test("FR-18 turns formatting edits into changes in order", () => {
  assert.deepEqual(
    changesOf(doc, [
      { range: range(1, 0, 2), newText: "\t" },
      { range: range(0, 3, 4), newText: "  " },
    ]),
    [
      { from: 3, to: 4, insert: "  " },
      { from: 11, to: 13, insert: "\t" },
    ],
  );
});
