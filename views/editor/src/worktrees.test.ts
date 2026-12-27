// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { test } from "node:test";

import { chooseWorktree, pillLabel, projectWorktrees } from "./worktree-pill.js";
import { listWorktrees } from "./worktrees.js";

const root = "file:///p/repo";

/** Files by address; a folder is any address that others start with. */
function disk(
  files: Record<string, string>,
  pick: string | null = null,
  project = { root, name: "repo" },
) {
  const asked: unknown[] = [];
  return {
    asked,
    async request(method: string, params?: unknown): Promise<unknown> {
      const { uri } = (params ?? {}) as { uri: string };
      const under = Object.keys(files).filter((each) => each.startsWith(`${uri}/`));
      if (method === "fs.read" && uri in files) return { content: files[uri] };
      if (method === "fs.stat" && (uri in files || under.length))
        return { kind: uri in files ? "file" : "dir" };
      if (method === "fs.list" && under.length) {
        const names = new Set(under.map((each) => each.slice(uri.length + 1).split("/")[0]));
        return { entries: [...names].map((name) => ({ uri: `${uri}/${name}`, kind: "dir" })) };
      }
      if (method === "projects.active") return { project: { id: "p", name: project.name } };
      if (method === "projects.roots") return { roots: [project.root] };
      if (method === "ui.quickPick") {
        asked.push(params);
        return { ids: pick ? [pick] : null };
      }
      throw new Error(`not found: ${method} ${uri}`);
    },
  };
}

const repo = {
  [`${root}/.git/HEAD`]: "ref: refs/heads/develop\n",
  [`${root}/.git/worktrees/b/gitdir`]: "/p/trees/feature b/.git\n",
  [`${root}/.git/worktrees/b/HEAD`]: "ref: refs/heads/feat/b\n",
  [`${root}/.git/worktrees/a/gitdir`]: "../../../.worktree/a/.git\n",
  [`${root}/.git/worktrees/a/HEAD`]: "0123456789abcdef\n",
  [`${root}/.git/worktrees/broken/HEAD`]: "ref: refs/heads/x\n",
};

test("FR-26 lists worktrees from the git files", async () => {
  const list = await listWorktrees(disk(repo), `${root}/`);
  assert.deepEqual(list, [
    { name: "repo", path: "/p/repo", branch: "develop", head: null, current: true },
    {
      name: "a",
      path: "/p/repo/.worktree/a",
      branch: null,
      head: "0123456789abcdef",
      current: false,
      uri: "file:///p/repo/.worktree/a",
    },
    {
      name: "feature b",
      path: "/p/trees/feature b",
      branch: "feat/b",
      head: null,
      current: false,
      uri: "file:///p/trees/feature%20b",
    },
  ]);
});

test("FR-26 shows worktree and branch", async () => {
  const list = (await listWorktrees(disk(repo), root)) ?? [];
  assert.deepEqual(list.map(pillLabel), ["repo · develop", "a · 0123456", "feature b · feat/b"]);
});

test("FR-26 a linked worktree shows its folder only; no repository, nothing", async () => {
  const linked = disk({ [`${root}/.git`]: "gitdir: /main/.git/worktrees/repo\n" });
  assert.deepEqual((await listWorktrees(linked, root))?.map(pillLabel), ["repo"]);
  assert.equal(await listWorktrees(disk({ [`${root}/a.txt`]: "" }), root), undefined);
});

/** A Croft that has `projects.open`, and `projects.worktrees` when `host` is given. */
function croftWith(files: ReturnType<typeof disk>, host?: unknown[], refuse = false) {
  const calls: { method: string; params: unknown }[] = [];
  return {
    calls,
    async request(method: string, params?: unknown): Promise<unknown> {
      calls.push({ method, params });
      if (method === "projects.open") {
        if (refuse) throw new Error("croft-broker-call-denied");
        return { project: { id: "q", name: "other" } };
      }
      if (method === "projects.worktrees" && host) return { worktrees: host };
      return files.request(method, params);
    },
  };
}

const opened = (croft: ReturnType<typeof croftWith>) =>
  croft.calls.filter((each) => each.method === "projects.open").map((each) => each.params);

test("FR-26 switches and keeps unsaved edits", async () => {
  const croft = croftWith(disk(repo, "/p/trees/feature b"));
  assert.equal(await chooseWorktree(croft), undefined);
  assert.deepEqual(opened(croft), [{ uri: "file:///p/trees/feature%20b" }]);
  // Each project keeps its own view state, so switching writes nothing.
  assert.equal(croft.calls.filter((each) => each.method === "fs.write").length, 0);
});

test("FR-26 choosing the open worktree, or nothing, opens nothing", async () => {
  for (const pick of ["/p/repo", null]) {
    const croft = croftWith(disk(repo, pick));
    assert.equal(await chooseWorktree(croft), undefined);
    assert.deepEqual(opened(croft), []);
  }
});

test("FR-26 says so when Croft does not open the worktree", async () => {
  const croft = croftWith(disk(repo, "/p/trees/feature b"), undefined, true);
  assert.match((await chooseWorktree(croft)) ?? "", /Couldn't switch/);
});

test("FR-26 asks Croft for the worktrees, so a linked one can switch back", async () => {
  const linked = disk({ [`${root}/.git`]: "gitdir: /main/.git/worktrees/repo\n" }, "/main");
  const croft = croftWith(linked, [
    { uri: "file:///main", branch: "develop", head: "abc", current: false },
    { uri: "file:///trees/feature%20b", head: "0123456789abcdef", current: true },
  ]);
  const list = await projectWorktrees(croft);
  assert.deepEqual(list?.map(pillLabel), ["feature b · 0123456", "main · develop"]);
  await chooseWorktree(croft);
  assert.deepEqual(opened(croft), [{ uri: "file:///main" }]);
});

test("FR-26 an empty list from Croft means no repository", async () => {
  assert.equal(await projectWorktrees(croftWith(disk({}), [])), undefined);
});

// Croft addresses a project by its id, not by its folder (`croft://local/{projectId}/`).
test("FR-26 in Croft the open worktree is named after the project, not its id", async () => {
  const croft = "croft://local/01J8ZK/";
  const files = disk(
    {
      "croft://local/01J8ZK/.git/HEAD": "ref: refs/heads/develop\n",
      "croft://local/01J8ZK/.git/worktrees/a/gitdir": "../../../.worktree/a/.git\n",
      "croft://local/01J8ZK/.git/worktrees/a/HEAD": "ref: refs/heads/feat/a\n",
    },
    null,
    { root: croft, name: "repo" },
  );
  const list = await projectWorktrees(files);
  assert.deepEqual(list?.map(pillLabel), ["repo · develop", "a · feat/a"]);
  assert.equal(list?.[1]?.path, ".worktree/a");
});
