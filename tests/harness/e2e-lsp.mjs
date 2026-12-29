// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// The editor over the real sidecar and the real Dart server, in WebKit (FR-14, FR-18).
// Needs `dart` on the path and a built sidecar.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { webkit } from "playwright-core";

import { startHarness } from "./server.mjs";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const project = await realpath(await mkdtemp(join(tmpdir(), "tend-e2e-")));
await mkdir(join(project, "lib"));
await writeFile(join(project, "pubspec.yaml"), "name: e2e\nenvironment:\n  sdk: ^3.0.0\n");
const file = join(project, "lib", "main.dart");
await writeFile(file, 'void main() {\nint  count = "no";\n  count.\n}\n');

const harness = await startHarness({
  view: join(repo, "views/editor/dist"),
  project,
  sidecar: [join(repo, "target/debug/tend-sidecar"), "--extensions", join(repo, "extensions")],
});
const browser = await webkit.launch();
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));

async function until(check) {
  for (let i = 0; i < 300; i++) {
    if (await check()) return;
    await page.waitForTimeout(200);
  }
  assert.fail(`timed out: ${check}\n${await page.locator("body").innerText()}`);
}

try {
  await page.goto(harness.url);
  await page.waitForFunction(() => globalThis.tendSpike);
  await page.evaluate((uri) => globalThis.tendSpike.openFile(uri), pathToFileURL(file).href);

  // Problems from the server are marked.
  await until(async () => (await page.locator(".cm-lintRange-error").count()) > 0);

  // Hover says what the word is.
  const word = await page.locator(".cm-line", { hasText: "int  count" }).evaluate((line) => {
    const texts = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      const at = node.textContent.indexOf("count");
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(node, at + 2);
      range.setEnd(node, at + 3);
      const { x, y, width, height } = range.getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2 };
    }
  });
  await page.mouse.move(word.x, word.y);
  await until(async () => (await page.locator(".cm-tooltip-doc").count()) > 0);
  assert.match(await page.locator(".cm-tooltip-doc").innerText(), /int count/);

  // Completion after a dot.
  await page.locator(".cm-line", { hasText: "count." }).click();
  await page.keyboard.press("End");
  await page.keyboard.press("Control+Space");
  await until(async () => (await page.getByRole("option", { name: /isEven/ }).count()) > 0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Backspace");
  await page.keyboard.type(";");

  // Reformat Code.
  await page.waitForTimeout(1000);
  await page.keyboard.press("Meta+Alt+l");
  await until(async () =>
    (await page.locator(".cm-content").innerText()).includes('  int count = "no";'),
  );
  await page.keyboard.press("Meta+s");
  await until(async () => (await readFile(file, "utf8")).includes('  int count = "no";'));

  // FR-20, FR-22: to the declaration and its usages, and back.
  await page.locator(".cm-line", { hasText: "count;" }).click();
  await page.keyboard.press("Home");
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
  const cursorLine = () => page.locator(".cm-activeLine").first().innerText();
  await page.keyboard.press("Meta+b");
  await until(async () => (await cursorLine()).includes("int count"));
  await page.keyboard.press("Meta+[");
  await until(async () => (await cursorLine()).includes("count;"));
  await page.keyboard.press("Alt+F7");
  await until(async () => (await page.locator(".results li").count()) === 1);
  await page.keyboard.press("Enter");

  // FR-23: the file's structure, filtered and entered from the keyboard.
  await page.locator(".cm-line", { hasText: "count;" }).click();
  await page.keyboard.press("Meta+F12");
  await until(async () => (await page.locator(".results li").count()) > 0);
  await page.keyboard.type("mai");
  await page.keyboard.press("Enter");
  await until(async () => (await cursorLine()).includes("main"));

  // FR-21: who calls main, and what it calls.
  await page.keyboard.press("Control+Alt+h");
  await until(async () => (await page.locator(".results-head").innerText()).includes("main"));
  assert.equal(await page.locator(".results li").count(), 2);

  // FR-25: with nothing selected, the server's declaration around the click is what is sent.
  await page.locator(".cm-line", { hasText: "count;" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Ask Farmhand about this" }).click();
  await until(async () => harness.attached.length === 1);
  const { symbol, startLine, endLine } = harness.attached[0];
  assert.deepEqual({ symbol, startLine, endLine }, { symbol: "main", startLine: 1, endLine: 4 });

  assert.deepEqual(errors, []);
  console.log("lsp e2e: ok");
} finally {
  await browser.close();
  harness.close();
  await rm(project, { recursive: true, force: true });
}
