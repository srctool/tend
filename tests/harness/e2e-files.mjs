// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// The file tree in a real browser engine against real folders: `node tests/harness/e2e-files.mjs`.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { webkit } from "playwright-core";

import { startHarness } from "./server.mjs";

const project = await realpath(await mkdtemp(join(tmpdir(), "tend-files-")));
await mkdir(join(project, "lib"));
await mkdir(join(project, ".git"));
await writeFile(join(project, "lib", "main.dart"), "void main() {}\n");
await writeFile(join(project, "read me.md"), "hi\n");

const view = fileURLToPath(new URL("../../views/files/dist", import.meta.url));
const harness = await startHarness({ view, project });
const browser = await webkit.launch();
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
const rows = () => page.getByRole("treeitem").allInnerTexts();
const until = async (check) => {
  for (let i = 0; i < 50; i++) {
    if (await check()) return;
    await page.waitForTimeout(100);
  }
  assert.fail(`timed out: ${check}`);
};
const has = (name) => until(async () => (await rows()).some((row) => row.includes(name)));

try {
  await page.goto(harness.url);
  await page.waitForFunction(() => globalThis.tendReady);
  assert.equal((await rows()).length, 2);

  await page.getByRole("treeitem", { name: "lib" }).click();
  await has("main.dart");
  await page.getByRole("treeitem", { name: "main.dart" }).dblclick();
  await until(async () => harness.opened.length === 1);
  assert.equal(harness.opened[0], pathToFileURL(join(project, "lib", "main.dart")).href);

  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await until(async () => harness.opened.length === 2);
  assert.equal(harness.opened[1], pathToFileURL(join(project, "read me.md")).href);

  // FR-5: a file made outside shows up, at the top and inside an open folder.
  await writeFile(join(project, "lib", "added.dart"), "");
  await has("added.dart");
  await writeFile(join(project, "top.txt"), "");
  await has("top.txt");

  assert.deepEqual(errors, []);
  console.log("files e2e: ok");
} finally {
  await browser.close();
  harness.close();
  await rm(project, { recursive: true, force: true });
}
