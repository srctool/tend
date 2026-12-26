// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { test } from "node:test";

import { generate } from "./large.mjs";

test("NFR-1 the generator gives the same 50000 lines for the same seed", () => {
  const first = generate(50000, 7);
  assert.equal(first.split("\n").length, 50000);
  assert.equal(generate(50000, 7), first);
  assert.notEqual(generate(50000, 8), first);
});
