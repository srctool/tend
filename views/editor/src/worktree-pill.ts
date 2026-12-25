// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// "<worktree> · <branch>" (FR-26, TD-9). It lists the worktrees; switching waits for Croft to
// let a sprout open a project (srctool/croft#260).

import { en } from "@srctool/tend-shared";

import { listWorktrees, type Worktree, type WorktreeClient } from "./worktrees.js";

export function pillLabel({ name, branch, head }: Worktree): string {
  const at = branch ?? head?.slice(0, 7);
  return at ? `${name} · ${at}` : name;
}

export async function projectWorktrees(client: WorktreeClient): Promise<Worktree[] | undefined> {
  try {
    const { project } = (await client.request("projects.active")) as {
      project?: { id: string; name: string };
    };
    if (!project) return undefined;
    const { roots } = (await client.request("projects.roots", { projectId: project.id })) as {
      roots: string[];
    };
    return roots[0] ? await listWorktrees(client, roots[0], project.name) : undefined;
  } catch {
    return undefined;
  }
}

/** Shows the list. Returns what to tell the user when the choice can't be carried out. */
export async function chooseWorktree(client: WorktreeClient): Promise<string | undefined> {
  const list = await projectWorktrees(client);
  if (!list) return undefined;
  const { ids } = (await client.request("ui.quickPick", {
    placeholder: en.worktree.placeholder,
    items: list.map((each) => ({
      id: each.path,
      label: pillLabel(each),
      description: each.current ? en.worktree.current : each.path,
    })),
  })) as { ids: string[] | null };
  const chosen = list.find((each) => each.path === ids?.[0]);
  return chosen && !chosen.current ? en.worktree.noSwitch : undefined;
}

export function worktreePill(
  button: HTMLButtonElement,
  client: WorktreeClient,
  report: (message: string) => void,
) {
  const refresh = async () => {
    const current = (await projectWorktrees(client))?.[0];
    button.hidden = !current;
    button.textContent = current ? pillLabel(current) : "";
  };
  button.addEventListener("click", () => {
    void chooseWorktree(client).then((message) => {
      if (message) report(message);
      return refresh();
    });
  });
  // A checkout elsewhere changes HEAD without telling the view.
  window.addEventListener("focus", () => void refresh());
  return { refresh };
}
