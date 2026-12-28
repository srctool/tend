// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// The panel's terminal tabs (FR-7), with no DOM in it.

export interface Tab {
  id: number;
  name: string;
  root: string;
  exit?: { code?: number };
}

export interface Tabs {
  tabs: Tab[];
  active?: number;
  next: number;
}

export const noTabs = (): Tabs => ({ tabs: [], next: 1 });

const folderName = (root: string) =>
  decodeURIComponent(root.replace(/\/+$/, "").split("/").at(-1) ?? root);

/** Named after the folder it starts in; a second one is `folder (2)`. */
export function addTab(state: Tabs, root: string): Tabs {
  const base = folderName(root);
  const taken = new Set(state.tabs.map((tab) => tab.name));
  let name = base;
  for (let n = 2; taken.has(name); n++) name = `${base} (${n})`;
  const tab = { id: state.next, name, root };
  return { tabs: [...state.tabs, tab], active: tab.id, next: state.next + 1 };
}

/** Closing the active tab moves to its right neighbour, else the left one. */
export function removeTab(state: Tabs, id: number): Tabs {
  const at = state.tabs.findIndex((tab) => tab.id === id);
  if (at < 0) return state;
  const tabs = state.tabs.filter((tab) => tab.id !== id);
  const active = state.active === id ? (tabs[at] ?? tabs[at - 1])?.id : state.active;
  return { tabs, next: state.next, ...(active === undefined ? {} : { active }) };
}

export function activateTab(state: Tabs, id: number): Tabs {
  return state.tabs.some((tab) => tab.id === id) ? { ...state, active: id } : state;
}

const change = (state: Tabs, id: number, patch: Partial<Tab>): Tabs => ({
  ...state,
  tabs: state.tabs.map((tab) => (tab.id === id ? { ...tab, ...patch } : tab)),
});

/** A blank name keeps the old one. */
export function renameTab(state: Tabs, id: number, name: string): Tabs {
  return name.trim() ? change(state, id, { name: name.trim() }) : state;
}

export function exitTab(state: Tabs, id: number, code?: number): Tabs {
  return change(state, id, { exit: code === undefined ? {} : { code } });
}

/** A tab that appears by itself takes the screen only when there is nothing else on it. */
export function addBackgroundTab(state: Tabs, root: string, name: string): Tabs {
  const added = renameTab(addTab(state, root), state.next, name);
  return state.active === undefined ? added : { ...added, active: state.active };
}
