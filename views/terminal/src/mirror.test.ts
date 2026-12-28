// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { test } from "node:test";

import { chatOf, mirrorText } from "./mirror.js";

const ran = (command: string, output?: string) => ({
  agent: "claude",
  command,
  ...(output === undefined ? {} : { output }),
});

test("FR-11 writes a command once and then only its new output", () => {
  const first = mirrorText(undefined, ran("ls"));
  assert.equal(first.text, "$ ls\n");
  const second = mirrorText(first.shown, ran("ls", "a\n"));
  assert.equal(second.text, "a\n");
  const third = mirrorText(second.shown, ran("ls", "a\nb\n"));
  assert.equal(third.text, "b\n");
  assert.equal(mirrorText(third.shown, ran("pwd")).text, "\n$ pwd\n");
});

test("FR-11 starts again when the same command starts again", () => {
  const first = mirrorText(undefined, ran("date", "one\n"));
  assert.equal(mirrorText(first.shown, ran("date", "two\n")).text, "\n$ date\ntwo\n");
});

test("FR-10 names a tab after the chat, else the agent", () => {
  assert.deepEqual(chatOf({ ...ran("x"), chat: { id: "c1", title: "Fix login" } }), {
    key: "c1",
    name: "Fix login",
  });
  assert.deepEqual(chatOf(ran("x")), { key: "claude", name: "claude" });
});
