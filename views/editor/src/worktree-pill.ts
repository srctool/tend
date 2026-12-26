// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// "<worktree> · <branch>" (FR-26, TD-9). Choosing one opens its folder as a project in Croft
// (`projects.open`), which asks the user the first time. Each project keeps its own view state,
// so unsaved edits stay with the worktree they were made in.

import { en } from "@srctool/tend-shared";

import { hostWorktrees, listWorktrees, type Worktree, type WorktreeClient } from "./worktrees.js";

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
    try {
      return await hostWorktrees(client, project.id);
    } catch {
      // A Croft without `projects.worktrees`: read git's files, which a main checkout can.
    }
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
  if (!chosen || chosen.current) return undefined;
  if (!chosen.uri) return en.worktree.noSwitch;
  try {
    await client.request("projects.open", { uri: chosen.uri });
    return undefined;
  } catch {
    return en.worktree.noSwitch;
  }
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
