// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// LSP's shapes into CodeMirror's (FR-18). Both count columns in UTF-16 units.

import type { Text } from "@codemirror/state";

export interface Position {
  line: number;
  character: number;
}

export interface Range {
  start: Position;
  end: Position;
}

export interface TextEdit {
  range: Range;
  newText: string;
}

export function offsetOf(doc: Text, { line, character }: Position): number {
  if (line >= doc.lines) return doc.length;
  const found = doc.line(Math.max(line, 0) + 1);
  return found.from + Math.min(Math.max(character, 0), found.length);
}

export function positionOf(doc: Text, offset: number): Position {
  const line = doc.lineAt(offset);
  return { line: line.number - 1, character: offset - line.from };
}

const SEVERITY = ["error", "error", "warning", "info", "hint"] as const;

export interface Problem {
  from: number;
  to: number;
  severity: (typeof SEVERITY)[number];
  message: string;
  source?: string;
}

export function problemsOf(doc: Text, items: unknown): Problem[] {
  if (!Array.isArray(items)) return [];
  return (items as Array<Record<string, unknown>>).flatMap((item) => {
    const range = item.range as Range | undefined;
    if (!range || typeof item.message !== "string") return [];
    const from = offsetOf(doc, range.start);
    return [
      {
        from,
        to: Math.max(from, offsetOf(doc, range.end)),
        severity: SEVERITY[typeof item.severity === "number" ? item.severity : 1] ?? "error",
        message: item.message,
        ...(typeof item.source === "string" ? { source: item.source } : {}),
      },
    ];
  });
}

/** `${1:name}` becomes `name` and `$0` nothing: no tab stops yet, but no placeholders either. */
export function plain(snippet: string): string {
  return snippet
    .replace(/\$\{\d+:([^{}]*)\}/g, "$1")
    .replace(/\$\{\d+\|([^,|}]*)[^}]*\|\}/g, "$1")
    .replace(/\$\{?\d+\}?/g, "")
    .replace(/\\([$}\\])/g, "$1");
}

const KINDS: Record<number, string> = {
  2: "method",
  3: "function",
  4: "function",
  5: "property",
  6: "variable",
  7: "class",
  8: "interface",
  9: "namespace",
  10: "property",
  13: "enum",
  14: "keyword",
  21: "constant",
  22: "class",
};

export interface Suggestion {
  label: string;
  insert: string;
  /** Absent: replace the word being typed. */
  range?: Range;
  detail?: string;
  type?: string;
  sortText: string;
}

export function suggestionsOf(result: unknown): Suggestion[] {
  const items = Array.isArray(result) ? result : (result as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return [];
  return (items as Array<Record<string, unknown>>).flatMap((item) => {
    if (typeof item.label !== "string") return [];
    const edit = item.textEdit as { newText: string; range?: Range; replace?: Range } | undefined;
    const raw = edit?.newText ?? (item.insertText as string | undefined) ?? item.label;
    const range = edit?.range ?? edit?.replace;
    const type = KINDS[item.kind as number];
    return [
      {
        label: item.label,
        insert: item.insertTextFormat === 2 ? plain(raw) : raw,
        ...(range ? { range } : {}),
        ...(typeof item.detail === "string" ? { detail: item.detail } : {}),
        ...(type ? { type } : {}),
        sortText: typeof item.sortText === "string" ? item.sortText : item.label,
      },
    ];
  });
}

/** A hover's text, whichever of LSP's three shapes it came in. Markdown is shown as written. */
export function hoverText(result: unknown): string {
  const contents = (result as { contents?: unknown } | null)?.contents;
  const one = (part: unknown): string =>
    typeof part === "string" ? part : ((part as { value?: string } | null)?.value ?? "");
  const parts = Array.isArray(contents) ? contents : [contents];
  return parts
    .map(one)
    .join("\n\n")
    .replace(/^```\w*\n?/gm, "")
    .trim();
}

export function changesOf(doc: Text, edits: unknown) {
  if (!Array.isArray(edits)) return [];
  return (edits as TextEdit[])
    .map(({ range, newText }) => ({
      from: offsetOf(doc, range.start),
      to: offsetOf(doc, range.end),
      insert: newText.replaceAll("\r\n", "\n"),
    }))
    .sort((a, b) => a.from - b.from);
}
