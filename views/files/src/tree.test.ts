// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { test } from "node:test";

import { type Entry, Tree } from "./tree.js";

const ROOT = "croft://local/p/";
const file = (dir: string, name: string): Entry => ({ uri: `${dir}${name}`, name, kind: "file" });
const dir = (parent: string, name: string): Entry => ({
  uri: `${parent}${name}`,
  name,
  kind: "dir",
});

function project() {
  const folders = new Map<string, Entry[]>([
    [ROOT, [file(ROOT, "b.txt"), dir(ROOT, ".git"), dir(ROOT, "lib"), file(ROOT, "A.md")]],
    [`${ROOT}lib`, [file(`${ROOT}lib/`, "main.dart")]],
  ]);
  const listed: string[] = [];
  const tree = new Tree(async (uri) => {
    listed.push(uri);
    const entries = folders.get(uri);
    if (!entries) throw new Error("gone");
    return entries;
  });
  return { tree, folders, listed };
}

const names = (tree: Tree) => tree.rows().map((row) => `${"  ".repeat(row.depth)}${row.name}`);

test("FR-1 lists folders first, then files by name, and hides .git", async () => {
  const { tree, listed } = project();
  await tree.open(ROOT);
  assert.deepEqual(names(tree), ["lib", "A.md", "b.txt"]);
  assert.deepEqual(listed, [ROOT]);
});

test("FR-1 reads a folder when it is first opened", async () => {
  const { tree } = project();
  await tree.open(ROOT);
  await tree.toggle(`${ROOT}lib`);
  assert.deepEqual(names(tree), ["lib", "  main.dart", "A.md", "b.txt"]);
  await tree.toggle(`${ROOT}lib`);
  assert.deepEqual(names(tree), ["lib", "A.md", "b.txt"]);
});

test("FR-1 moves with the arrow keys and opens a file with Enter", async () => {
  const { tree } = project();
  await tree.open(ROOT);
  await tree.key("ArrowDown");
  assert.equal(tree.selected, `${ROOT}lib`);
  await tree.key("ArrowRight");
  await tree.key("ArrowRight");
  assert.equal(tree.selected, `${ROOT}lib/main.dart`);
  assert.equal(await tree.key("Enter"), `${ROOT}lib/main.dart`);
  await tree.key("ArrowLeft");
  assert.equal(tree.selected, `${ROOT}lib`);
  await tree.key("ArrowLeft");
  assert.deepEqual(names(tree), ["lib", "A.md", "b.txt"]);
});

test("FR-5 a change on disk reads the changed folder again", async () => {
  const { tree, folders } = project();
  await tree.open(ROOT);
  await tree.toggle(`${ROOT}lib`);
  folders.set(`${ROOT}lib`, [file(`${ROOT}lib/`, "new.dart")]);
  await tree.changed([`${ROOT}lib/new.dart`]);
  assert.deepEqual(names(tree), ["lib", "  new.dart", "A.md", "b.txt"]);
});

test("FR-5 forgets a folder that is gone", async () => {
  const { tree, folders } = project();
  await tree.open(ROOT);
  await tree.toggle(`${ROOT}lib`);
  folders.delete(`${ROOT}lib`);
  folders.set(ROOT, [file(ROOT, "A.md")]);
  await tree.changed([`${ROOT}lib`]);
  assert.deepEqual(names(tree), ["A.md"]);
  assert.deepEqual(tree.expanded(), []);
});

test("FR-1 brings back the folders that were open", async () => {
  const { tree } = project();
  await tree.open(ROOT, [`${ROOT}lib`, `${ROOT}missing`]);
  assert.deepEqual(names(tree), ["lib", "  main.dart", "A.md", "b.txt"]);
});
