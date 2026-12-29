// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// The panes on screen: tabs over one CodeMirror view per group (FR-1).

import { unifiedMergeView } from "@codemirror/merge";
import { Compartment, EditorState, Prec, type Transaction } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import {
  DEFAULTS,
  en,
  History,
  KEYMAP,
  NAVIGATION,
  type NavigationId,
  type Place,
  type Prefs,
} from "@srctool/tend-shared";

import { commands, platform } from "./actions/keymap.js";
import { goToLine } from "./actions/search.js";
import { type Ask, referenceOf } from "./ask.js";
import { conflictBar } from "./conflict-bar.js";
import { contextMenu } from "./context-menu.js";
import type { DocumentStore, Unsaved } from "./documents.js";
import { editorExtensions, setDark, setPrefs } from "./editor.js";
import { BinaryFile } from "./encoding.js";
import { gitGutter, type Hunk, marksOf, setMarks } from "./gutter.js";
import { hierarchyAt, type Kind, type Node } from "./hierarchy.js";
import { type Lsp, languageOf } from "./lsp/client.js";
import { positionOf } from "./lsp/convert.js";
import { lspExtensions, showProblems } from "./lsp/extension.js";
import { find as findPlaces, type Jump, type Location } from "./navigation.js";
import { positionAt } from "./opener.js";
import { Results, type Row } from "./results.js";
import { fileName, saveAll } from "./save.js";
import { mirror, Panes, paneKey, replaceWith } from "./split.js";
import { type Entry, enclosing, entriesOf } from "./symbols.js";
import { closeTab, emptyLayout, isShown, type Layout, openTab, split } from "./tabs.js";
import { type WatchClient, Watches } from "./watch.js";

const LARGE = 5 * 1024 * 1024;

interface Position {
  anchor: number;
  head: number;
  top: number;
}

export interface SavedWorkspace {
  layout: Layout;
  positions: Record<string, Position>;
  unsaved: Unsaved[];
}

interface Pane {
  element: HTMLElement;
  tabs: HTMLElement;
  bar: HTMLElement;
  view: EditorView;
  key?: string;
}

export interface WorkspaceOptions {
  root: HTMLElement;
  store: DocumentStore;
  confirmDiscard(name: string): Promise<boolean>;
  openWith(uri: string): void;
  client: WatchClient;
  /** The changed lines of a file, or undefined when nobody can tell. */
  hunks(uri: string): Promise<Hunk[] | undefined>;
  dark: boolean;
  /** Absent in tests that do not need languages. */
  lsp?: Lsp;
  /** "Ask Farmhand about this" in the editor's right-click menu; absent where nobody can. */
  farmhand?: { available(): boolean; ask(): void };
  /** A file's text, for showing a line of one that is not open. */
  read?(uri: string): Promise<string>;
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  parent: HTMLElement,
): HTMLElementTagNameMap[K] {
  const created = document.createElement(tag);
  created.className = className;
  parent.append(created);
  return created;
}

export class Workspace {
  layout: Layout = emptyLayout();
  readonly #options: WorkspaceOptions;
  readonly #states = new Panes();
  readonly #positions = new Map<string, Position>();
  readonly #panes: Pane[] = [];
  readonly #row: HTMLElement;
  readonly #status: HTMLElement;
  readonly #empty: HTMLElement;
  #dark: boolean;
  #prefs: Prefs = DEFAULTS;
  readonly #watches: Watches;
  readonly #compare = new Compartment();
  readonly #git = new Compartment();
  /** The last diagnostics of each file, for panes that show it later. */
  readonly #problems = new Map<string, unknown>();
  readonly #history = new History();
  readonly #results: Results;
  /** What the structure list shows, while it follows the cursor. */
  #structure: { uri: string; entries: Entry[] } | undefined;
  /** The files whose unsaved edits are shown against what is on disk. */
  readonly #comparing = new Set<string>();

