// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { test } from "node:test";

import { EditorState } from "@codemirror/state";

import { type Hunk, markField, marksOf, setMarks } from "./gutter.js";
import { placeIn, scmHunks } from "./scm.js";

const hunk = (newStart: number, newCount: number, ...lines: string[]): Hunk => ({
  newStart,
  newCount,
  lines: lines.map((line) => ({
    kind: line[0] === "+" ? "added" : line[0] === "-" ? "removed" : "context",
    text: line.slice(1),
  })),
});

test("FR-13 added, changed, removed", () => {
  assert.deepEqual(marksOf([hunk(3, 2, "+a", "+b")]), [
    { line: 3, kind: "added", old: [] },
    { line: 4, kind: "added", old: [] },
  ]);
  assert.deepEqual(marksOf([hunk(3, 1, "-old", "+new")]), [
    { line: 3, kind: "changed", old: ["old"] },
  ]);
  assert.deepEqual(marksOf([hunk(2, 0, "-gone", "-also")]), [
    { line: 3, kind: "removed", old: ["gone", "also"] },
  ]);
  assert.deepEqual(marksOf([hunk(1, 3, " x", "-y", " z", "+w")]), [
    { line: 2, kind: "removed", old: ["y"] },
    { line: 3, kind: "added", old: [] },
  ]);
});

test("FR-13 marks follow the text, and stay inside it", () => {
  let state = EditorState.create({ doc: "a\nb\nc", extensions: [markField] });
  state = state.update({
    effects: setMarks.of([
      { line: 2, kind: "added", old: [] },
      { line: 9, kind: "removed", old: ["x"] },
    ]),
  }).state;
  state = state.update({ changes: { from: 0, insert: "new\n" } }).state;
  const at: number[] = [];
  for (const cursor = state.field(markField).iter(); cursor.value; cursor.next()) {
    at.push(state.doc.lineAt(cursor.from).number);
  }
  assert.deepEqual(at, [3, 4]);
});

test("FR-13 no provider, no gutter", async () => {
  const calls: unknown[] = [];
  const client = (provider: boolean) => ({
    request: async (method: string, params?: unknown) => {
      if (method === "projects.active") return { project: { id: "p" } };
      if (method === "projects.roots") return { roots: ["croft://p/r"] };
      calls.push(params);
      if (!provider) throw new Error("no provider");
      return { hunks: [] };
    },
  });
  assert.equal(await scmHunks(client(false))("croft://p/r/a.txt"), undefined);
  assert.deepEqual(await scmHunks(client(true))("croft://p/r/my%20dir/a.txt"), []);
  assert.deepEqual(calls[1], {
    interface: "scm",
    method: "diff",
    params: { root: "croft://p/r", path: "my dir/a.txt", side: "worktree", context: 0 },
  });
  assert.equal(await scmHunks(client(true))("croft://p/elsewhere/a.txt"), undefined);
  assert.equal(placeIn(["croft://p/r", "croft://p/r/sub"], "croft://p/r/sub/a")?.path, "a");
});
