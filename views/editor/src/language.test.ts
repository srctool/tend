// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { test } from "node:test";

import { syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";

import { languageFor, languageName } from "./language.js";

test("FR-2 picks a language for Dart, Kotlin, Swift and Objective-C files", () => {
  const expected: Record<string, string> = {
    "lib/main.dart": "dart",
    "android/MainActivity.kt": "kotlin",
    "build.gradle.kts": "kotlin",
    "ios/AppDelegate.swift": "swift",
    "ios/Plugin.m": "objectivec",
    "ios/Plugin.h": "objectivec",
  };
  for (const [file, name] of Object.entries(expected)) assert.equal(languageName(file), name, file);
});

test("FR-2 picks a language for the files around a Flutter app", () => {
  const expected: Record<string, string> = {
    "pubspec.yaml": "yaml",
    "pubspec.lock": "yaml",
    "README.md": "markdown",
    "android/app/build.gradle": "java",
    "android/gradle.properties": "properties",
    "android/app/src/main/AndroidManifest.XML": "xml",
    "ios/Runner/Info.plist": "xml",
    "ios/Podfile": "ruby",
    "tool/run.sh": "shell",
    "web/app.tsx": "tsx",
  };
  for (const [file, name] of Object.entries(expected)) assert.equal(languageName(file), name, file);
});

test("FR-2 every language loads and parses", () => {
  for (const file of ["a.dart", "a.ts", "a.md", "a.yaml", "a.html", "a.toml", "Podfile", "a.rs"]) {
    const state = EditorState.create({ doc: "x = 1", extensions: languageFor(file) });
    assert.ok(syntaxTree(state).length > 0, file);
  }
});

test("an unknown file has no language", () => {
  assert.equal(languageName("notes.xyz"), undefined);
  assert.equal(languageName("Makefile"), undefined);
});
