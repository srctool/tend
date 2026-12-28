// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// T4: what an agent ran with its own shell, shown read only (FR-11). Farmhand publishes each
// command with its output so far; this turns those into what to add to the chat's tab.

import type { AgentCommandPayload } from "@srctool/sprout";

/** Where Farmhand publishes them. */
export const AGENT_COMMANDS = "srctool.farmhand.agent.command";

export interface Mirrored {
  command: string;
  output: string;
}

export const chatOf = (event: AgentCommandPayload) => ({
  key: event.chat?.id ?? event.agent,
  name: event.chat?.title ?? event.agent,
});

/** The text to write, given what the tab last showed. */
export function mirrorText(
  last: Mirrored | undefined,
  event: AgentCommandPayload,
): { text: string; shown: Mirrored } {
  const output = event.output ?? "";
  const shown = { command: event.command, output };
  // The same command still running: only what is new.
  if (last?.command === event.command && output.startsWith(last.output)) {
    return { text: output.slice(last.output.length), shown };
  }
  const gap = last ? "\n" : "";
  return { text: `${gap}$ ${event.command}\n${output}`, shown };
}
