// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// Declaration, implementation and usages (FR-20), with no DOM in it.

import type { Position, Range } from "./lsp/convert.js";

export interface Location {
  uri: string;
  range: Range;
}

/** `Location`, `Location[]` and `LocationLink[]` alike. */
export function locationsOf(result: unknown): Location[] {
  const all = Array.isArray(result) ? result : result ? [result] : [];
  return (all as Array<Record<string, unknown>>).flatMap((each) => {
    const uri = (each.targetUri ?? each.uri) as string | undefined;
    const range = (each.targetSelectionRange ?? each.range) as Range | undefined;
    return uri && range ? [{ uri, range }] : [];
  });
}

export interface Spot {
  uri: string;
  position: Position;
}

const covers = ({ start, end }: Range, { line, character }: Position) =>
  (line > start.line || (line === start.line && character >= start.character)) &&
  (line < end.line || (line === end.line && character <= end.character));

export type Jump = "declaration" | "implementation" | "usages";

export interface Found {
  locations: Location[];
  /** What was looked for, after a declaration turned into its usages. */
  kind: Jump;
}

export type Ask = (uri: string, method: string, params: object) => Promise<unknown>;

export async function find(ask: Ask, kind: Jump, spot: Spot): Promise<Found> {
  const params = { position: spot.position };
  const locations = async (method: string, extra: object = {}) =>
    locationsOf(await ask(spot.uri, `textDocument/${method}`, { ...params, ...extra }));
  if (kind === "implementation") return { kind, locations: await locations("implementation") };
  if (kind === "declaration") {
    let found = await locations("definition");
    if (found.length === 0) found = await locations("declaration");
    // Already on the declaration: going there says nothing, its usages do (IntelliJ).
    const here = found.length === 1 && found[0]?.uri === spot.uri;
    if (!here || !covers((found[0] as Location).range, spot.position)) {
      return { kind, locations: found };
    }
  }
  return {
    kind: "usages",
    locations: await locations("references", { context: { includeDeclaration: false } }),
  };
}
