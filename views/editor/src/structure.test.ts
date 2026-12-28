// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { test } from "node:test";

import { hierarchyAt, type Item } from "./hierarchy.js";
import { enclosing, entriesOf } from "./symbols.js";

const range = (from: number, to: number) => ({
  start: { line: from, character: 0 },
  end: { line: to, character: 9 },
});

test("FR-23 lists symbols in file order and follows the cursor", () => {
  const entries = entriesOf([
    { name: "later", range: range(9, 9), selectionRange: range(9, 9) },
    { name: "A", range: range(0, 5), children: [{ name: "f", range: range(2, 3) }] },
  ]);
  assert.deepEqual(
    entries.map((each) => [each.name, each.depth]),
    [
      ["A", 0],
      ["f", 1],
      ["later", 0],
    ],
  );
  assert.equal(enclosing(entries, { line: 2, character: 4 }), 1);
  assert.equal(enclosing(entries, { line: 4, character: 0 }), 0);
  assert.equal(enclosing(entries, { line: 7, character: 0 }), -1);
  assert.equal(entriesOf([{ name: "x", location: { range: range(1, 1) } }])[0]?.at.line, 1);
});

const item = (name: string, line: number): Item => ({
  name,
  uri: "a",
  range: range(line, line),
  selectionRange: range(line, line),
});
const spot = { uri: "a", position: { line: 0, character: 0 } };

test("FR-21 expands lazily", async () => {
  const asked: string[] = [];
  const root = await hierarchyAt(
    async (_, method) => {
      asked.push(method);
      return method.startsWith("textDocument") ? [item("f", 0)] : [{ from: item("g", 1) }];
    },
    "calls",
    "up",
    spot,
  );
  assert.deepEqual(asked, ["textDocument/prepareCallHierarchy"]);
  assert.equal((await root?.children?.())?.[0]?.item.name, "g");
  assert.equal(asked[1], "callHierarchy/incomingCalls");
});

test("FR-21 cycle stops", async () => {
  const root = await hierarchyAt(
    async (_, method) => (method.startsWith("textDocument") ? [item("A", 0)] : [item("A", 0)]),
    "types",
    "up",
    spot,
  );
  assert.equal((await root?.children?.())?.[0]?.children, undefined);
  assert.equal(await hierarchyAt(async () => null, "types", "up", spot), undefined);
});
