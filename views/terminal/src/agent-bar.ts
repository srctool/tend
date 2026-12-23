// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// T3: what marks a tab as an agent's run (FR-10). Typing stays allowed.

import { en } from "@srctool/tend-shared";

export function agentBar(running: boolean, stop: () => void): HTMLElement {
  const bar = document.createElement("div");
  bar.className = "agent";
  const note = bar.appendChild(document.createElement("span"));
  note.textContent = en.terminal.byAgent;
  if (running) {
    const button = bar.appendChild(document.createElement("button"));
    button.type = "button";
    button.textContent = en.terminal.stop;
    button.addEventListener("click", stop);
  }
  return bar;
}
