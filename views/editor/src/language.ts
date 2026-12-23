// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import { cpp } from "@codemirror/lang-cpp";
import { css } from "@codemirror/lang-css";
import { go } from "@codemirror/lang-go";
import { html } from "@codemirror/lang-html";
import { java } from "@codemirror/lang-java";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { python } from "@codemirror/lang-python";
import { rust } from "@codemirror/lang-rust";
import { sql } from "@codemirror/lang-sql";
import { xml } from "@codemirror/lang-xml";
import { yaml } from "@codemirror/lang-yaml";
import { StreamLanguage, type StreamParser } from "@codemirror/language";
import { dart, kotlin, objectiveC } from "@codemirror/legacy-modes/mode/clike";
import { properties } from "@codemirror/legacy-modes/mode/properties";
import { ruby } from "@codemirror/legacy-modes/mode/ruby";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { swift } from "@codemirror/legacy-modes/mode/swift";
import { toml } from "@codemirror/legacy-modes/mode/toml";
import type { Extension } from "@codemirror/state";

const stream = (mode: StreamParser<unknown>) => () => StreamLanguage.define(mode);

// Lezer where an official grammar exists; CodeMirror's stream parsers for the rest.
const languages = {
  dart: stream(dart),
  kotlin: stream(kotlin),
  swift: stream(swift),
  objectivec: stream(objectiveC),
  ruby: stream(ruby),
  shell: stream(shell),
  toml: stream(toml),
  properties: stream(properties),
  javascript: () => javascript(),
  jsx: () => javascript({ jsx: true }),
  typescript: () => javascript({ typescript: true }),
  tsx: () => javascript({ jsx: true, typescript: true }),
  cpp: () => cpp(),
  css: () => css(),
  go: () => go(),
  html: () => html(),
  java: () => java(),
  json: () => json(),
  markdown: () => markdown(),
  python: () => python(),
  rust: () => rust(),
  sql: () => sql(),
  xml: () => xml(),
  yaml: () => yaml(),
} satisfies Record<string, () => Extension>;

export type LanguageName = keyof typeof languages;

const extensions: Record<string, LanguageName> = {
  dart: "dart",
  kt: "kotlin",
  kts: "kotlin",
  swift: "swift",
  m: "objectivec",
  h: "objectivec",
  rb: "ruby",
  podspec: "ruby",
  sh: "shell",
  bash: "shell",
  zsh: "shell",
  toml: "toml",
  properties: "properties",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "jsx",
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "tsx",
  c: "cpp",
  cc: "cpp",
  cpp: "cpp",
  hpp: "cpp",
  css: "css",
  go: "go",
  html: "html",
  htm: "html",
  java: "java",
  gradle: "java",
  json: "json",
  md: "markdown",
  markdown: "markdown",
  py: "python",
  rs: "rust",
  sql: "sql",
  xml: "xml",
  plist: "xml",
  svg: "xml",
  storyboard: "xml",
  yaml: "yaml",
  yml: "yaml",
  lock: "yaml",
};

const names: Record<string, LanguageName> = { Podfile: "ruby", Gemfile: "ruby", Fastfile: "ruby" };

export function languageName(filename: string): LanguageName | undefined {
  const base = filename.slice(filename.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  return names[base] ?? (dot < 0 ? undefined : extensions[base.slice(dot + 1).toLowerCase()]);
}

export function languageFor(filename: string): Extension {
  const name = languageName(filename);
  return name ? languages[name]() : [];
}
