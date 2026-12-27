// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// What a file declares (FR-23), with no DOM in it.

import type { Position, Range } from "./lsp/convert.js";

export interface Entry {
  name: string;
  detail: string;
  depth: number;
  /** All of the declaration, for telling where the cursor is. */
  range: Range;
  /** Its name, where going to it lands. */
  at: Position;
}

interface Symbol {
  name: string;
  detail?: string;
  range?: Range;
  selectionRange?: Range;
  location?: { range: Range };
  children?: Symbol[];
}

const byStart = (a: Symbol, b: Symbol) => {
  const [x, y] = [a, b].map((each) => (each.range ?? each.location?.range)?.start);
  return (x?.line ?? 0) - (y?.line ?? 0) || (x?.character ?? 0) - (y?.character ?? 0);
};

/** `DocumentSymbol` trees and the older flat `SymbolInformation` alike, in file order. */
export function entriesOf(result: unknown, depth = 0): Entry[] {
  if (!Array.isArray(result)) return [];
  return [...(result as Symbol[])].sort(byStart).flatMap((symbol) => {
    const range = symbol.range ?? symbol.location?.range;
    if (!range) return [];
    const entry = {
      name: symbol.name,
      detail: symbol.detail ?? "",
      depth,
      range,
      at: (symbol.selectionRange ?? range).start,
    };
    return [entry, ...entriesOf(symbol.children ?? [], depth + 1)];
  });
}

const after = (a: Position, b: Position) =>
  a.line > b.line || (a.line === b.line && a.character >= b.character);

/** The innermost entry around `position`, or -1. */
export function enclosing(entries: readonly Entry[], position: Position): number {
  let found = -1;
  entries.forEach(({ range }, i) => {
    if (after(position, range.start) && after(range.end, position)) found = i;
  });
  return found;
}
