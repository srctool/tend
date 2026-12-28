// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { test } from "node:test";

import { Followed, keepEnd, LOG_LIMIT, type SharedTerminal } from "./shared.js";

const terminal = (id: number, log = "", terminalId = `t${id}`): SharedTerminal => ({
  id,
  name: `tab ${id}`,
  terminalId,
  cols: 80,
  rows: 24,
  log,
});

test("FR-12 shows the panel's terminals and follows their output", () => {
  const followed = new Followed();
  assert.equal(followed.apply({ active: 2, terminals: [terminal(1), terminal(2, "old ")] }), true);
  assert.equal(followed.shown, 2);
  assert.equal(followed.data("t2", "new"), true);
  assert.equal(followed.data("t1", "other"), false);
  assert.equal(followed.data("t9", "unknown"), false);
  // A later state keeps what was followed, and does not redraw.
  assert.equal(followed.apply({ active: 1, terminals: [terminal(1), terminal(2, "old ")] }), false);
  assert.equal(followed.current()?.log, "old new");
});

test("FR-12 moves on when the shown terminal closes", () => {
  const followed = new Followed();
  followed.apply({ active: 1, terminals: [terminal(1), terminal(2)] });
  assert.equal(followed.apply({ active: 2, terminals: [terminal(2)] }), true);
  assert.equal(followed.shown, 2);
  assert.equal(followed.apply({ terminals: [] }), true);
  assert.equal(followed.current(), undefined);
});

test("FR-12 keeps only the end of a long log", () => {
  assert.equal(keepEnd("a".repeat(LOG_LIMIT), "end").length, LOG_LIMIT);
  assert.ok(keepEnd("a".repeat(LOG_LIMIT), "end").endsWith("end"));
});
