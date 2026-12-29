// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// "Ask Farmhand about this" (FR-25): what is referred to, and handing it to Farmhand through
// Croft (`plans/ask-farmhand.md`). Farmhand only puts it in its prompt; the user sends it.

import type { Text } from "@codemirror/state";

import { positionOf } from "./lsp/convert.js";
import { placeIn } from "./scm.js";
import { type Entry, enclosing } from "./symbols.js";

export const INTERFACE = "srctool.farmhand/ask@1";
/** The most of the file's text a reference carries, in UTF-8 bytes. */
export const LIMIT = 8 * 1024;

export interface Reference {
  /** From 1, both ends included. */
  startLine: number;
  endLine: number;
  text: string;
  symbol?: string;
}

export interface Ask extends Reference {
  uri: string;
  languageId?: string;
  unsaved: boolean;
}

const bytes = (text: string) => new TextEncoder().encode(text).length;

/** Cut at a line end; a first line that is too long by itself, between characters. */
function fitted(text: string): string {
  if (bytes(text) <= LIMIT) return text;
  let cut = "";
  let size = 0;
  for (const character of text) {
    size += bytes(character);
    if (size > LIMIT) break;
    cut += character;
  }
  // The break after a whole line may be what did not fit.
  if (text[cut.length] === "\n") return cut;
  const end = cut.lastIndexOf("\n");
  return end < 0 ? cut : cut.slice(0, end);
}

/** The names from the outermost declaration to the one at `index`. */
function symbolAt(entries: readonly Entry[], index: number): string | undefined {
  const names: string[] = [];
  let depth = Number.POSITIVE_INFINITY;
  for (let i = index; i >= 0; i--) {
    const entry = entries[i] as Entry;
    if (entry.depth >= depth) continue;
    names.unshift(entry.name);
    depth = entry.depth;
  }
  return names.length > 0 ? names.join(".") : undefined;
}

/**
 * The selection; without one, the whole declaration at the cursor, or else its line.
 * `entries` are the file's declarations, empty where no language server names them.
 */
export function referenceOf(
  doc: Text,
  selection: { from: number; to: number },
  entries: readonly Entry[],
): Reference {
  const { from, to } = selection;
  const index = enclosing(entries, positionOf(doc, from));
  let start = from;
  let end = to;
  if (from === to) {
    const range = entries[index]?.range;
    const first = range ? range.start.line + 1 : doc.lineAt(from).number;
    const last = range ? range.end.line + 1 : first;
    start = doc.line(Math.min(first, doc.lines)).from;
    end = doc.line(Math.min(last, doc.lines)).to;
  }
  const text = fitted(doc.sliceString(start, end));
  // The last character's line, so that a selection ending in a break stops before the next.
  const last = start + Math.max(text.length - 1, 0);
  const symbol = symbolAt(entries, index);
  return {
    startLine: doc.lineAt(start).number,
    endLine: doc.lineAt(last).number,
    text,
    ...(symbol ? { symbol } : {}),
  };
}

export interface CroftClient {
  request(method: string, params?: unknown): Promise<unknown>;
}

/** Whether a Farmhand that takes references is on in this field. */
export async function farmhandAvailable(client: CroftClient): Promise<boolean> {
  try {
    const answer = await client.request("providers.available", { interface: INTERFACE });
    return (answer as { available: boolean }).available;
  } catch {
    return false;
  }
}

export type Answer = "added" | "missing" | "outside" | { error: string };

export async function askFarmhand(
  client: CroftClient,
  { uri, startLine, endLine, languageId, text, symbol, unsaved }: Ask,
): Promise<Answer> {
  try {
    const { project } = (await client.request("projects.active")) as { project?: { id: string } };
    if (!project) return "outside";
    const { roots } = (await client.request("projects.roots", { projectId: project.id })) as {
      roots: string[];
    };
    const place = placeIn(roots, uri);
    if (!place) return "outside";
    await client.request("providers.call", {
      interface: INTERFACE,
      method: "attach",
      params: {
        ...place,
        startLine,
        endLine,
        ...(languageId ? { languageId } : {}),
        text,
        ...(symbol ? { symbol } : {}),
        unsaved,
      },
    });
    return "added";
  } catch (error) {
    const { code, message } = error as { code?: number; message?: string };
    return code === -32004 ? "missing" : { error: message ?? "" };
  }
}
