// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// T7: the file changed on disk while it had unsaved edits, or is gone.

import { en } from "@srctool/tend-shared";

export interface ConflictActions {
  keepMine(): void;
  loadTheirs(): void;
  compare(): void;
}

export function conflictBar(
  kind: "conflict" | "deleted",
  name: string,
  comparing: boolean,
  actions: ConflictActions,
): HTMLElement {
  const bar = document.createElement("div");
  bar.className = "conflict";
  bar.setAttribute("role", "alert");
  const text = bar.appendChild(document.createElement("span"));
  text.textContent = kind === "deleted" ? en.editor.deleted(name) : en.editor.changed(name);
  if (kind === "deleted") return bar;
  const buttons: Array<[string, () => void]> = [
    [en.editor.keepMine, actions.keepMine],
    [en.editor.loadTheirs, actions.loadTheirs],
    [en.editor.compare, actions.compare],
  ];
  for (const [label, run] of buttons) {
    const button = bar.appendChild(document.createElement("button"));
    button.type = "button";
    button.textContent = label;
    if (label === en.editor.compare) button.setAttribute("aria-pressed", String(comparing));
    button.addEventListener("click", run);
  }
  return bar;
}
