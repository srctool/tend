// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// IntelliJ IDEA's keys (TD-6), one table for the editor, menus and views. Names are
// CodeMirror's. Source: 04 - UI Specification, "Keyboard"; later rows arrive with their tasks.

export type Platform = "mac" | "other";

export interface Binding {
  id: string;
  mac: string;
  other: string;
}

export const KEYMAP = [
  { id: "duplicate", mac: "Cmd-d", other: "Ctrl-d" },
  { id: "deleteLine", mac: "Cmd-Backspace", other: "Ctrl-y" },
  { id: "lineComment", mac: "Cmd-/", other: "Ctrl-/" },
  { id: "blockComment", mac: "Cmd-Alt-/", other: "Ctrl-Shift-/" },
  { id: "extendSelection", mac: "Alt-ArrowUp", other: "Ctrl-w" },
  { id: "shrinkSelection", mac: "Alt-ArrowDown", other: "Ctrl-Shift-w" },
  { id: "moveLineUp", mac: "Alt-Shift-ArrowUp", other: "Alt-Shift-ArrowUp" },
  { id: "moveLineDown", mac: "Alt-Shift-ArrowDown", other: "Alt-Shift-ArrowDown" },
  { id: "addNextOccurrence", mac: "Ctrl-g", other: "Alt-j" },
  { id: "addAllOccurrences", mac: "Ctrl-Cmd-g", other: "Ctrl-Alt-Shift-j" },
  { id: "find", mac: "Cmd-f", other: "Ctrl-f" },
  { id: "replace", mac: "Cmd-r", other: "Ctrl-r" },
  { id: "goToLine", mac: "Cmd-l", other: "Ctrl-g" },
  { id: "redo", mac: "Cmd-Shift-z", other: "Ctrl-Shift-z" },
  { id: "saveAll", mac: "Cmd-s", other: "Ctrl-s" },
] as const satisfies readonly Binding[];

export type ActionId = (typeof KEYMAP)[number]["id"];
