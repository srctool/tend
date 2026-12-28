// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { test } from "node:test";

import { History } from "./history.js";

const a = { uri: "a", offset: 3 };
const b = { uri: "b", offset: 9 };

test("FR-22 goes back after a cross-file jump, and forward again", () => {
  const history = new History();
  history.push(a);
  assert.deepEqual(history.back(b), a);
  assert.deepEqual(history.forward(a), b);
  assert.equal(history.forward(b), undefined);
  history.push(b);
  assert.deepEqual(history.back(a), b);
});

test("FR-22 survives edits above a position", () => {
  const history = new History();
  history.push(a);
  history.map("a", (offset) => offset + 5);
  history.map("b", () => 0);
  assert.equal(history.back(b)?.offset, 8);
});
