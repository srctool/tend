// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// The settings of 02 - Architecture: kept by the host per field, declared in sprout.toml.

export interface Prefs {
  fontSize: number;
  /** Empty for the platform's monospace font. */
  fontFamily: string;
  tabSize: number;
  /** Empty for the user's own shell. */
  shell: string;
}

export const DEFAULTS: Prefs = { fontSize: 13, fontFamily: "", tabSize: 2, shell: "" };

export const KEYS: Record<keyof Prefs, string> = {
  fontSize: "font.size",
  fontFamily: "font.family",
  tabSize: "editor.tabSize",
  shell: "terminal.shell",
};

const RANGES = { fontSize: [8, 32], tabSize: [1, 8] } as const;

/** `prefs` with one setting taken in; a key or value that makes no sense changes nothing. */
export function withSetting(prefs: Prefs, key: string, value: unknown): Prefs {
  const name = (Object.keys(KEYS) as (keyof Prefs)[]).find((each) => KEYS[each] === key);
  if (name === "fontSize" || name === "tabSize") {
    const [min, max] = RANGES[name];
    if (typeof value !== "number" || !Number.isFinite(value)) return prefs;
    return { ...prefs, [name]: Math.min(Math.max(Math.round(value), min), max) };
  }
  if (name && typeof value === "string") return { ...prefs, [name]: value.trim() };
  return prefs;
}

export interface SettingsClient {
  request(method: "settings.get", params: { key: string }): Promise<{ value?: unknown }>;
}

/** A setting that can't be read keeps its default. */
export async function readPrefs(client: SettingsClient): Promise<Prefs> {
  const read = await Promise.all(
    Object.values(KEYS).map(async (key) => {
      try {
        return [key, (await client.request("settings.get", { key })).value] as const;
      } catch {
        return [key, undefined] as const;
      }
    }),
  );
  return read.reduce((prefs, [key, value]) => withSetting(prefs, key, value), DEFAULTS);
}
