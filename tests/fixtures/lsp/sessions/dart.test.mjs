// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// The recorded session only; replaying it through Tend comes with the sidecar (M2-1).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const recorded = readFileSync(new URL("dart.json", import.meta.url), "utf8");
const { messages } = JSON.parse(recorded);

function result(method) {
  const asked = messages.find((m) => m.from === "client" && m.message.method === method);
  const answer = messages.find((m) => m.from === "server" && m.message.id === asked.message.id);
  return answer.message.result;
}

const places = (locations) =>
  locations.map(({ uri, range }) => `${uri}:${range.start.line}`).sort();

test("FR-19 Dart definition and references on the fixture app", () => {
  const file = "file:///project/lib/greet.dart";
  // `run` at its call goes to its declaration.
  assert.deepEqual(places([result("textDocument/definition")].flat()), [`${file}:12`]);
  // `greet`: the declaration and the call. The server does not count the override as a use;
  // that is Go to Implementation.
  assert.deepEqual(places(result("textDocument/references")), [`${file}:12`, `${file}:4`]);
});

test("FR-19 the recorded Dart session holds no personal path", () => {
  assert.doesNotMatch(recorded, /\/Users\/|\/home\/|\/private\/|\/var\/folders\/|\/Volumes\//);
});
