// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// The host hands files over with `openers.handle` (FR-6). A line comes as `?line=12&column=3`
// on the URI; it is never part of the file's name.

import type { Text } from "@codemirror/state";

export interface Target {
  uri: string;
  line?: number;
  column?: number;
}

export function targetOf(uri: string): Target {
  const at = uri.indexOf("?");
  if (at < 0) return { uri };
  const query = new URLSearchParams(uri.slice(at + 1));
  const target: Target = { uri: uri.slice(0, at) };
  for (const name of ["line", "column"] as const) {
    const value = Number(query.get(name));
    if (Number.isInteger(value) && value > 0) target[name] = value;
  }
  return target;
}

/** A one-based line and column, held inside the document. */
export function positionAt(doc: Text, line: number, column = 1): number {
  const found = doc.line(Math.min(Math.max(line, 1), doc.lines));
  return found.from + Math.min(Math.max(column - 1, 0), found.length);
}

export interface Opens {
  open(uri: string): Promise<boolean>;
  reveal(line: number, column?: number): void;
}

/** False when nothing could be shown, so that the host tries the next opener. */
export async function handleOpen(
  workspace: Opens,
  uris: readonly string[],
): Promise<{ handled: boolean }> {
  let handled = false;
  for (const raw of uris) {
    const { uri, line, column } = targetOf(raw);
    if (!(await workspace.open(uri))) continue;
    handled = true;
    if (line !== undefined) workspace.reveal(line, column);
  }
  return { handled };
}
