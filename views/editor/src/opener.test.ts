// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { test } from "node:test";

import { Text } from "@codemirror/state";

import { handleOpen, positionAt, targetOf } from "./opener.js";

test("FR-6 opens at a line", async () => {
  const calls: unknown[] = [];
  const workspace = {
    open: async (uri: string) => {
      calls.push(uri);
      return !uri.endsWith(".bin");
    },
    reveal: (line: number, column?: number) => void calls.push([line, column]),
  };
  assert.deepEqual(await handleOpen(workspace, ["croft://p/a.dart?line=3&column=5"]), {
    handled: true,
  });
  assert.deepEqual(calls, ["croft://p/a.dart", [3, 5]]);
  assert.deepEqual(await handleOpen(workspace, ["croft://p/a.bin?line=3"]), { handled: false });
  assert.equal(calls.length, 3);
});

test("FR-6 a URI without a usable line is only a file", () => {
  assert.deepEqual(targetOf("croft://p/a%3Fb.txt"), { uri: "croft://p/a%3Fb.txt" });
  assert.deepEqual(targetOf("croft://p/a.txt?line=0&column=x"), { uri: "croft://p/a.txt" });
  const doc = Text.of(["ab", "cd"]);
  assert.equal(positionAt(doc, 2, 2), 4);
  assert.equal(positionAt(doc, 9, 9), 5);
});
