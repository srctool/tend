// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { test } from "node:test";

import { EditorState } from "@codemirror/state";

import { DocumentStore, type FsClient, SaveConflict } from "./documents.js";
import { saveAll } from "./save.js";
import { mirror, Panes, paneKey, replaceWith } from "./split.js";
import { closeTab, emptyLayout, openTab, split } from "./tabs.js";

const A = "croft://p/a.txt";

function disk(files: Record<string, string>) {
  const calls: string[] = [];
  let clock = 1;
  const stamps: Record<string, number> = {};
  const client = {
    async request(method: string, { uri, content }: { uri: string; content?: string }) {
      calls.push(method);
      if (method !== "fs.write" && files[uri] === undefined) throw new Error("not found");
      if (method === "fs.read") return { content: btoa(files[uri] as string) };
      if (method === "fs.write") {
        files[uri] = atob(content as string);
        stamps[uri] = ++clock;
        return null;
      }
      return { size: (files[uri] as string).length, modifiedMs: stamps[uri] ?? 1 };
    },
  } as FsClient;
  const remove = (uri: string) => {
    delete files[uri];
  };
  const touch = (uri: string, content: string) => {
    files[uri] = content;
    stamps[uri] = ++clock;
  };
  return { client, files, calls, touch, remove };
}

const type = (store: DocumentStore, uri: string, insert: string) => {
  const doc = store.get(uri);
  assert.ok(doc);
  store.update(uri, doc.text.replace(0, 0, EditorState.create({ doc: insert }).doc));
};

test("FR-1 saves through fs.write", async () => {
  const { client, files, calls } = disk({ [A]: "one\r\ntwo\r\n" });
  const store = new DocumentStore(client);
  await store.open(A);
  assert.equal(store.dirty(A), false);
  await store.save(A);
  assert.equal(calls.includes("fs.write"), false, "an unchanged file is not written");

  type(store, A, "new ");
  assert.equal(store.dirty(A), true);
  await store.save(A);
  assert.equal(files[A], "new one\r\ntwo\r\n");
  assert.equal(store.dirty(A), false);
});

test("FR-1 never overwrites a file that changed on disk", async () => {
  const { client, files, touch } = disk({ [A]: "one" });
  const store = new DocumentStore(client);
  await store.open(A);
  type(store, A, "mine ");
  touch(A, "theirs");

  await assert.rejects(store.save(A), SaveConflict);
  assert.equal(files[A], "theirs");
  assert.equal(store.dirty(A), true);
  assert.match((await saveAll(store))[0] as string, /a\.txt changed on disk/);
});

test("FR-1 an unsaved buffer survives a restore and still sees a disk change", async () => {
  const { client, files, touch } = disk({ [A]: "one" });
  const first = new DocumentStore(client);
  await first.open(A);
  type(first, A, "mine ");
  const kept = JSON.parse(JSON.stringify(first.unsaved()));

  const second = new DocumentStore(client);
  second.restore(kept[0]);
  assert.equal(second.dirty(A), true);
  touch(A, "theirs");
  await assert.rejects(second.save(A), SaveConflict);
  assert.equal(files[A], "theirs");
});

test("FR-1 one document for two splits", async () => {
  const { client, calls } = disk({ [A]: "one" });
  const store = new DocumentStore(client);
  const [left, right] = await Promise.all([store.open(A), store.open(A)]);
  assert.equal(left, right);
  assert.equal(calls.filter((c) => c === "fs.read").length, 1);

  const panes = new Panes();
  panes.states.set(paneKey(0, A), EditorState.create({ doc: left.text }));
  panes.states.set(paneKey(1, A), EditorState.create({ doc: left.text }));
  const tr = (panes.states.get(paneKey(0, A)) as EditorState).update({
    changes: { from: 0, insert: "x" },
  });
  const spec = mirror(tr);
  assert.ok(spec);
  panes.apply(A, spec, [paneKey(0, A)]);
  assert.equal(panes.states.get(paneKey(1, A))?.doc.toString(), "xone");
  const echoed = (panes.states.get(paneKey(1, A)) as EditorState).update(spec);
  assert.equal(mirror(echoed), undefined, "a mirrored change is not sent back");
});

test("FR-1 tabs and split", () => {
  let layout = openTab(openTab(emptyLayout(), "a"), "b");
  assert.deepEqual(layout.groups, [{ tabs: ["a", "b"], active: "b" }]);
  layout = split(layout);
  assert.deepEqual(layout.groups[1], { tabs: ["b"], active: "b" });
  assert.equal(split(layout), layout, "two groups at most");
  layout = closeTab(layout, "b", 1);
  assert.equal(layout.groups.length, 1);
  layout = closeTab(layout, "b", 0);
  assert.deepEqual(layout.groups[0], { tabs: ["a"], active: "a" });
  layout = closeTab(layout, "a", 0);
  assert.deepEqual(layout.groups, [{ tabs: [] }]);
});

test("FR-5 reloads when unmodified", async () => {
  const { client, touch } = disk({ [A]: "one\ntwo" });
  const store = new DocumentStore(client);
  await store.open(A);
  assert.equal(await store.onExternalChange(A), "same");
  touch(A, "one\nTWO");
  assert.equal(await store.onExternalChange(A), "reload");
  assert.equal(store.get(A)?.text.toString(), "one\nTWO");
  assert.equal(store.dirty(A), false);
});

test("FR-5 shows the bar when modified", async () => {
  const { client, files, touch } = disk({ [A]: "one" });
  const store = new DocumentStore(client);
  await store.open(A);
  type(store, A, "mine ");
  touch(A, "theirs");
  assert.equal(await store.onExternalChange(A), "conflict");
  assert.equal(store.get(A)?.text.toString(), "mine one");
  await assert.rejects(store.save(A), SaveConflict);

  store.keepMine(A);
  await store.save(A);
  assert.equal(files[A], "mine one");

  type(store, A, "more ");
  touch(A, "theirs again");
  await store.onExternalChange(A);
  store.loadTheirs(A);
  assert.equal(store.get(A)?.text.toString(), "theirs again");
  assert.equal(store.dirty(A), false);
});

test("FR-5 our own save is not someone else's change", async () => {
  const { client } = disk({ [A]: "one" });
  const store = new DocumentStore(client);
  await store.open(A);
  type(store, A, "x");
  const saving = store.save(A);
  const heard = store.onExternalChange(A);
  await saving;
  assert.equal(await heard, "same");
});

test("FR-5 keeps text of a deleted file", async () => {
  const { client, files, remove } = disk({ [A]: "one" });
  const store = new DocumentStore(client);
  await store.open(A);
  remove(A);
  assert.equal(await store.onExternalChange(A), "deleted");
  assert.equal(store.get(A)?.text.toString(), "one");
  assert.equal(store.dirty(A), true);
  await store.save(A);
  assert.equal(files[A], "one");
  assert.equal(store.dirty(A), false);
});

test("FR-5 a reload keeps cursors outside the change", () => {
  const before = EditorState.create({ doc: "aaa\nbbb\nccc", selection: { anchor: 9 } });
  const after = EditorState.create({ doc: "aaa\nbbbbbb\nccc" });
  const next = before.update(replaceWith(before.doc, after.doc)).state;
  assert.equal(next.doc.toString(), after.doc.toString());
  assert.equal(next.selection.main.head, 12);
});
