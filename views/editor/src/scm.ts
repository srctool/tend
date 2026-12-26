// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// Changed lines from whoever provides `scm` (FR-13): Graft, whose `diff` this follows.

import type { Hunk } from "./gutter.js";

export interface ScmClient {
  request(method: string, params?: unknown): Promise<unknown>;
}

/** The project root that holds `uri`, and the path under it. */
export function placeIn(roots: readonly string[], uri: string) {
  const root = roots
    .filter((each) => uri.startsWith(`${each.replace(/\/$/, "")}/`))
    .sort((a, b) => b.length - a.length)[0];
  if (!root) return undefined;
  return { root, path: decodeURIComponent(uri.slice(root.replace(/\/$/, "").length + 1)) };
}

/** Undefined when there is nothing to ask or nobody to answer: then there is no gutter. */
export function scmHunks(client: ScmClient) {
  return async (uri: string): Promise<Hunk[] | undefined> => {
    try {
      const { project } = (await client.request("projects.active")) as {
        project?: { id: string };
      };
      if (!project) return undefined;
      const { roots } = (await client.request("projects.roots", { projectId: project.id })) as {
        roots: string[];
      };
      const place = placeIn(roots, uri);
      if (!place) return undefined;
      const { hunks } = (await client.request("providers.call", {
        interface: "scm",
        method: "diff",
        params: { ...place, side: "worktree", context: 0 },
      })) as { hunks: Hunk[] };
      return hunks;
    } catch {
      return undefined;
    }
  };
}
