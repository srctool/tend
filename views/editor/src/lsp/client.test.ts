// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { test } from "node:test";

import { Lsp, languageOf } from "./client.js";

const uri = "croft://local/p/lib/main.dart";

function recorded(fail?: Error) {
  const calls: Array<[string, Record<string, unknown>]> = [];
  const said: string[] = [];
  const lsp = new Lsp(
    async (method, params) => {
      calls.push([method, params as Record<string, unknown>]);
      if (method === "tend.lsp.start") {
        if (fail) throw fail;
        return { serverId: "s" };
      }
      return method === "tend.lsp.request" ? "answer" : {};
    },
    async () => "croft://local/p",
    (message) => said.push(message),
  );
  return { lsp, calls, said };
}

test("FR-14 starts a server for a known language only", () => {
  assert.equal(languageOf(uri), "dart");
  assert.equal(languageOf("croft://local/p/a.md"), undefined);
});

test("FR-14 sends what was typed before the question about it", async () => {
  const { lsp, calls } = recorded();
  lsp.open(uri, "a");
  lsp.change(uri, () => "ab");
  assert.equal(await lsp.request(uri, "textDocument/hover", { position: 1 }), "answer");
  assert.deepEqual(
    calls.map(([method]) => method),
    ["tend.lsp.start", "tend.lsp.didOpen", "tend.lsp.didChange", "tend.lsp.request"],
  );
  assert.deepEqual(calls[3]?.[1].params, { textDocument: { uri }, position: 1 });
  lsp.close(uri);
  assert.equal(await lsp.request(uri, "textDocument/hover"), undefined);
});

test("FR-14 says once that a server is missing, and nothing about a part that is off", async () => {
  const missing = Object.assign(new Error("dart was not found"), {
    data: { code: "tend-lsp-server-missing" },
  });
  const { lsp, said, calls } = recorded(missing);
  lsp.open(uri, "");
  lsp.open("croft://local/p/b.dart", "");
  assert.equal(await lsp.request(uri, "textDocument/hover"), undefined);
  await lsp.request("croft://local/p/b.dart", "textDocument/hover");
  assert.deepEqual(said, ["dart was not found"]);
  assert.ok(!calls.some(([method]) => method === "tend.lsp.request"));

  const off = recorded(new Error("no sidecar"));
  off.lsp.open(uri, "");
  await off.lsp.request(uri, "textDocument/hover");
  assert.deepEqual(off.said, []);
});
