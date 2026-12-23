// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// The terminal panel: tabs over the host's PTY (FR-7, FR-8).

import { connectView, type Transport, windowTransport } from "@srctool/sprout";
import { applyTheme, en, FALLBACK, isDark } from "@srctool/tend-shared";

import "@xterm/xterm/css/xterm.css";

import { Panel } from "./panel.js";
import { connectTerminals } from "./session.js";

// The dev harness sets `tendTransport`; inside Croft the view talks to its parent window.
const host = globalThis as unknown as { tendTransport?: Transport; tendSpike?: unknown };
const croft = connectView(host.tendTransport ?? windowTransport());
const terminals = connectTerminals(croft);

function colors(tokens: Record<string, string>) {
  const fallback = FALLBACK[isDark(tokens) ? "dark" : "light"];
  const pick = (name: string) => tokens[name] ?? (fallback[name] as string);
  return {
    background: pick("--camo-color-surface"),
    foreground: pick("--camo-color-on-surface"),
    cursor: pick("--camo-color-primary"),
  };
}

async function start(): Promise<void> {
  const { theme } = await croft.ready;
  applyTheme(document.documentElement, theme);
  let panel: Panel | undefined;
  let current = theme;
  croft.onNotification("theme.changed", (params) => {
    ({ tokens: current } = params as { tokens: Record<string, string> });
    applyTheme(document.documentElement, current);
    panel?.setTheme(colors(current));
  });
  const parent = document.getElementById("terminal") as HTMLElement;

  const { project } = await croft.request("projects.active");
  if (!project) return void parent.append(en.terminal.noProject);
  const { roots } = await croft.request("projects.roots", { projectId: project.id });
  if (roots.length === 0) return void parent.append(en.terminal.noFolder);

  panel = new Panel(parent, terminals, roots, colors(current));
  host.tendSpike = await panel.add();
}

void start();
