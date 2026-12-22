// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// M0 spike: one terminal in the active project's root. Tabs come with M1-7.

import { connectView, type Transport, windowTransport } from "@srctool/sprout";
import { applyTheme, FALLBACK, isDark } from "@srctool/tend-shared";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";

import "@xterm/xterm/css/xterm.css";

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
  const term = new Terminal({ fontSize: 13, scrollback: 10_000, theme: colors(theme) });
  croft.onNotification("theme.changed", (params) => {
    const { tokens } = params as { tokens: Record<string, string> };
    applyTheme(document.documentElement, tokens);
    term.options.theme = colors(tokens);
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  const parent = document.getElementById("terminal") as HTMLElement;
  term.open(parent);
  fit.fit();

  const { project } = await croft.request("projects.active");
  if (!project) return void term.write("No project is open.");
  const { roots } = await croft.request("projects.roots", { projectId: project.id });
  const root = roots[0];
  if (!root) return void term.write("This project has no folder.");

  const session = await terminals.open(term, root);
  term.onResize(({ cols, rows }) => session.resize(cols, rows));
  new ResizeObserver(() => fit.fit()).observe(parent);
  term.focus();
  host.tendSpike = { term, session };
}

void start();
