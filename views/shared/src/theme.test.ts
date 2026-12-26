// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { test } from "node:test";

import { contrast, FALLBACK, isDark, syntax } from "./theme.js";

test("contrast follows WCAG", () => {
  assert.equal(Math.round(contrast("#000000", "#ffffff")), 21);
});

test("FR-2 syntax colours reach 4.5:1 in One Light and One Dark", () => {
  for (const mode of ["light", "dark"] as const) {
    const background = FALLBACK[mode]["--camo-color-surface"];
    assert.ok(background);
    for (const [role, color] of Object.entries(syntax[mode])) {
      const ratio = contrast(color, background);
      assert.ok(ratio >= 4.5, `${mode} ${role} ${color} is ${ratio.toFixed(2)}`);
    }
  }
});

test("dark is told from the surface colour", () => {
  assert.equal(isDark(FALLBACK.dark), true);
  assert.equal(isDark(FALLBACK.light), false);
  assert.equal(isDark({}), false);
});
