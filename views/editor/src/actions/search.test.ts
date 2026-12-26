// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { test } from "node:test";

import { SearchQuery } from "@codemirror/search";
import { EditorState } from "@codemirror/state";

import { positionOf } from "./search.js";

const state = EditorState.create({ doc: "Id id idle\nvalue_1 = 10\nlast" });

function matches(spec: ConstructorParameters<typeof SearchQuery>[0]): string[] {
  const found: string[] = [];
  const cursor = new SearchQuery(spec).getCursor(state);
  for (let next = cursor.next(); !next.done; next = cursor.next()) {
    found.push(state.sliceDoc(next.value.from, next.value.to));
  }
  return found;
}

test("FR-3 regex, case, whole word", () => {
  assert.deepEqual(matches({ search: "id" }), ["Id", "id", "id"]);
  assert.deepEqual(matches({ search: "id", caseSensitive: true }), ["id", "id"]);
  assert.deepEqual(matches({ search: "id", wholeWord: true }), ["Id", "id"]);
  assert.deepEqual(matches({ search: "\\d+", regexp: true }), ["1", "10"]);
});

test("FR-3 line:column", () => {
  const { doc } = state;
  assert.equal(positionOf(doc, "2"), 11);
  assert.equal(positionOf(doc, "2:7"), 17);
  assert.equal(positionOf(doc, " 2 : 999 "), 23);
  assert.equal(positionOf(doc, "99:1"), 24);
  assert.equal(positionOf(doc, "0:0"), 0);
  for (const wrong of ["", "a", "2:", "-1"]) assert.equal(positionOf(doc, wrong), undefined, wrong);
});
