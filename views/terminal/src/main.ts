// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// The terminal panel: tabs over the host's PTY (FR-7, FR-8).

import {
  type AgentCommandPayload,
  connectView,
  type McpCaller,
  type Transport,
  windowTransport,
} from "@srctool/sprout";
import {
  applyTheme,
  en,
  FALLBACK,
  isDark,
  Runs,
  readPrefs,
  type SettingsClient,
  withSetting,
} from "@srctool/tend-shared";

import "@xterm/xterm/css/xterm.css";

import { AGENT_COMMANDS } from "./mirror.js";
import { Panel } from "./panel.js";
import { connectTerminals } from "./session.js";
import { HELLO, STATE } from "./shared.js";
import { commandLine, runTools } from "./tools.js";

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

let ready: (panel: Panel) => void;
const whenReady = new Promise<Panel>((resolve) => {
  ready = resolve;
});

/** FR-12: the companion asks for the tabs; from then on it is told when they change. */
function shareWithCompanion(panel: Panel): void {
  let watched = false;
  let due: ReturnType<typeof setTimeout> | undefined;
  const publish = () => {
    due = undefined;
    const payload = panel.snapshot() as never;
    croft.request("events.publish", { topic: STATE, payload }).catch(() => {});
  };
  panel.changed = () => {
    if (watched && due === undefined) due = setTimeout(publish, 50);
  };
  croft.onNotification("events.event", (params) => {
    const { topic, payload } = params as { topic: string; payload: unknown };
    if (topic === AGENT_COMMANDS) panel.mirror(payload as AgentCommandPayload);
    if (topic === HELLO) {
      watched = true;
      panel.changed();
    }
  });
  croft.request("events.subscribe", { topic: AGENT_COMMANDS }).catch(() => {});
  croft.request("events.subscribe", { topic: HELLO }).catch(() => {});
}

const callTool = runTools({
  runs: new Runs(async (command, opts, events) => {
    const run = (await whenReady).run(commandLine(command, opts.env), opts, events);
    croft.request("companions.show", { viewId: "terminals" }).catch(() => {});
    return run;
  }),
  problems: (path) =>
    croft.request("sidecar.call", {
      method: "tend.lsp.problems",
      params: path === undefined ? {} : { path },
    }),
  roots: async () => {
    const { project } = await croft.request("projects.active");
    if (!project) return [];
    return (await croft.request("projects.roots", { projectId: project.id })).roots;
  },
});
croft.handle("mcp.call", async (params) => {
  const { tool, input, caller } = params as { tool: string; input: unknown; caller?: McpCaller };
  return { output: (await callTool(tool, input, caller)) as never };
});

const NEW_TERMINAL = "srctool.tend.terminal.new";
const execute = (params: unknown) => {
  // Another view's commands arrive here too.
  if ((params as { id: string }).id === NEW_TERMINAL) void whenReady.then((panel) => panel.add());
};
croft.onNotification("commands.execute", execute);
croft.handle("commands.execute", async (params) => {
  execute(params);
  return null;
});
croft
  .request("commands.register", { id: NEW_TERMINAL, title: en.terminal.newTerminal })
  .catch(() => {});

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
  let prefs = await readPrefs(croft as unknown as SettingsClient);
  panel.setPrefs(prefs);
  croft.onNotification("settings.changed", (params) => {
    const { key, value } = params as { key: string; value: unknown };
    prefs = withSetting(prefs, key, value);
    panel?.setPrefs(prefs);
  });
  ready(panel);
  // Farmhand publishes what an agent ran itself; without Farmhand nothing ever arrives.
  shareWithCompanion(panel);
  host.tendSpike = await panel.add();
}

void start();
