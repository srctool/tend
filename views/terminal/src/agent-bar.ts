// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// T3 and T4: what marks a tab as an agent's (FR-10, FR-11). A run can be typed into.

import { en } from "@srctool/tend-shared";

export function agentBar(text: string, stop?: () => void): HTMLElement {
  const bar = document.createElement("div");
  bar.className = "agent";
  const note = bar.appendChild(document.createElement("span"));
  note.textContent = text;
  if (stop) {
    const button = bar.appendChild(document.createElement("button"));
    button.type = "button";
    button.textContent = en.terminal.stop;
    button.addEventListener("click", stop);
  }
  return bar;
}
