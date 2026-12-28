// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// Type and call hierarchy (FR-21): a tree whose levels are asked for as they are opened.

import type { Ask, Location, Spot } from "./navigation.js";

export type Kind = "types" | "calls";
export type Direction = "up" | "down";

export interface Item {
  name: string;
  detail?: string;
  uri: string;
  range: Location["range"];
  selectionRange: Location["range"];
}

export interface Node {
  item: Item;
  /** Absent when this is already above itself: opening it again would never end. */
  children?: () => Promise<Node[]>;
}

const METHODS = {
  types: {
    prepare: "textDocument/prepareTypeHierarchy",
    up: "typeHierarchy/supertypes",
    down: "typeHierarchy/subtypes",
  },
  calls: {
    prepare: "textDocument/prepareCallHierarchy",
    up: "callHierarchy/incomingCalls",
    down: "callHierarchy/outgoingCalls",
  },
} as const;

const keyOf = ({ uri, selectionRange: { start } }: Item) =>
  `${uri} ${start.line}:${start.character}`;

function node(
  ask: Ask,
  uri: string,
  kind: Kind,
  direction: Direction,
  item: Item,
  above: ReadonlySet<string>,
): Node {
  const key = keyOf(item);
  if (above.has(key)) return { item };
  const path = new Set(above).add(key);
  return {
    item,
    children: async () => {
      const found = (await ask(uri, METHODS[kind][direction], { item })) as unknown[] | null;
      // Calls wrap the other end in `from` or `to`; types are the items themselves.
      return (found ?? []).map((each) => {
        const call = each as { from?: Item; to?: Item };
        return node(ask, uri, kind, direction, call.from ?? call.to ?? (each as Item), path);
      });
    },
  };
}

/** The symbol at `spot`, or undefined when the server sees none there. */
export async function hierarchyAt(
  ask: Ask,
  kind: Kind,
  direction: Direction,
  spot: Spot,
): Promise<Node | undefined> {
  const items = (await ask(spot.uri, METHODS[kind].prepare, { position: spot.position })) as
    | Item[]
    | null;
  const [item] = items ?? [];
  return item && node(ask, spot.uri, kind, direction, item, new Set());
}