  constructor(options: WorkspaceOptions) {
    this.#options = options;
    this.#dark = options.dark;
    this.#watches = new Watches(options.client);
    this.#status = element("div", "status", options.root);
    this.#status.setAttribute("role", "alert");
    this.#row = element("div", "panes", options.root);
    this.#empty = element("p", "empty", this.#row);
    this.#empty.textContent = en.editor.empty;
    this.#results = new Results(options.root);
    options.root.addEventListener("keydown", (event) => {
      const mod = platform() === "mac" ? event.metaKey : event.ctrlKey;
      if (mod && !event.altKey && !event.shiftKey && event.key === "s") {
        event.preventDefault();
        void this.saveAll();
      }
    });
  }

  report(message: string): void {
    this.#status.textContent = message;
  }

  /** Where the cursor of the focused editor is. */
  #here(): (Place & { view: EditorView }) | undefined {
    const uri = this.layout.groups[this.layout.focused]?.active;
    const view = this.#panes[this.layout.focused]?.view;
    if (!uri || !view) return;
    return { uri, view, offset: view.state.selection.main.head };
  }

  navigate(action: NavigationId): void {
    if (action === "back" || action === "forward") {
      const to = this.#history[action](this.#here());
      if (to) void this.#goTo(to.uri, () => to.offset);
      return;
    }
    if (action === "fileStructure") return void this.#showStructure();
    if (action === "typeHierarchy") return void this.#showHierarchy("types");
    if (action === "callHierarchy") return void this.#showHierarchy("calls");
    const kinds = {
      goToDeclaration: "declaration",
      goToImplementation: "implementation",
      findUsages: "usages",
    } as const;
    void this.#find(kinds[action]);
  }

  async #goTo(uri: string, offset: (view: EditorView) => number): Promise<void> {
    if (!(await this.open(uri))) return;
    const view = this.#panes[this.layout.focused]?.view;
    if (!view) return;
    const anchor = Math.min(offset(view), view.state.doc.length);
    view.dispatch({
      selection: { anchor },
      effects: EditorView.scrollIntoView(anchor, { y: "center" }),
    });
    view.focus();
  }

  /** A jump that Back returns from. */
  #jump({ uri, range }: Location): void {
    const from = this.#here();
    if (from) this.#history.push({ uri: from.uri, offset: from.offset });
    void this.#goTo(uri, (view) =>
      positionAt(view.state.doc, range.start.line + 1, range.start.character + 1),
    );
  }

  async #find(kind: Jump): Promise<void> {
    const from = this.#here();
    const { lsp } = this.#options;
    if (!from || !lsp || !languageOf(from.uri)) return;
    this.#results.close();
    this.#structure = undefined;
    const position = positionOf(from.view.state.doc, from.offset);
    const found = await findPlaces(
      (uri, method, params) => lsp.request(uri, method, params),
      kind,
      { uri: from.uri, position },
    );
    const what = en.navigation[found.kind];
    const [only, ...others] = found.locations;
    if (!only) return this.report(en.navigation.none(what));
    this.report("");
    // Usages are a list even when there is one: the point is to see them.
    if (others.length === 0 && found.kind !== "usages") return this.#jump(only);
    const rows = await Promise.all(
      found.locations.map(async (location) => ({
        label: `${fileName(location.uri)}:${location.range.start.line + 1}`,
        detail: await this.#line(location),
        go: () => this.#jump(location),
      })),
    );
    this.#results.show(en.navigation.found(what, rows.length), rows);
  }

  /** The file and cursor, where a language server can be asked about them. */
  #asking() {
    const from = this.#here();
    const { lsp } = this.#options;
    if (!from || !lsp || !languageOf(from.uri)) return;
    const position = positionOf(from.view.state.doc, from.offset);
    const ask = (uri: string, method: string, params: object) => lsp.request(uri, method, params);
    return { ask, spot: { uri: from.uri, position } };
  }

  async #showStructure(): Promise<void> {
    const asking = this.#asking();
    if (!asking) return;
    const { uri, position } = asking.spot;
    const entries = entriesOf(await asking.ask(uri, "textDocument/documentSymbol", {}));
    const what = en.navigation.structure;
    if (entries.length === 0) return this.report(en.navigation.none(what));
    const rows = entries.map(({ name, detail, depth, at }) => ({
      label: name,
      detail,
      depth,
      go: () => this.#jump({ uri, range: { start: at, end: at } }),
    }));
    this.#results.show(what, rows, {
      filter: true,
      current: Math.max(enclosing(entries, position), 0),
    });
    this.#structure = { uri, entries };
  }

  async #showHierarchy(kind: Kind): Promise<void> {
    const asking = this.#asking();
    if (!asking) return;
    const [up, down] = await Promise.all(
      (["up", "down"] as const).map((direction) =>
        hierarchyAt(asking.ask, kind, direction, asking.spot),
      ),
    );
    const what = en.navigation[kind];
    if (!up || !down) return this.report(en.navigation.none(what));
    const row = ({ item, children }: Node): Row => ({
      label: item.name,
      detail: item.detail ?? fileName(item.uri),
      go: () => this.#jump({ uri: item.uri, range: item.selectionRange }),
      ...(children ? { open: async () => (await children()).map(row) } : {}),
    });
    const names =
      kind === "types"
        ? [en.navigation.supertypes, en.navigation.subtypes]
        : [en.navigation.callers, en.navigation.callees];
    const top = [up, down].map((root, i) => ({ ...row(root), label: names[i] as string }));
    this.#structure = undefined;
    this.#results.show(
      `${what}: ${up.item.name}`,
      top.map((each) => ({ ...each, detail: up.item.name })),
    );
  }

  async #line({ uri, range }: Location): Promise<string> {
    const open = this.#options.store.get(uri)?.text;
    const text = open?.toString() ?? (await this.#options.read?.(uri).catch(() => "")) ?? "";
    return text.split("\n")[range.start.line]?.trim() ?? "";
  }

  /** The keys and ⌘click that lead elsewhere. */
  #navigationKeys(uri: string) {
    const on = platform() === "mac" ? "mac" : "other";
    return [
      Prec.high(
        keymap.of(
          KEYMAP.flatMap((binding) => {
            const action = NAVIGATION.find((each) => each === binding.id);
            if (!action) return [];
            const run = () => {
              this.navigate(action);
              return true;
            };
            return [{ key: binding[on], run, preventDefault: true }];
          }),
        ),
      ),
      languageOf(uri) && this.#options.lsp
        ? EditorView.domEventHandlers({
            mousedown: (event, view) => {
              if (!(on === "mac" ? event.metaKey : event.ctrlKey) || event.button !== 0) return;
              const at = view.posAtCoords({ x: event.clientX, y: event.clientY });
              if (at === null) return;
              event.preventDefault();
              view.dispatch({ selection: { anchor: at } });
              view.focus();
              this.navigate("goToDeclaration");
              return true;
            },
          })
        : [],
    ];
  }

  /** For the Xcode project of the focused Swift or Objective-C file. */
  buildInfo(): void {
    const uri = this.#here()?.uri;
    const language = uri ? languageOf(uri) : undefined;
    if (!uri || !(language === "swift" || language?.startsWith("objective-c"))) {
      this.report(en.navigation.buildInfoWhere);
      return;
    }
    this.report(en.navigation.building);
    void this.#options.lsp?.buildInfo(uri);
  }

  diagnostics(uri: string, items: unknown): void {
    this.#problems.set(uri, items);
    for (const pane of this.#panes) {
      if (pane.key?.endsWith(` ${uri}`)) showProblems(pane.view, items);
    }
  }

  /** Files that may have changed on disk; without a list, every open one. */
  async changedOnDisk(uris?: readonly string[]): Promise<void> {
    const open = new Set(this.layout.groups.flatMap((group) => group.tabs));
    const { store } = this.#options;
    for (const uri of uris ?? open) {
      const before = store.get(uri)?.text;
      if (!open.has(uri) || !before) continue;
      const outcome = await store.onExternalChange(uri);
      if (outcome === "reload") this.#replace(uri, before);
    }
    this.#renderChrome();
    this.#markShown();
  }

  /** Puts the store's text into every pane of `uri`, which held `before`. */
  #replace(uri: string, before: NonNullable<ReturnType<DocumentStore["get"]>>["text"]): void {
    const doc = this.#options.store.get(uri);
    if (!doc) return;
    const spec = replaceWith(before, doc.text);
    const shown = this.#panes.flatMap((pane) => (pane.key ? [pane.key] : []));
    this.#states.apply(uri, spec, shown);
    for (const pane of this.#panes) {
      if (pane.key?.endsWith(` ${uri}`)) pane.view.dispatch(spec);
    }
    this.#options.lsp?.change(uri, () => doc.text.toString());
  }

  /**
   * Marks describe the file on disk, so they are only fetched while the editor agrees with it;
   * unsaved edits move the ones already there.
   */
  async #mark(uri: string): Promise<void> {
    const { store, hunks } = this.#options;
    if (store.dirty(uri) || this.#large(uri)) return;
    const found = await hunks(uri);
    if (!store.get(uri) || store.dirty(uri)) return;
    for (const pane of this.#panes) {
      if (!pane.key?.endsWith(` ${uri}`)) continue;
      pane.view.dispatch({ effects: this.#git.reconfigure(found ? gitGutter : []) });
      if (found) pane.view.dispatch({ effects: setMarks.of(marksOf(found)) });
    }
  }

  #markShown(): void {
    for (const uri of new Set(this.layout.groups.flatMap((group) => group.active ?? []))) {
      void this.#mark(uri);
    }
  }

  #setComparing(uri: string, on: boolean): void {
    const theirs = this.#options.store.get(uri)?.theirs;
    if (on && theirs) this.#comparing.add(uri);
    else this.#comparing.delete(uri);
    const merge =
      on && theirs
        ? unifiedMergeView({ original: theirs.text, mergeControls: false, gutter: true })
        : [];
    for (const pane of this.#panes) {
      if (pane.key?.endsWith(` ${uri}`)) {
        pane.view.dispatch({ effects: this.#compare.reconfigure(merge) });
      }
    }
    this.#renderChrome();
  }

  async saveAll(): Promise<void> {
    this.report((await saveAll(this.#options.store)).join(" "));
    this.#renderChrome();
    this.#markShown();
  }

  /** Only the focused file, unlike the key. */
  async saveActive(): Promise<void> {
    const uri = this.layout.groups[this.layout.focused]?.active;
    if (!uri || !this.#options.store.dirty(uri)) return;
    try {
      await this.#options.store.save(uri);
      this.report("");
    } catch {
      this.report(en.editor.saveFailed(fileName(uri)));
    }
    this.#renderChrome();
    this.#markShown();
  }

  /** Runs an editing command on the focused editor, for the menu. */
  edit(command: "goToLine" | "commentLine"): void {
    const pane = this.#panes[this.layout.focused];
    if (!pane?.key) return;
    pane.view.focus();
    if (command === "goToLine") goToLine(pane.view);
    else commands.lineComment(pane.view);
  }

  async open(uri: string): Promise<boolean> {
    try {
      await this.#options.store.open(uri);
    } catch (error) {
      if (error instanceof BinaryFile) this.#refuse(uri);
      else this.report(en.editor.openFailed(fileName(uri)));
      return false;
    }
    this.report(this.#large(uri) ? en.editor.large(fileName(uri)) : "");
    this.layout = openTab(this.layout, uri);
    this.render();
    this.#panes[this.layout.focused]?.view.focus();
    return true;
  }

  /** Puts the cursor of the focused editor on a line, in the middle of the view. */
  reveal(line: number, column?: number): void {
    const view = this.#panes[this.layout.focused]?.view;
    if (!view) return;
    const at = positionAt(view.state.doc, line, column);
    view.dispatch({
      selection: { anchor: at },
      effects: EditorView.scrollIntoView(at, { y: "center" }),
    });
    view.focus();
  }

  #refuse(uri: string): void {
    this.report(en.editor.notText(fileName(uri)));
    const button = element("button", "open-with", this.#status);
    button.type = "button";
    button.textContent = en.editor.openWith;
    button.addEventListener("click", () => this.#options.openWith(uri));
  }

  /** Over 5 MB a file is read-only and plain, so that it stays usable. */
  #large(uri: string): boolean {
    return (this.#options.store.get(uri)?.stamp.size ?? 0) > LARGE;
  }

  async close(uri: string, group: number): Promise<void> {
    const next = closeTab(this.layout, uri, group);
    const gone = !isShown(next, uri);
    if (gone && this.#options.store.dirty(uri)) {
      if (!(await this.#options.confirmDiscard(fileName(uri)))) return;
    }
    this.#forget();
    this.layout = closeTab(this.layout, uri, group);
    if (!isShown(this.layout, uri)) {
      this.#options.store.close(uri);
      this.#options.lsp?.close(uri);
      this.#problems.delete(uri);
      for (const map of [this.#states.states, this.#positions]) {
        for (const key of map.keys()) if (key.endsWith(` ${uri}`)) map.delete(key);
      }
    }
    this.render();
  }

  splitEditor(): void {
    this.layout = split(this.layout);
    this.render();
    this.#panes[this.layout.focused]?.view.focus();
  }

  setPrefs(prefs: Prefs): void {
    this.#prefs = prefs;
    for (const pane of this.#panes) if (pane.key) setPrefs(pane.view, prefs);
  }

  setDark(dark: boolean): void {
    this.#dark = dark;
    for (const pane of this.#panes) if (pane.key) setDark(pane.view, dark);
  }

  save(): SavedWorkspace {
    this.#remember();
    return {
      layout: this.layout,
      positions: Object.fromEntries(this.#positions),
      unsaved: this.#options.store.unsaved(),
    };
  }

  async restore({ layout, positions, unsaved }: SavedWorkspace): Promise<void> {
    const { store } = this.#options;
    for (const buffer of unsaved) store.restore(buffer);
    for (const [key, position] of Object.entries(positions)) this.#positions.set(key, position);
    let next = layout;
    const uris = new Set(layout.groups.flatMap((group) => group.tabs));
    for (const uri of uris) {
      try {
        await store.open(uri);
      } catch {
        // Deleted since: drop its tabs rather than show an empty file under its name.
        for (let i = next.groups.length - 1; i >= 0; i--) next = closeTab(next, uri, i);
      }
    }
    this.layout = next;
    this.render();
    await this.changedOnDisk();
  }

  render(): void {
    while (this.#panes.length > this.layout.groups.length) {
      this.#panes.pop()?.element.remove();
    }
    while (this.#panes.length < this.layout.groups.length) this.#addPane();
    this.layout.groups.forEach((group, i) => {
      this.#show(i, group.active);
    });
    this.#empty.hidden = this.layout.groups.some((group) => group.tabs.length > 0);
    this.#watches.follow(
      this.layout.groups.flatMap((group) => group.tabs),
      () => void this.changedOnDisk(),
    );
    this.#renderChrome();
  }

  #addPane(): void {
    const index = this.#panes.length;
    const pane = element("section", "pane", this.#row);
    const tabs = element("div", "tabs", pane);
    tabs.setAttribute("role", "tablist");
    const bar = element("div", "bar", pane);
    const view = new EditorView({
      parent: element("div", "host", pane),
      dispatchTransactions: (trs) => this.#dispatched(index, trs),
    });
    view.dom.addEventListener("focusin", () => {
      this.layout = { ...this.layout, focused: index };
      // A commit elsewhere changes no file, so coming back is when to look again.
      const uri = this.layout.groups[index]?.active;
      if (uri) void this.#mark(uri);
    });
    view.dom.addEventListener("contextmenu", (event) => this.#contextMenu(event, index, view));
    this.#panes.push({ element: pane, tabs, bar, view });
  }

  /** Ours only while there is something in it; Shift keeps the system's (cut, copy, paste). */
  #contextMenu(event: MouseEvent, index: number, view: EditorView): void {
    const { farmhand } = this.#options;
    if (event.shiftKey || !farmhand?.available() || !this.#panes[index]?.key) return;
    event.preventDefault();
    this.layout = { ...this.layout, focused: index };
    // As in an IDE, a click outside the selection asks about where it landed.
    const at = view.posAtCoords({ x: event.clientX, y: event.clientY });
    const { from, to } = view.state.selection.main;
    if (at !== null && (from === to || at < from || at > to)) {
      view.dispatch({ selection: { anchor: at } });
    }
    contextMenu({ x: event.clientX, y: event.clientY }, [
      { label: en.farmhand.ask, run: () => farmhand.ask() },
    ]);
  }

  /** What "Ask Farmhand about this" refers to, in the focused editor. */
  async reference(): Promise<Ask | undefined> {
    const from = this.#here();
    if (!from) return;
    const { uri, view } = from;
    const { doc, selection } = view.state;
    const languageId = languageOf(uri);
    const symbols = languageId
      ? await this.#options.lsp?.request(uri, "textDocument/documentSymbol")
      : undefined;
    return {
      uri,
      ...referenceOf(doc, selection.main, entriesOf(symbols)),
      ...(languageId ? { languageId } : {}),
      unsaved: this.#options.store.dirty(uri),
    };
  }

  #dispatched(index: number, trs: readonly Transaction[]): void {
    const pane = this.#panes[index] as Pane;
    pane.view.update(trs);
    const listed = this.#structure;
    if (listed && pane.key === paneKey(index, listed.uri) && trs.some((tr) => tr.selection)) {
      const { doc, selection } = pane.view.state;
      this.#results.mark(enclosing(listed.entries, positionOf(doc, selection.main.head)));
    }
    const uri = this.layout.groups[index]?.active;
    if (!uri || pane.key !== paneKey(index, uri)) return;
    for (const tr of trs) {
      const spec = mirror(tr);
      if (!spec) continue;
      const wasDirty = this.#options.store.dirty(uri);
      this.#options.store.update(uri, tr.newDoc);
      this.#history.map(uri, (offset) => tr.changes.mapPos(Math.min(offset, tr.changes.length)));
      this.#options.lsp?.change(uri, () => tr.newDoc.toString());
      const shown = this.#panes.flatMap((other) => (other.key ? [other.key] : []));
      this.#states.apply(uri, spec, shown);
      for (const other of this.#panes) {
        if (other !== pane && other.key?.endsWith(` ${uri}`)) other.view.dispatch(spec);
      }
      if (wasDirty !== this.#options.store.dirty(uri)) this.#renderChrome();
    }
  }

  /** Keeps what each shown pane holds, before it shows something else. */
  #remember(): void {
    for (const { key, view } of this.#panes) {
      if (!key) continue;
      this.#states.states.set(key, view.state);
      const { anchor, head } = view.state.selection.main;
      this.#positions.set(key, { anchor, head, top: view.scrollDOM.scrollTop });
    }
  }

  /** After a close the group numbers move, so the panes start again from what is remembered. */
  #forget(): void {
    this.#remember();
    for (const pane of this.#panes) delete pane.key;
  }

  #show(index: number, uri: string | undefined): void {
    const pane = this.#panes[index] as Pane;
    const key = uri ? paneKey(index, uri) : undefined;
    pane.view.dom.hidden = !key;
    if (pane.key === key) return;
    if (pane.key) {
      this.#states.states.set(pane.key, pane.view.state);
      const { anchor, head } = pane.view.state.selection.main;
      this.#positions.set(pane.key, { anchor, head, top: pane.view.scrollDOM.scrollTop });
    }
    if (!key || !uri) {
      delete pane.key;
      return;
    }
    const doc = this.#options.store.get(uri);
    if (!doc) return;
    pane.key = key;
    const position = this.#positions.get(key);
    const kept = this.#states.states.get(key);
    const at = (n: number) => Math.min(n, doc.text.length);
    pane.view.setState(
      kept?.doc.eq(doc.text)
        ? kept
        : EditorState.create({
            doc: doc.text,
            selection: position
              ? { anchor: at(position.anchor), head: at(position.head) }
              : { anchor: 0 },
            extensions: [
              this.#compare.of([]),
              this.#git.of([]),
              this.#navigationKeys(uri),
              this.#large(uri)
                ? [
                    editorExtensions({ filename: "", dark: this.#dark }),
                    EditorState.readOnly.of(true),
                  ]
                : [
                    editorExtensions({ filename: fileName(uri), dark: this.#dark }),
                    this.#options.lsp ? lspExtensions(uri, this.#options.lsp) : [],
                  ],
            ],
          }),
    );
    setDark(pane.view, this.#dark);
    setPrefs(pane.view, this.#prefs);
    this.#comparing.delete(uri);
    pane.view.dispatch({ effects: this.#compare.reconfigure([]) });
    if (!this.#large(uri)) this.#options.lsp?.open(uri, doc.text.toString());
    if (this.#problems.has(uri)) showProblems(pane.view, this.#problems.get(uri));
    void this.#mark(uri);
    if (position) {
      pane.view.requestMeasure({
        read: () => {},
        write: () => {
          pane.view.scrollDOM.scrollTop = position.top;
        },
      });
    }
  }

  #renderBar(pane: Pane, uri: string | undefined): void {
    const { store } = this.#options;
    const doc = uri ? store.get(uri) : undefined;
    const kind = doc?.deleted ? "deleted" : doc?.theirs ? "conflict" : undefined;
    pane.bar.replaceChildren();
    if (!uri || !kind) return;
    const resolve = (apply: () => void) => {
      this.#setComparing(uri, false);
      apply();
      this.report("");
      this.#renderChrome();
      // The button is gone with the bar; keys such as Save must still reach us.
      pane.view.focus();
    };
    pane.bar.append(
      conflictBar(kind, fileName(uri), this.#comparing.has(uri), {
        keepMine: () => resolve(() => store.keepMine(uri)),
        loadTheirs: () =>
          resolve(() => {
            const before = store.get(uri)?.text;
            store.loadTheirs(uri);
            if (before) this.#replace(uri, before);
          }),
        compare: () => {
          this.#setComparing(uri, !this.#comparing.has(uri));
          pane.view.focus();
        },
      }),
    );
  }

  #renderChrome(): void {
    this.layout.groups.forEach((group, index) => {
      const pane = this.#panes[index];
      if (pane) this.#renderBar(pane, group.active);
      const bar = this.#panes[index]?.tabs;
      if (!bar) return;
      bar.replaceChildren();
      for (const uri of group.tabs) {
        const name = fileName(uri);
        const tab = element("div", "tab", bar);
        const select = element("button", "select", tab);
        select.type = "button";
        select.setAttribute("role", "tab");
        select.setAttribute("aria-selected", String(uri === group.active));
        select.title = decodeURIComponent(uri);
        select.textContent = this.#options.store.dirty(uri) ? `${name} •` : name;
        if (this.#options.store.dirty(uri)) {
          select.setAttribute("aria-label", `${name}, ${en.editor.unsaved}`);
        }
        select.addEventListener("click", () => {
          this.layout = openTab(this.layout, uri, index);
          this.render();
          this.#panes[index]?.view.focus();
        });
        const close = element("button", "close", tab);
        close.type = "button";
        close.textContent = "×";
        close.setAttribute("aria-label", en.editor.close(name));
        close.addEventListener("click", () => void this.close(uri, index));
      }
      if (this.layout.groups.length === 1 && group.active) {
        const button = element("button", "split", bar);
        button.type = "button";
        button.textContent = en.editor.split;
        button.addEventListener("click", () => this.splitEditor());
      }
    });
  }
}
