// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { test } from "node:test";

import { chooseWorktree, pillLabel } from "./worktree-pill.js";
import { listWorktrees } from "./worktrees.js";

const root = "file:///p/repo";

/** Files by address; a folder is any address that others start with. */
function disk(files: Record<string, string>, pick: string | null = null) {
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
      if (method === "projects.active") return { project: { id: "p" } };
      if (method === "projects.roots") return { roots: [root] };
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
    },
    {
      name: "feature b",
      path: "/p/trees/feature b",
      branch: "feat/b",
      head: null,
      current: false,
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

test("FR-26 choosing another worktree says that switching needs Croft", async () => {
  const other = disk(repo, "/p/trees/feature b");
  assert.match((await chooseWorktree(other)) ?? "", /can't switch/);
  assert.equal(other.asked.length, 1);
  assert.equal(await chooseWorktree(disk(repo, "/p/repo")), undefined);
  assert.equal(await chooseWorktree(disk(repo)), undefined);
});
