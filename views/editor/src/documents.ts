// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// One buffer per file, however many panes show it. The text is CodeMirror's `Text`, so
// that asking whether a 50,000-line file is unsaved costs no string copy per keystroke.

import { Text } from "@codemirror/state";

import { decode, encode, fromBase64, type TextMeta, toBase64 } from "./encoding.js";

export interface FsClient {
  request(
    method: "fs.read",
    params: { uri: string; encoding: "base64" },
  ): Promise<{ content: string }>;
  request(
    method: "fs.write",
    params: { uri: string; content: string; encoding: "base64" },
  ): Promise<unknown>;
  request(method: "fs.stat", params: { uri: string }): Promise<Stamp>;
}

/** What tells us the file on disk is still the one we read. */
export interface Stamp {
  size: number;
  modifiedMs?: number | undefined;
}

export interface Doc {
  readonly uri: string;
  text: Text;
  saved: Text;
  stamp: Stamp;
  /** As the file had it; CodeMirror's `Text` has no encoding or line endings of its own. */
  meta: TextMeta;
  /** What is on disk now, while it and the unsaved edits disagree. */
  theirs?: { text: Text; stamp: Stamp; meta: TextMeta };
  /** The file is gone; saving writes it again. */
  deleted?: boolean;
}

export type ExternalChange = "same" | "reload" | "conflict" | "deleted";

export class SaveConflict extends Error {
  readonly code = "tend-editor-save-conflict";
  constructor(readonly uri: string) {
    super(`${uri} changed on disk since it was opened`);
  }
}

/** What `lifecycle.saveState` keeps of a buffer with unsaved changes. */
export interface Unsaved {
  uri: string;
  text: string;
  stamp: Stamp;
  meta: TextMeta;
}

export class DocumentStore {
  readonly #client: FsClient;
  readonly #docs = new Map<string, Doc>();
  readonly #opening = new Map<string, Promise<Doc>>();
  readonly #saving = new Map<string, Promise<void>>();

  constructor(client: FsClient) {
    this.#client = client;
  }

  get(uri: string): Doc | undefined {
    return this.#docs.get(uri);
  }

  async open(uri: string): Promise<Doc> {
    const open = this.#docs.get(uri);
    if (open) return open;
    let pending = this.#opening.get(uri);
    if (!pending) {
      pending = this.#read(uri).finally(() => this.#opening.delete(uri));
      this.#opening.set(uri, pending);
    }
    return pending;
  }

  async #read(uri: string): Promise<Doc> {
    // Stamp first: a change between the two calls then reads as a conflict, never as clean.
    const { size, modifiedMs } = await this.#client.request("fs.stat", { uri });
    const { content } = await this.#client.request("fs.read", { uri, encoding: "base64" });
    const { text, ...meta } = decode(fromBase64(content));
    const doc: Doc = { uri, text, saved: text, stamp: { size, modifiedMs }, meta };
    this.#docs.set(uri, doc);
    return doc;
  }

  restore({ uri, text, stamp, meta }: Unsaved): Doc {
    // `saved` is unknown after a restore; empty keeps the buffer marked unsaved.
    // `toString` joins with `\n` only, so a `\r` kept as text stays where it was.
    const doc: Doc = { uri, text: Text.of(text.split("\n")), saved: Text.empty, stamp, meta };
    this.#docs.set(uri, doc);
    return doc;
  }

  update(uri: string, text: Text): void {
    const doc = this.#docs.get(uri);
    if (doc) doc.text = text;
  }

  dirty(uri: string): boolean {
    const doc = this.#docs.get(uri);
    return doc !== undefined && (doc.deleted === true || !doc.text.eq(doc.saved));
  }

  unsaved(): Unsaved[] {
    return [...this.#docs.values()]
      .filter((doc) => this.dirty(doc.uri))
      .map(({ uri, text, stamp, meta }) => ({ uri, text: text.toString(), stamp, meta }));
  }

  dirtyUris(): string[] {
    return [...this.#docs.keys()].filter((uri) => this.dirty(uri));
  }

  close(uri: string): void {
    this.#docs.delete(uri);
  }

  /** Saves one after another for a file, so an older text never lands on a newer one. */
  save(uri: string): Promise<void> {
    return this.#queue(uri, () => this.#write(uri));
  }

  /** Queued behind saves, so that our own write is never mistaken for someone else's. */
  onExternalChange(uri: string): Promise<ExternalChange> {
    return this.#queue(uri, () => this.#compare(uri));
  }

  #queue<T>(uri: string, task: () => Promise<T>): Promise<T> {
    const next = (this.#saving.get(uri) ?? Promise.resolve()).catch(() => {}).then(task);
    const settled = () => {};
    this.#saving.set(uri, next.then(settled, settled));
    return next;
  }

  async #compare(uri: string): Promise<ExternalChange> {
    const doc = this.#docs.get(uri);
    if (!doc) return "same";
    let stamp: Stamp;
    let content: string;
    try {
      const { size, modifiedMs } = await this.#client.request("fs.stat", { uri });
      stamp = { size, modifiedMs };
      ({ content } = await this.#client.request("fs.read", { uri, encoding: "base64" }));
    } catch {
      doc.deleted = true;
      delete doc.theirs;
      return "deleted";
    }
    const { text, ...meta } = decode(fromBase64(content));
    const wasDeleted = doc.deleted;
    delete doc.deleted;
    if (text.eq(doc.saved) && !wasDeleted) {
      doc.stamp = stamp;
      delete doc.theirs;
      return "same";
    }
    // Read before `dirty`: what was typed while the file was being read counts.
    if (!this.dirty(uri) || text.eq(doc.text)) {
      const same = text.eq(doc.text);
      Object.assign(doc, { text, saved: text, stamp, meta });
      delete doc.theirs;
      return same ? "same" : "reload";
    }
    doc.theirs = { text, stamp, meta };
    return "conflict";
  }

  /** The unsaved edits win: the next save writes over what is on disk. */
  keepMine(uri: string): void {
    const doc = this.#docs.get(uri);
    if (!doc?.theirs) return;
    doc.stamp = doc.theirs.stamp;
    doc.saved = doc.theirs.text;
    delete doc.theirs;
  }

  loadTheirs(uri: string): void {
    const doc = this.#docs.get(uri);
    if (!doc?.theirs) return;
    const { text, stamp, meta } = doc.theirs;
    Object.assign(doc, { text, saved: text, stamp, meta });
    delete doc.theirs;
  }

  async #write(uri: string): Promise<void> {
    const doc = this.#docs.get(uri);
    if (!doc || !this.dirty(uri)) return;
    if (!doc.deleted) {
      const now = await this.#client.request("fs.stat", { uri });
      if (now.size !== doc.stamp.size || now.modifiedMs !== doc.stamp.modifiedMs) {
        throw new SaveConflict(uri);
      }
    }
    const text = doc.text;
    const content = toBase64(encode(text, doc.meta));
    await this.#client.request("fs.write", { uri, content, encoding: "base64" });
    doc.saved = text;
    delete doc.deleted;
    const after = await this.#client.request("fs.stat", { uri });
    doc.stamp = { size: after.size, modifiedMs: after.modifiedMs };
  }
}
