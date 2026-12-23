// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// Which files are open where: one group, or two side by side (FR-1). Pure, so that it can
// be saved as it is.

export interface Group {
  tabs: string[];
  active?: string;
}

export interface Layout {
  groups: Group[];
  focused: number;
}

export const emptyLayout = (): Layout => ({ groups: [{ tabs: [] }], focused: 0 });

const replace = (layout: Layout, index: number, group: Group): Group[] =>
  layout.groups.map((g, i) => (i === index ? group : g));

export function openTab(layout: Layout, uri: string, group = layout.focused): Layout {
  const { tabs } = layout.groups[group] as Group;
  return {
    focused: group,
    groups: replace(layout, group, {
      tabs: tabs.includes(uri) ? tabs : [...tabs, uri],
      active: uri,
    }),
  };
}

/** Closing a group's last tab closes the split. */
export function closeTab(layout: Layout, uri: string, group: number): Layout {
  const { tabs, active } = layout.groups[group] as Group;
  const at = tabs.indexOf(uri);
  if (at < 0) return layout;
  const left = tabs.filter((tab) => tab !== uri);
  if (left.length === 0 && layout.groups.length > 1) {
    return { focused: 0, groups: layout.groups.filter((_, i) => i !== group) };
  }
  const next = active === uri ? left[Math.min(at, left.length - 1)] : active;
  return {
    focused: group,
    groups: replace(layout, group, { tabs: left, ...(next ? { active: next } : {}) }),
  };
}

/** Shows the focused file on the right too. */
export function split(layout: Layout): Layout {
  const uri = layout.groups[layout.focused]?.active;
  if (!uri || layout.groups.length > 1) return layout;
  return { focused: 1, groups: [...layout.groups, { tabs: [uri], active: uri }] };
}

export function isShown(layout: Layout, uri: string): boolean {
  return layout.groups.some((group) => group.tabs.includes(uri));
}
