// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { test } from "node:test";

import { activateTab, addTab, exitTab, noTabs, removeTab, renameTab } from "./tabs.js";

test("FR-7 several terminals in one folder get their own names", () => {
  let state = addTab(addTab(addTab(noTabs(), "file:///w/my%20app"), "file:///w/my%20app/"), "f:/x");
  assert.deepEqual(
    state.tabs.map((tab) => tab.name),
    ["my app", "my app (2)", "x"],
  );
  state = renameTab(renameTab(state, 1, "  server "), 2, "  ");
  assert.equal(state.tabs[0]?.name, "server");
  assert.equal(state.tabs[1]?.name, "my app (2)");
});

test("FR-7 kill moves to a neighbour, and ids are never reused", () => {
  let state = addTab(addTab(addTab(noTabs(), "f:/a"), "f:/b"), "f:/c");
  state = removeTab(activateTab(state, 2), 2);
  assert.equal(state.active, 3);
  state = removeTab(state, 3);
  assert.equal(state.active, 1);
  state = removeTab(state, 1);
  assert.equal(state.active, undefined);
  assert.equal(addTab(state, "f:/a").active, 4);
  assert.deepEqual(exitTab(addTab(noTabs(), "f:/a"), 1, 2).tabs[0]?.exit, { code: 2 });
});
