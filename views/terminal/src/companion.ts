// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// The Terminal companion (FR-12): one of the panel's terminals beside another sprout. It can be
// typed into; the size stays the panel's, so the two never fight over the PTY.

import { connectView, type Transport, windowTransport } from "@srctool/sprout";
import { applyTheme, en } from "@srctool/tend-shared";
import { Terminal } from "@xterm/xterm";

import "@xterm/xterm/css/xterm.css";

import { Followed, HELLO, type SharedState, STATE } from "./shared.js";

const host = globalThis as unknown as { tendTransport?: Transport; tendReady?: boolean };
const croft = connectView(host.tendTransport ?? windowTransport());
const root = document.getElementById("companion") as HTMLElement;

const list = root.appendChild(document.createElement("select"));
list.setAttribute("aria-label", en.terminal.companion);
const note = root.appendChild(document.createElement("p"));
note.className = "note";
note.textContent = en.terminal.noRuns;
const screen = root.appendChild(document.createElement("div"));
screen.className = "screen";

const followed = new Followed();
const term = new Terminal({ scrollback: 5000, screenReaderMode: true, convertEol: false });
term.open(screen);
term.onData((data) => {
  const terminalId = followed.current()?.terminalId;
  if (terminalId) croft.request("terminal.write", { terminalId, data }).catch(() => {});
});

function render(redraw: boolean): void {
  list.replaceChildren(...followed.terminals.map((each) => new Option(each.name, String(each.id))));
  list.value = String(followed.shown ?? "");
  const current = followed.current();
  note.hidden = current !== undefined;
  list.hidden = screen.hidden = current === undefined;
  if (!redraw) return;
  term.reset();
  if (!current) return;
  term.options.convertEol = !current.terminalId;
  term.options.disableStdin = !current.terminalId;
  term.resize(current.cols, current.rows);
  term.write(current.log);
}

list.addEventListener("change", () => {
  followed.show(Number(list.value));
  render(true);
});

croft.onNotification("terminal.data", (params) => {
  const { terminalId, data } = params as { terminalId: string; data: string };
  if (followed.data(terminalId, data)) term.write(data);
});
croft.onNotification("events.event", (params) => {
  const { topic, payload } = params as { topic: string; payload: unknown };
  if (topic === STATE) render(followed.apply(payload as SharedState));
});

/** The panel answers with its tabs; asked again each time the companion comes back into view. */
const hello = () => croft.request("events.publish", { topic: HELLO, payload: {} }).catch(() => {});

render(false);
void croft.ready.then(async ({ theme }) => {
  applyTheme(document.documentElement, theme);
  await croft.request("events.subscribe", { topic: STATE }).catch(() => {});
  await hello();
  host.tendReady = true;
});
croft.onNotification("lifecycle.shown", () => void hello());
croft.onNotification("theme.changed", (params) => {
  applyTheme(document.documentElement, (params as { tokens: Record<string, string> }).tokens);
});
