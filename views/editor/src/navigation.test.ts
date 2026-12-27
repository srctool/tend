// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { test } from "node:test";

import { find, locationsOf } from "./navigation.js";

const range = (line: number, from: number, to: number) => ({
  start: { line, character: from },
  end: { line, character: to },
});
const spot = { uri: "a", position: { line: 1, character: 4 } };

const server =
  (answers: Record<string, unknown>, asked: string[] = []) =>
  async (_: string, method: string) => {
    asked.push(method);
    return answers[method] ?? null;
  };

test("FR-20 reads locations and links", () => {
  assert.deepEqual(locationsOf({ uri: "a", range: range(0, 0, 1) }).length, 1);
  assert.deepEqual(
    locationsOf([{ targetUri: "b", targetSelectionRange: range(2, 0, 1) }])[0]?.uri,
    "b",
  );
  assert.deepEqual(locationsOf(null), []);
});

test("FR-20 jumps on one result, lists several", async () => {
  const one = [{ uri: "b", range: range(0, 0, 1) }];
  const found = await find(server({ "textDocument/definition": one }), "declaration", spot);
  assert.deepEqual([found.kind, found.locations.length], ["declaration", 1]);
  const two = [...one, ...one];
  const many = await find(server({ "textDocument/implementation": two }), "implementation", spot);
  assert.equal(many.locations.length, 2);
});

test("FR-20 on a declaration shows usages", async () => {
  const asked: string[] = [];
  const found = await find(
    server(
      {
        "textDocument/definition": [{ uri: "a", range: range(1, 3, 8) }],
        "textDocument/references": [{ uri: "c", range: range(0, 0, 1) }],
      },
      asked,
    ),
    "declaration",
    spot,
  );
  assert.deepEqual([found.kind, found.locations[0]?.uri], ["usages", "c"]);
  assert.deepEqual(asked, ["textDocument/definition", "textDocument/references"]);
});
