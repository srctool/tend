// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// T2: the terminal panel. One xterm.js per tab; only the active one is on screen.

import type { AgentCommandPayload } from "@srctool/sprout";
import {
  DEFAULTS,
  en,
  type Prefs,
  type RunEvents,
  type RunOptions,
  type RunProcess,
} from "@srctool/tend-shared";
import { FitAddon } from "@xterm/addon-fit";
import { type ITheme, Terminal } from "@xterm/xterm";

import { agentBar } from "./agent-bar.js";
import { startFailure } from "./failure.js";
import { chatOf, type Mirrored, mirrorText } from "./mirror.js";
import type { connectTerminals, Session } from "./session.js";
import { keepEnd, type SharedState } from "./shared.js";
import {
  activateTab,
  addBackgroundTab,
  addTab,
  exitTab,
  noTabs,
  removeTab,
  renameTab,
  type Tab,
  type Tabs,
} from "./tabs.js";

interface Screen {
  term: Terminal;
  fit: FitAddon;
  host: HTMLElement;
  session?: Session;
  /** Set for an agent's run, to tell it when the tab goes. */
  run?: RunEvents;
  stop?: () => Promise<void>;
  /** The end of its output, for the companion. */
  log: string;
  /** The agent of an agent's tab. */
  by?: string;
  /** Set for a read-only mirror of a chat's own commands (FR-11). */
  mirror?: { key: string; shown?: Mirrored };
}

function font({ fontSize, fontFamily }: Prefs) {
  return { fontSize, fontFamily: fontFamily ? `${fontFamily}, monospace` : "monospace" };
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  parent: HTMLElement,
): HTMLElementTagNameMap[K] {
  const made = parent.appendChild(document.createElement(tag));
  made.className = className;
  return made;
}

export class Panel {
  /** Called when the tabs or what a mirror shows change. */
  changed: () => void = () => {};
  #state: Tabs = noTabs();
  #theme: ITheme;
  #prefs: Prefs = DEFAULTS;
  #renaming: number | undefined;
  readonly #screens = new Map<number, Screen>();
  readonly #hub: ReturnType<typeof connectTerminals>;
  readonly #roots: readonly string[];
  readonly #tabs: HTMLElement;
  readonly #body: HTMLElement;
  readonly #empty: HTMLElement;
  readonly #status: HTMLElement;
  /** A live region, so that an agent's tab announces itself when it is first shown. */
  readonly #agent: HTMLElement;
  #agentKey = "";
  readonly #folder: HTMLSelectElement;

