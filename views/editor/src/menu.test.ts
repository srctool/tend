// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { COMMANDS, connectMenu, type MenuTarget } from "./menu.js";
import { createFile, newFileUri } from "./new-file.js";

const manifest = readFileSync(new URL("../../../sprout.toml", import.meta.url), "utf8");
const tables = (name: string) =>
  manifest
    .split(/\n(?=\[)/)
    .filter((block) => block.startsWith(`[[contributes.${name}]]`))
    .map((block) =>
      Object.fromEntries([...block.matchAll(/^(\w+) = "?([^"\n]*)"?$/gm)].map((m) => [m[1], m[2]])),
    );

test("04 - UI Specification: every menu item runs a command a view registers", () => {
  const declared = tables("commands").map((command) => command.id);
  const terminal = "srctool.tend.terminal.new";
  assert.deepEqual([...declared].sort(), [...COMMANDS.map((c) => c.id), terminal].sort());
  const items = tables("menus");
  assert.ok(items.length > 0);
  for (const item of items) assert.ok(declared.includes(item.command), item.command);
});

test("04 - UI Specification: the menu's choice runs in the editor", async () => {
  const run: string[] = [];
  const notify: Array<(params: unknown) => void> = [];
  const registered: unknown[] = [];
  connectMenu(
    {
      request: async (_method, params) => {
        registered.push(params);
        throw new Error("duplicate");
      },
      onNotification: (_method, handler) => notify.push(handler),
      handle: () => {},
    },
    () => new Proxy({} as MenuTarget, { get: (_t, name) => () => run.push(String(name)) }),
  );
  notify[0]?.({ id: "srctool.tend.file.saveAll" });
  notify[0]?.({ id: "srctool.tend.terminal.new" });
  assert.deepEqual(run, ["saveAll"]);
  assert.equal(registered.length, COMMANDS.length);
});

test("FR-2 New File stays in the project and never empties a file", async () => {
  assert.equal(newFileUri("croft://p/r", "lib/my file.dart"), "croft://p/r/lib/my%20file.dart");
  for (const path of ["", "/etc/x", "../x", "a/../../x", "dir/"]) {
    assert.equal(newFileUri("croft://p/r", path), undefined, path);
  }
  const writes: unknown[] = [];
  const client = (exists: boolean) => ({
    request: async (method: string, params?: unknown) => {
      if (method === "fs.write") writes.push(params);
      else if (!exists) throw new Error("missing");
      return {};
    },
  });
  await createFile(client(true), "croft://p/r/a");
  assert.deepEqual(writes, []);
  await createFile(client(false), "croft://p/r/b");
  assert.deepEqual(writes, [{ uri: "croft://p/r/b", content: "", encoding: "utf8" }]);
});
