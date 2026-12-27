// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { test } from "node:test";

import { RpcError } from "@srctool/sprout";
import { Runs, type Spawn } from "@srctool/tend-shared";

import { commandLine, folderFor, runTools } from "./tools.js";

const ROOT = "croft://p/app";
const code = (expected: number) => (error: unknown) =>
  error instanceof RpcError && error.code === expected;

function tools(spawn?: Spawn) {
  const started: Array<[string, string]> = [];
  const runs = new Runs(
    spawn ??
      (async (command, { cwd }, events) => {
        started.push([command, cwd]);
        events.data("ready\n");
        return { write: async () => {}, stop: async () => events.exit(0) };
      }),
  );
  return {
    call: runTools({
      problems: async (path) => ({ items: [], path }),
      runs,
      roots: async () => [ROOT],
    }),
    started,
  };
}

test("NFR-5 cwd outside the project is refused", async () => {
  const { call, started } = tools();
  for (const cwd of [
    "..",
    "lib/../../x",
    "/etc",
    "C:\\x",
    "croft://p/other",
    "croft://p/app-evil",
    "croft://p/app/%2e%2e/x",
  ]) {
    await assert.rejects(call("run", { command: "ls", cwd }), code(-32010), cwd);
  }
  assert.deepEqual(started, []);
  assert.equal(folderFor([ROOT]), ROOT);
  assert.equal(folderFor([ROOT], "my lib/../src/"), `${ROOT}/src`);
  assert.equal(folderFor([ROOT, "croft://p/web"], "croft://p/web/a"), "croft://p/web/a");
});

test("FR-9 run, output, input and stop", async () => {
  const { call } = tools();
  assert.deepEqual(await call("run", { command: "flutter run", name: "app" }), {
    runId: "run1",
    tab: "app",
  });
  assert.deepEqual(await call("output", { runId: "run1" }), {
    text: "ready\n",
    offset: 6,
    running: true,
  });
  assert.deepEqual(await call("input", { runId: "run1", text: "r" }), {});
  assert.deepEqual(await call("stop", { runId: "run1" }), { exitCode: 0 });
  await assert.rejects(call("output", { runId: "run9" }), code(-32002));
  await assert.rejects(call("run", {}), code(-32602));
  await assert.rejects(call("run", { command: "a", env: { "a;b": "x" } }), code(-32602));
  await assert.rejects(call("toString", {}), code(-32601));
});

test("FR-9 denied run returns -32000", async () => {
  const { call } = tools(async () => {
    throw new RpcError(-32000, "denied");
  });
  await assert.rejects(call("run", { command: "rm -rf build" }), code(-32000));
});

test("FR-9 the typed line passes the exit code on", () => {
  assert.equal(commandLine("make;"), "make; exit\r");
  assert.equal(commandLine("serve &"), "serve & exit\r");
  assert.equal(commandLine("a && b"), "a && b; exit\r");
  assert.equal(commandLine("x", { A: "it's" }), "export A='it'\\''s'; x; exit\r");
});
