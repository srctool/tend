// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import { StreamLanguage, type StreamParser } from "@codemirror/language";
import { dart, kotlin, objectiveC } from "@codemirror/legacy-modes/mode/clike";
import { swift } from "@codemirror/legacy-modes/mode/swift";
import type { Extension } from "@codemirror/state";

// These four have no official Lezer grammar, so the spike measures CodeMirror's stream parsers.
const modes: Record<"dart" | "kotlin" | "swift" | "objectivec", StreamParser<unknown>> = {
  dart,
  kotlin,
  swift,
  objectivec: objectiveC,
};

export type LanguageName = keyof typeof modes;

const extensions: Record<string, LanguageName> = {
  dart: "dart",
  kt: "kotlin",
  kts: "kotlin",
  swift: "swift",
  m: "objectivec",
  h: "objectivec",
};

export function languageName(filename: string): LanguageName | undefined {
  const dot = filename.lastIndexOf(".");
  return dot < 0 ? undefined : extensions[filename.slice(dot + 1)];
}

export function languageFor(filename: string): Extension {
  const name = languageName(filename);
  return name ? StreamLanguage.define(modes[name]) : [];
}
