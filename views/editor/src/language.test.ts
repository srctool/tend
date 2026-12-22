// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { test } from "node:test";

import { languageName } from "./language.js";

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

test("an unknown file has no language", () => {
  assert.equal(languageName("notes.xyz"), undefined);
  assert.equal(languageName("Makefile"), undefined);
});