  constructor(
    root: HTMLElement,
    hub: ReturnType<typeof connectTerminals>,
    roots: readonly string[],
    theme: ITheme,
  ) {
    this.#hub = hub;
    this.#roots = roots;
    this.#theme = theme;
    const bar = element("div", "bar", root);
    this.#tabs = element("div", "tabs", bar);
    this.#tabs.setAttribute("role", "tablist");
    this.#folder = element("select", "folder", bar);
    this.#folder.setAttribute("aria-label", en.terminal.folder);
    for (const folder of roots) {
      this.#folder.add(new Option(decodeURIComponent(folder.split("/").at(-1) ?? folder), folder));
    }
    this.#folder.hidden = roots.length < 2;
    const add = element("button", "add", bar);
    add.type = "button";
    add.textContent = "+";
    add.title = add.ariaLabel = en.terminal.newTerminal;
    add.addEventListener("click", () => void this.add());
    this.#status = element("div", "status", root);
    this.#status.setAttribute("role", "status");
    this.#agent = element("div", "agent-slot", root);
    this.#agent.setAttribute("role", "status");
    this.#body = element("div", "screens", root);
    this.#empty = element("div", "empty", this.#body);
    this.#empty.textContent = `${en.terminal.none} `;
    const first = element("button", "", this.#empty);
    first.type = "button";
    first.textContent = `+ ${en.terminal.newTerminal}`;
    first.addEventListener("click", () => void this.add());
    new ResizeObserver(() => this.#fit()).observe(this.#body);
    this.#render();
  }

  /** The font changes at once; the shell is for terminals opened from now on. */
  setPrefs(prefs: Prefs): void {
    this.#prefs = prefs;
    for (const { term } of this.#screens.values()) Object.assign(term.options, font(prefs));
    this.#fit();
  }

  /** What an agent ran itself goes to its chat's own tab, which takes no typing. */
  mirror(event: AgentCommandPayload): void {
    const { key, name } = chatOf(event);
    let found = [...this.#screens.values()].find((screen) => screen.mirror?.key === key);
    if (!found) {
      this.#state = addBackgroundTab(this.#state, event.cwd ?? this.#roots[0] ?? "", name);
      const host = element("div", "screen", this.#body);
      const term = new Terminal({
        ...font(this.#prefs),
        convertEol: true,
        disableStdin: true,
        scrollback: 10_000,
        theme: this.#theme,
        screenReaderMode: true,
      });
      const fit = new FitAddon();
      term.loadAddon(fit);
      found = { term, fit, host, log: "", by: event.agent, mirror: { key } };
      this.#screens.set(this.#state.next - 1, found);
      this.#render();
      term.open(host);
      this.#fit();
    }
    const { mirror } = found;
    if (!mirror) return;
    const { text, shown } = mirrorText(mirror.shown, event);
    mirror.shown = shown;
    found.term.write(text);
    found.log = keepEnd(found.log, text);
    this.changed();
  }

  async add(): Promise<{ term: Terminal; session: Session } | undefined> {
    const root = this.#folder.value || this.#roots[0];
    if (!root) return;
    this.#status.textContent = "";
    try {
      return await this.#start(root);
    } catch (error) {
      this.#status.textContent = startFailure(error);
      return undefined;
    }
  }

  /** An agent's run: an ordinary tab (TD-2) with `line` typed into it. */
  async run(line: string, opts: RunOptions, events: RunEvents): Promise<RunProcess> {
    const started = await this.#start(opts.cwd, opts.name, events, opts.by);
    if (!started) throw new Error("the terminal was closed while it was starting");
    const { session } = started;
    await session.write(line);
    let ended = false;
    const stop = async () => {
      if (ended) return;
      ended = true;
      await session.end().catch(() => {});
      // The host need not report the end of a terminal it was asked to close.
      setTimeout(() => {
        events.exit();
        this.#state = exitTab(this.#state, id);
        this.#render();
      }, 1000);
    };
    const id = started.id;
    const screen = this.#screens.get(id);
    if (screen) screen.stop = stop;
    this.#render();
    return { write: (text) => session.write(text), stop };
  }

  async #start(
    root: string,
    name?: string,
    run?: RunEvents,
    by?: string,
  ): Promise<{ id: number; term: Terminal; session: Session } | undefined> {
    this.#status.textContent = "";
    this.#state = addTab(this.#state, root);
    const id = this.#state.active as number;
    if (name) this.#state = renameTab(this.#state, id, name);
    const host = element("div", "screen", this.#body);
    const term = new Terminal({
      ...font(this.#prefs),
      scrollback: 10_000,
      theme: this.#theme,
      screenReaderMode: true,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    const screen: Screen = {
      term,
      fit,
      host,
      log: "",
      ...(run ? { run } : {}),
      ...(by ? { by } : {}),
    };
    this.#screens.set(id, screen);
    this.#render();
    term.open(host);
    fit.fit();
    let session: Session;
    try {
      session = await this.#hub.open(
        term,
        root,
        (code) => {
          this.#state = exitTab(this.#state, id, code);
          this.#render();
          run?.exit(code);
        },
        (data) => {
          screen.log = keepEnd(screen.log, data);
          run?.data(data);
        },
        // An agent's command line is written for a POSIX shell, so its run keeps the user's.
        run ? undefined : this.#prefs.shell,
      );
    } catch (error) {
      this.kill(id);
      throw error;
    }
    // Killed while the shell was starting.
    if (!this.#screens.has(id)) {
      session.dispose();
      return undefined;
    }
    screen.session = session;
    this.changed();
    term.onResize(({ cols, rows }) => session.resize(cols, rows));
    this.#focus();
    return { id, term, session };
  }

  kill(id: number): void {
    const screen = this.#screens.get(id);
    this.#screens.delete(id);
    screen?.session?.dispose();
    screen?.term.dispose();
    screen?.host.remove();
    screen?.run?.exit();
    this.#state = removeTab(this.#state, id);
    this.#render();
    this.#focus();
  }

  snapshot(): SharedState {
    const { active, tabs } = this.#state;
    return {
      ...(active === undefined ? {} : { active }),
      terminals: tabs.flatMap(({ id, name }) => {
        const screen = this.#screens.get(id);
        if (!screen) return [];
        const terminalId = screen.session?.id;
        const { cols, rows } = screen.term;
        return [{ id, name, cols, rows, log: screen.log, ...(terminalId ? { terminalId } : {}) }];
      }),
    };
  }

  setTheme(theme: ITheme): void {
    this.#theme = theme;
    for (const { term } of this.#screens.values()) term.options.theme = theme;
  }

  #select(id: number): void {
    this.#state = activateTab(this.#state, id);
    this.#render();
    this.#focus();
  }

  #focus(): void {
    this.#fit();
    this.#screens.get(this.#state.active ?? 0)?.term.focus();
  }

  /** A hidden terminal has no size, so only the one on screen is measured. */
  #fit(): void {
    if (this.#body.clientHeight === 0) return;
    this.#screens.get(this.#state.active ?? 0)?.fit.fit();
  }

  #rename(id: number): void {
    this.#renaming = id;
    this.#render();
    const input = this.#tabs.querySelector("input");
    input?.focus();
    input?.select();
  }

  #renamer(tab: Tab, parent: HTMLElement): void {
    const input = element("input", "name", parent);
    input.value = tab.name;
    input.setAttribute("aria-label", en.terminal.rename);
    const done = (name: string) => {
      if (this.#renaming !== tab.id) return;
      this.#renaming = undefined;
      this.#state = renameTab(this.#state, tab.id, name);
      this.#render();
      this.#focus();
    };
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") done(input.value);
      if (event.key === "Escape") done("");
    });
    input.addEventListener("blur", () => done(input.value));
  }

  /** Rebuilt only when it changes, or a screen reader would hear it at every render. */
  #renderAgent(): void {
    const tab = this.#state.tabs.find((each) => each.id === this.#state.active);
    const screen = this.#screens.get(tab?.id ?? 0);
    const running = !tab?.exit;
    const agent = screen?.run || screen?.mirror;
    const key = agent ? `${tab?.id} ${running}` : "";
    if (key === this.#agentKey) return;
    this.#agentKey = key;
    this.#agent.replaceChildren();
    if (screen?.mirror) {
      this.#agent.append(agentBar(en.terminal.mirrored(screen.by ?? "")));
    } else if (screen?.run) {
      const stop = running ? () => void screen.stop?.() : undefined;
      this.#agent.append(agentBar(en.terminal.byAgent(screen.by), stop));
    }
  }

  #render(): void {
    this.#tabs.replaceChildren();
    for (const tab of this.#state.tabs) {
      const wrap = element("div", "tab", this.#tabs);
      const active = tab.id === this.#state.active;
      if (active) wrap.classList.add("active");
      if (this.#renaming === tab.id) this.#renamer(tab, wrap);
      else {
        const label = element("button", "label", wrap);
        label.type = "button";
        label.setAttribute("role", "tab");
        label.setAttribute("aria-selected", String(active));
        label.textContent = tab.name;
        if (tab.exit) {
          const exit = element("span", tab.exit.code ? "exit failed" : "exit", label);
          exit.textContent = ` ${en.terminal.exited(tab.exit.code)}`;
        }
        // The first click of a double click must not rebuild the button under the pointer.
        label.addEventListener("click", () => {
          if (tab.id !== this.#state.active) this.#select(tab.id);
        });
        label.addEventListener("dblclick", () => this.#rename(tab.id));
        label.addEventListener("keydown", (event) => {
          if (event.key === "F2") this.#rename(tab.id);
        });
      }
      const close = element("button", "close", wrap);
      close.type = "button";
      close.textContent = "×";
      close.ariaLabel = en.terminal.kill(tab.name);
      close.addEventListener("click", () => this.kill(tab.id));
    }
    this.changed();
    this.#renderAgent();
    for (const [id, screen] of this.#screens) screen.host.hidden = id !== this.#state.active;
    this.#empty.hidden = this.#state.tabs.length > 0;
  }
}
