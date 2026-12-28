// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { DEFAULTS, KEYS, readPrefs, withSetting } from "./prefs.js";

test("FR settings keeps a size in range and ignores what makes no sense", () => {
  assert.equal(withSetting(DEFAULTS, "font.size", 99).fontSize, 32);
  assert.equal(withSetting(DEFAULTS, "editor.tabSize", 4.4).tabSize, 4);
  assert.equal(withSetting(DEFAULTS, "terminal.shell", " /bin/zsh ").shell, "/bin/zsh");
  assert.equal(withSetting(DEFAULTS, "font.size", "big"), DEFAULTS);
  assert.equal(withSetting(DEFAULTS, "other", 1), DEFAULTS);
});

test("FR settings keeps the default for one that can't be read", async () => {
  const prefs = await readPrefs({
    request: async (_method, { key }) => {
      if (key === KEYS.fontSize) return { value: 18 };
      throw new Error("no");
    },
  });
  assert.deepEqual(prefs, { ...DEFAULTS, fontSize: 18 });
});

test("FR settings are declared in the manifest with the same defaults", () => {
  const manifest = readFileSync(new URL("../../../sprout.toml", import.meta.url), "utf8");
  for (const [name, key] of Object.entries(KEYS)) {
    const value = JSON.stringify(DEFAULTS[name as keyof typeof DEFAULTS]);
    const entry = manifest
      .split("[[contributes.settings]]")
      .find((each) => each.includes(`key = "${key}"`));
    assert.ok(entry?.includes(`default = ${value}\n`), key);
  }
});
