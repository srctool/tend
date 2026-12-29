// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// The editor view in a real browser engine against real files: `node tests/harness/e2e-editor.mjs`.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { webkit } from "playwright-core";

import { startHarness } from "./server.mjs";

const project = await realpath(await mkdtemp(join(tmpdir(), "tend-e2e-")));
const a = join(project, "a.dart");
const b = join(project, "b.txt");
await writeFile(a, 'void main() {\n  print("hi");\n}\n');
await writeFile(b, "one\r\ntwo\r\n");

await mkdir(join(project, ".git", "worktrees", "side"), { recursive: true });
await writeFile(join(project, ".git", "HEAD"), "ref: refs/heads/develop\n");
await writeFile(join(project, ".git", "worktrees", "side", "gitdir"), "/tmp/side/.git\n");
await writeFile(join(project, ".git", "worktrees", "side", "HEAD"), "ref: refs/heads/feat/side\n");

const view = fileURLToPath(new URL("../../views/editor/dist", import.meta.url));
const harness = await startHarness({ view, project });
const browser = await webkit.launch();
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
const open = (path) =>
  page.evaluate((uri) => globalThis.tendSpike.openFile(uri), pathToFileURL(path).href);
const save = () => page.keyboard.press("ControlOrMeta+s");
const content = (path) => readFile(path, "utf8");
const until = async (check) => {
  for (let i = 0; i < 50; i++) {
    if (await check()) return;
    await page.waitForTimeout(100);
  }
  assert.fail(`timed out: ${check}`);
};

