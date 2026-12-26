// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// The repository's worktrees, read from git's own files (FR-26): no git process, no Graft.
// `fs` stays inside the project, so only a main checkout can list them; in a linked worktree
// `.git` is a file that points outside.

export interface WorktreeClient {
  request(method: string, params?: unknown): Promise<unknown>;
}

export interface Worktree {
  name: string;
  path: string;
  /** Null when HEAD is detached, or out of reach. */
  branch: string | null;
  /** The commit of a detached HEAD. */
  head: string | null;
  current: boolean;
  /** The `file://` address `projects.open` takes; absent when only the project's own is known. */
  uri?: string;
}

const lastPart = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

const fileUri = (path: string) =>
  /^([a-zA-Z]:)?[\\/]/.test(path)
    ? new URL(
        `file://${path.startsWith("/") ? "" : "/"}${encodeURI(path).replace(/[?#]/g, encodeURIComponent)}`,
      ).href
    : undefined;

function parseHead(text: string) {
  const line = text.trim();
  const ref = /^ref: refs\/heads\/(.+)$/.exec(line)?.[1];
  return { branch: ref ?? null, head: ref || line.startsWith("ref:") ? null : line };
}

/** `gitdir` names the worktree's `.git` file, relative to its own folder with newer git. */
function worktreePath(gitdir: string, entry: string, base: string): string {
  const file = gitdir.trim();
  let full = file;
  if (!/^([a-zA-Z]:)?[\\/]/.test(file)) {
    const at = new URL(file, `${entry}/`);
    full = decodeURIComponent(at.pathname);
    // Croft's addresses carry the project's id instead of its folder: show these from the root.
    const inside = `${decodeURIComponent(new URL(base).pathname)}/`;
    if (at.protocol !== "file:" && full.startsWith(inside)) full = full.slice(inside.length);
  }
  return full.replace(/[\\/]\.git$/, "");
}

/**
 * Undefined when the folder is no repository. The open project is first. `name` is its folder's
 * name, which Croft's `croft://local/{projectId}/` address does not carry.
 */
export async function listWorktrees(
  client: WorktreeClient,
  root: string,
  name?: string,
): Promise<Worktree[] | undefined> {
  const base = root.replace(/\/+$/, "");
  const path = decodeURIComponent(new URL(base).pathname);
  const read = async (uri: string) =>
    ((await client.request("fs.read", { uri, encoding: "utf8" })) as { content: string }).content;

  let kind: string;
  try {
    ({ kind } = (await client.request("fs.stat", { uri: `${base}/.git` })) as { kind: string });
  } catch {
    return undefined;
  }
  const here = { name: name || lastPart(path), path, branch: null, head: null, current: true };
  if (kind !== "dir") return [here];

  let main: Worktree;
  try {
    main = { ...here, ...parseHead(await read(`${base}/.git/HEAD`)) };
  } catch {
    return [here];
  }
  let entries: { uri: string; kind: string }[] = [];
  try {
    ({ entries } = (await client.request("fs.list", { uri: `${base}/.git/worktrees` })) as {
      entries: { uri: string; kind: string }[];
    });
  } catch {
    // No folder: the repository has never had a linked worktree.
  }
  const linked = await Promise.all(
    entries
      .filter((entry) => entry.kind === "dir")
      .map(async ({ uri }): Promise<Worktree | undefined> => {
        try {
          const [gitdir, head] = await Promise.all([read(`${uri}/gitdir`), read(`${uri}/HEAD`)]);
          const at = worktreePath(gitdir, uri, base);
          const address = fileUri(at);
          const found = { name: lastPart(at), path: at, ...parseHead(head), current: false };
          return address ? { ...found, uri: address } : found;
        } catch {
          return undefined;
        }
      }),
  );
  return [
    main,
    ...linked.filter((each) => each !== undefined).sort((a, b) => a.name.localeCompare(b.name)),
  ];
}

interface HostWorktree {
  uri: string;
  branch?: string;
  head?: string;
  current: boolean;
}

/**
 * Croft's own answer (`projects.worktrees`), which also works from a linked worktree. The open one
 * is first. Throws on a Croft that does not have the method.
 */
export async function hostWorktrees(
  client: WorktreeClient,
  projectId: string,
): Promise<Worktree[] | undefined> {
  const { worktrees } = (await client.request("projects.worktrees", { projectId })) as {
    worktrees: HostWorktree[];
  };
  const list = worktrees.map(({ uri, branch, head, current }) => {
    const path = decodeURIComponent(new URL(uri).pathname).replace(/^\/(?=[a-zA-Z]:)/, "");
    return {
      name: lastPart(path),
      path,
      uri,
      branch: branch ?? null,
      head: branch ? null : (head ?? null),
      current,
    };
  });
  return list.length ? list.sort((a, b) => Number(b.current) - Number(a.current)) : undefined;
}
