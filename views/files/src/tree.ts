// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// The project's files as Croft lists them (ADR-71: the tree is each sprout's own). Folders are
// read when first opened.

export interface Entry {
  uri: string;
  name: string;
  kind: "file" | "dir" | "symlink";
}

export interface Row extends Entry {
  depth: number;
  expanded: boolean;
}

export type List = (uri: string) => Promise<Entry[]>;

/** Noise in every project, which IntelliJ hides too. */
const HIDDEN = new Set([".git", ".DS_Store"]);

const trim = (uri: string) => uri.replace(/\/$/, "");
const parentOf = (uri: string) => trim(uri.slice(0, uri.lastIndexOf("/")));

export class Tree {
  selected: string | undefined;
  readonly #list: List;
  /** By address without a final `/`; `uri` is kept as Croft gave it, to ask again with. */
  readonly #folders = new Map<string, { uri: string; entries: Entry[] }>();
  #root = "";

  constructor(list: List) {
    this.#list = list;
  }

  /** `expanded` are the folders that were open last time; the ones gone since are dropped. */
  async open(root: string, expanded: readonly string[] = []): Promise<void> {
    this.#root = root;
    this.#folders.clear();
    await this.#read(root);
    // Shortest first, so that a folder is read before what is in it.
    for (const uri of [...expanded].sort((a, b) => a.length - b.length)) await this.#read(uri);
  }

  expanded(): string[] {
    return [...this.#folders.keys()].filter((uri) => uri !== trim(this.#root));
  }

  rows(): Row[] {
    const rows: Row[] = [];
    const add = (folder: string, depth: number) => {
      for (const entry of this.#folders.get(trim(folder))?.entries ?? []) {
        const expanded = entry.kind === "dir" && this.#folders.has(trim(entry.uri));
        rows.push({ ...entry, depth, expanded });
        if (expanded) add(entry.uri, depth + 1);
      }
    };
    add(this.#root, 0);
    return rows;
  }

  async toggle(uri: string): Promise<void> {
    const key = trim(uri);
    if (!this.#folders.has(key)) return this.#read(uri);
    for (const folder of [...this.#folders.keys()]) {
      if (folder === key || folder.startsWith(`${key}/`)) this.#folders.delete(folder);
    }
  }

  /** The URI of the file to open, when the key asks for one. */
  async key(key: string): Promise<string | undefined> {
    const rows = this.rows();
    const at = rows.findIndex((row) => row.uri === this.selected);
    const row = rows[at];
    const select = (index: number) => {
      this.selected = rows[Math.min(Math.max(index, 0), rows.length - 1)]?.uri;
    };
    if (key === "ArrowDown") select(at + 1);
    else if (key === "ArrowUp") select(at - 1);
    else if (key === "Home") select(0);
    else if (key === "End") select(rows.length - 1);
    else if (!row) return;
    else if (key === "ArrowRight" && row.kind === "dir") {
      if (!row.expanded) await this.toggle(row.uri);
      else if ((rows[at + 1]?.depth ?? 0) > row.depth) select(at + 1);
    } else if (key === "ArrowLeft") {
      if (row.expanded) await this.toggle(row.uri);
      else {
        const above = rows.slice(0, at).reverse();
        this.selected = above.find((each) => each.depth < row.depth)?.uri ?? row.uri;
      }
    } else if (key === "Enter") {
      if (row.kind !== "dir") return row.uri;
      await this.toggle(row.uri);
    }
    return undefined;
  }

  /** Reads again every open folder that `paths` touch. */
  async changed(paths: readonly string[]): Promise<void> {
    const touched = new Set(paths.flatMap((path) => [trim(path), parentOf(path)]));
    for (const [key, { uri }] of [...this.#folders]) {
      if (touched.has(key)) await this.#read(uri);
    }
  }

  async refresh(): Promise<void> {
    for (const { uri } of [...this.#folders.values()]) await this.#read(uri);
  }

  async #read(uri: string): Promise<void> {
    let entries: Entry[];
    try {
      entries = await this.#list(uri);
    } catch {
      this.#folders.delete(trim(uri));
      return;
    }
    this.#folders.set(trim(uri), {
      uri,
      entries: entries
        .filter((entry) => !HIDDEN.has(entry.name))
        .sort(
          (a, b) =>
            Number(b.kind === "dir") - Number(a.kind === "dir") || a.name.localeCompare(b.name),
        ),
    });
  }
}
