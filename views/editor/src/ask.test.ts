// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { test } from "node:test";

import { Text } from "@codemirror/state";

import { askFarmhand, farmhandAvailable, LIMIT, referenceOf } from "./ask.js";
import type { Entry } from "./symbols.js";

const doc = Text.of([
  "class Greeting {",
  "  String text() {",
  "    return 'hi';",
  "  }",
  "}",
  "",
  "final a = 1;",
]);

const at = (line: number, character: number) => ({ line, character });
const entry = (name: string, depth: number, from: number, to: number, end: number): Entry => ({
  name,
  detail: "",
  depth,
  range: { start: at(from, depth * 2), end: at(to, end) },
  at: at(from, depth * 2),
});
const entries = [entry("Greeting", 0, 0, 4, 1), entry("text", 1, 1, 3, 3)];

const offset = (line: number, column = 0) => doc.line(line).from + column;

test("FR-25 a selection is sent as it is, with its lines from 1 and both ends included", () => {
  const found = referenceOf(doc, { from: offset(2, 2), to: offset(3, 8) }, []);
  assert.deepEqual(found, { startLine: 2, endLine: 3, text: "String text() {\n    retu" });
});

test("FR-25 a selection that ends at the start of a line does not include it", () => {
  const found = referenceOf(doc, { from: offset(1), to: offset(3) }, []);
  assert.deepEqual([found.startLine, found.endLine], [1, 2]);
  assert.equal(found.text, "class Greeting {\n  String text() {\n");
});

test("FR-25 without a selection it is the whole declaration at the cursor", () => {
  const cursor = offset(3, 6);
  assert.deepEqual(referenceOf(doc, { from: cursor, to: cursor }, entries), {
    startLine: 2,
    endLine: 4,
    text: "  String text() {\n    return 'hi';\n  }",
    symbol: "Greeting.text",
  });
});

test("FR-25 without a declaration it is the line, and no symbol", () => {
  const cursor = offset(7, 3);
  assert.deepEqual(referenceOf(doc, { from: cursor, to: cursor }, entries), {
    startLine: 7,
    endLine: 7,
    text: "final a = 1;",
  });
});

test("FR-25 a selection inside a declaration names it", () => {
  const found = referenceOf(doc, { from: offset(3, 4), to: offset(3, 10) }, entries);
  assert.equal(found.symbol, "Greeting.text");
  assert.equal(found.text, "return");
});

test("FR-25 more than 8 KB is cut at a line end, and endLine says where", () => {
  const long = Text.of(Array.from({ length: 100 }, () => "é".repeat(100)));
  const found = referenceOf(long, { from: 0, to: long.length }, []);
  // 201 bytes a line, so 40 lines and their breaks fit in 8192.
  assert.equal(found.endLine, 40);
  assert.equal(found.text, Array.from({ length: 40 }, () => "é".repeat(100)).join("\n"));
  assert.ok(new TextEncoder().encode(found.text).length <= LIMIT);
});

test("FR-25 one line over 8 KB is cut between characters", () => {
  const wide = Text.of(["é".repeat(5000)]);
  const found = referenceOf(wide, { from: 0, to: wide.length }, []);
  assert.deepEqual([found.startLine, found.endLine], [1, 1]);
  assert.equal(found.text, "é".repeat(4096));
});

const ROOT = "croft://local/p1";

function client(call: (params: unknown) => unknown = () => ({})) {
  const calls: Array<[string, unknown]> = [];
  return {
    calls,
    request: async (method: string, params?: unknown) => {
      calls.push([method, params]);
      if (method === "projects.active") return { project: { id: "p1" } };
      if (method === "projects.roots") return { roots: [ROOT] };
      if (method === "providers.available") return { available: true, version: "1" };
      return call(params);
    },
  };
}

const request = {
  uri: `${ROOT}/lib/my%20main.dart`,
  languageId: "dart",
  unsaved: true,
  startLine: 2,
  endLine: 4,
  text: "x",
  symbol: "Greeting.text",
};

test("FR-25 Farmhand is asked to attach the reference, with the path under its root", async () => {
  const croft = client();
  assert.equal(await askFarmhand(croft, request), "added");
  assert.deepEqual(croft.calls.at(-1), [
    "providers.call",
    {
      interface: "srctool.farmhand/ask@1",
      method: "attach",
      params: {
        root: ROOT,
        path: "lib/my main.dart",
        startLine: 2,
        endLine: 4,
        languageId: "dart",
        text: "x",
        symbol: "Greeting.text",
        unsaved: true,
      },
    },
  ]);
});

test("FR-25 a file outside the project is not sent", async () => {
  const croft = client();
  assert.equal(
    await askFarmhand(croft, { ...request, uri: "croft://local/other/a.dart" }),
    "outside",
  );
  assert.ok(croft.calls.every(([method]) => method !== "providers.call"));
});

test("FR-25 no provider and the provider's own error are told apart", async () => {
  const fails = (code: number, message: string) =>
    client(() => {
      throw Object.assign(new Error(message), { code });
    });
  assert.equal(await askFarmhand(fails(-32004, "gone"), request), "missing");
  assert.deepEqual(await askFarmhand(fails(-32603, "No chat."), request), { error: "No chat." });
});

test("FR-25 Farmhand is available only when Croft says so", async () => {
  assert.equal(await farmhandAvailable(client()), true);
  const refused = {
    request: async () => {
      throw new Error("no");
    },
  };
  assert.equal(await farmhandAvailable(refused), false);
});