try {
  await page.goto(harness.url);
  await page.waitForFunction(() => globalThis.tendSpike);

  // FR-26: the pill, read from the git files.
  const pill = page.locator("#worktree");
  await until(async () => (await pill.innerText()).endsWith("· develop"));

  assert.equal(await open(b), true);
  await page.keyboard.type("new ");
  await save();
  await until(async () => (await content(b)) === "new one\r\ntwo\r\n");

  await open(a);
  assert.equal(await page.getByRole("tab").count(), 2);
  await page.getByRole("button", { name: "Split Editor" }).click();
  assert.equal(await page.locator(".pane").count(), 2);
  await page.keyboard.type("// ");
  await until(async () =>
    (await page.locator(".cm-content").allInnerTexts()).every((t) => t.startsWith("// void")),
  );
  await save();
  await until(async () => (await content(a)).startsWith("// void main"));

  await page.keyboard.type("mine ");
  await writeFile(a, "theirs\n");
  await save();
  await until(async () => (await page.locator(".status").innerText()).includes("changed on disk"));
  assert.equal(await content(a), "theirs\n");

  // The conflicting text is still unsaved; the view is thrown away and brought back.
  const { state } = await harness.request("lifecycle.saveState");
  await page.reload();
  await page.waitForFunction(() => globalThis.tendSpike);
  await harness.request("lifecycle.restoreState", { state });
  assert.equal(await page.locator(".pane").count(), 2);
  assert.equal(await page.getByRole("tab").count(), 3);
  assert.match((await page.locator(".cm-content").allInnerTexts()).join("|"), /mine .*\|.*mine /s);
  await page.locator(".pane").last().locator(".cm-content").click();
  await save();
  await until(async () => (await page.locator(".status").innerText()).includes("changed on disk"));
  assert.equal(await content(a), "theirs\n");

  // FR settings: a change reaches the open editors without reopening them.
  await harness.notify("settings.changed", { key: "font.size", value: 20 });
  await until(
    async () =>
      (await page
        .locator(".cm-editor")
        .first()
        .evaluate((e) => getComputedStyle(e).fontSize)) === "20px",
  );

  // FR-2: a theme change repaints in place; the cursor and the scroll stay.
  const c = join(project, "c.ts");
  await writeFile(c, Array.from({ length: 500 }, (_, i) => `const v${i} = ${i};`).join("\n"));
  await open(c);
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("x");
  const look = () =>
    page.evaluate(() => {
      const editor = document.querySelector(".pane:last-child .cm-editor:not([hidden])");
      const keyword = [...editor.querySelectorAll(".cm-line span")].find(
        (s) => s.textContent === "const",
      );
      return {
        background: getComputedStyle(editor).backgroundColor,
        keyword: getComputedStyle(keyword).color,
        top: editor.querySelector(".cm-scroller").scrollTop,
        line: editor.querySelector(".cm-activeLine").textContent,
      };
    });
  await until(async () => (await look()).top > 0);
  const before = await look();
  harness.notify("theme.changed", { tokens: { "--camo-color-surface": "#101010" } });
  await until(async () => (await look()).background === "rgb(16, 16, 16)");
  const after = await look();
  assert.notEqual(after.keyword, before.keyword);
  assert.equal(after.top, before.top);
  assert.equal(after.line, before.line);

  // FR-4: a BOM, CRLF and Latin-1 stay as they were; a binary file is refused.
  const d = join(project, "d.txt");
  await writeFile(d, Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0d, 0x0a]));
  await open(d);
  await page.keyboard.type("x");
  await save();
  await until(async () =>
    (await readFile(d)).equals(Buffer.from([0x78, 0x63, 0x61, 0x66, 0xe9, 0x0d, 0x0a])),
  );
  const e = join(project, "e.bin");
  await writeFile(e, Buffer.from([0, 1, 2, 0]));
  assert.equal(await open(e), false);
  assert.match(await page.locator(".status").innerText(), /isn't a text file/);
  await page.getByRole("button", { name: "Open with…" }).waitFor();

  // FR-24: the real key presses reach the actions, Alt and punctuation included.
  if (process.platform === "darwin") {
    const k = join(project, "k.dart");
    await writeFile(k, "go(one);\n");
    await open(k);
    const text = () => page.locator(".pane:last-child .cm-content").innerText();
    await page.keyboard.press("Meta+d");
    await until(async () => (await text()).startsWith("go(one);\ngo(one);"));
    await page.keyboard.press("Meta+Backspace");
    await until(async () => (await text()).trim() === "go(one);");
    await page.keyboard.press("Meta+ArrowUp");
    await page.keyboard.press("Meta+Slash");
    await until(async () => (await text()).startsWith("// go(one);"));
    await page.keyboard.press("Meta+ArrowUp");
    await page.keyboard.press("Meta+Slash");
    await until(async () => (await text()).startsWith("go(one);"));
    await page.keyboard.press("Meta+ArrowUp");
    await page.keyboard.press("Alt+ArrowUp");
    await page.keyboard.press("Meta+Alt+Slash");
    await until(async () => (await text()).startsWith("/* go */(one);"));
  }

  // AC-2: an unmodified file reloads by itself; a modified one shows the conflict bar.
  const w = join(project, "w.txt");
  await writeFile(w, "first\n");
  await open(w);
  const shown = () => page.locator(".pane:last-child .cm-content").innerText();
  await writeFile(w, "second\n");
  await until(async () => (await shown()).startsWith("second"));
  await page.locator(".pane:last-child .cm-content").click();
  await page.keyboard.press("ControlOrMeta+ArrowUp");
  await page.keyboard.type("mine ");
  await writeFile(w, "third\n");
  const bar = page.locator(".pane:last-child .conflict");
  await bar.waitFor();
  await bar.getByRole("button", { name: "Compare" }).click();
  await until(async () => (await shown()).includes("third"));
  await bar.getByRole("button", { name: "Keep mine" }).click();
  await save();
  await until(async () => (await content(w)) === "mine second\n");
  await rm(w);
  await until(async () => (await bar.innerText()).includes("deleted on disk"));
  assert.match(await shown(), /mine second/);
  // FR-6: the host hands a file over, with the line to show.
  const o = join(project, "o.txt");
  await writeFile(o, "one\ntwo\nthree\n");
  assert.deepEqual(
    await harness.request("openers.handle", {
      uris: [`${pathToFileURL(o).href}?line=2&column=2`],
      openerId: "text",
      reason: "open",
    }),
    { handled: true },
  );
  await page.keyboard.type("!");
  await save();
  await until(async () => (await content(o)) === "one\nt!wo\nthree\n");

  // FR-3: find, replace all, go to line and column, from the keyboard alone.
  const mod = process.platform === "darwin" ? "Meta" : "Control";
  const s = join(project, "s.txt");
  await writeFile(s, "cat\ncat catalog\n");
  await open(s);
  await page.keyboard.press(`${mod}+r`);
  await page.locator(".pane:last-child input[name=replace]").fill("dog");
  await page.locator(".pane:last-child input[name=search]").fill("cat");
  await page.locator(".pane:last-child button[name=replaceAll]").press("Enter");
  await page.keyboard.press("Escape");
  await page.locator(".pane:last-child .cm-content").focus();
  await page.keyboard.press(process.platform === "darwin" ? "Meta+l" : "Control+g");
  await page.keyboard.type("2:5");
  await page.keyboard.press("Enter");
  await page.keyboard.type("!");
  await save();
  await until(async () => (await content(s)) === "dog\ndog !dogalog\n");

  // FR-13: a changed line is marked, and a click shows what was there.
  const g = join(project, "g.txt");
  await writeFile(g, "one\nis\n");
  await open(g);
  const mark = page.locator(".pane:last-child .cm-change-changed");
  await mark.waitFor();
  await mark.click();
  assert.equal(await page.locator(".cm-old").innerText(), "was");

  // FR-25: a right click asks Farmhand about the line clicked, without a language server.
  await page.locator(".pane:last-child .cm-line").nth(1).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Ask Farmhand about this" }).click();
  await until(async () => harness.attached.length === 1);
  const { root: under, ...reference } = harness.attached[0];
  assert.equal(under, pathToFileURL(project).href);
  assert.deepEqual(reference, {
    path: "g.txt",
    startLine: 2,
    endLine: 2,
    text: "is",
    unsaved: false,
  });
  await until(async () =>
    (await page.locator(".status").innerText()).startsWith("Added to Farmhand"),
  );
  assert.equal(await page.getByRole("menu").count(), 0);

  assert.deepEqual(errors, []);
  console.log("editor e2e: ok");
} finally {
  await browser.close();
  harness.close();
  await rm(project, { recursive: true, force: true });
}
