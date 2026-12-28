// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// The editor's side of `tend.lsp.*` (03 - Protocol). A file's messages are kept in order, and
// without the `lsp` part, or a server for the language, everything here quietly answers nothing.

export const DIAGNOSTICS = "srctool.tend.lsp.diagnostics";
export const BUILD_INFO = "srctool.tend.lsp.buildInfo";

/** Typing is sent this long after it stops, or before the next question. */
const PAUSE = 250;

const LANGUAGES: Record<string, string> = {
  dart: "dart",
  kt: "kotlin",
  kts: "kotlin",
  swift: "swift",
  m: "objective-c",
  mm: "objective-cpp",
};

export const languageOf = (uri: string): string | undefined =>
  LANGUAGES[uri.slice(uri.lastIndexOf(".") + 1)];

export type Call = (method: string, params: unknown) => Promise<unknown>;

interface Open {
  /** Resolves to the server's id, or undefined when there is none. */
  server: Promise<string | undefined>;
  queue: Promise<unknown>;
  text?: () => string;
  timer?: ReturnType<typeof setTimeout>;
}

export class Lsp {
  readonly #call: Call;
  readonly #root: (uri: string) => Promise<string | undefined>;
  readonly #report: (message: string) => void;
  readonly #open = new Map<string, Open>();
  readonly #told = new Set<string>();

  constructor(
    call: Call,
    root: (uri: string) => Promise<string | undefined>,
    report: (message: string) => void,
  ) {
    this.#call = call;
    this.#root = root;
    this.#report = report;
  }

  async #start(uri: string, languageId: string): Promise<string | undefined> {
    try {
      const root = await this.#root(uri);
      if (!root) return;
      const answer = await this.#call("tend.lsp.start", { root, languageId });
      return (answer as { serverId: string }).serverId;
    } catch (error) {
      const { data, message } = error as { data?: { code?: string }; message?: string };
      // A missing server is worth saying once; a part that is off is not.
      if (data?.code === "tend-lsp-server-missing" && !this.#told.has(languageId)) {
        this.#told.add(languageId);
        this.#report(message ?? "");
      }
      return;
    }
  }

  #send(uri: string, method: string, params: (serverId: string) => unknown): Promise<unknown> {
    const open = this.#open.get(uri);
    if (!open) return Promise.resolve(undefined);
    const next = open.queue.then(async () => {
      const serverId = await open.server;
      return serverId === undefined ? undefined : this.#call(method, params(serverId));
    });
    const answer = next.catch(() => undefined);
    open.queue = answer;
    return answer;
  }

  open(uri: string, text: string): void {
    const languageId = languageOf(uri);
    if (!languageId || this.#open.has(uri)) return;
    this.#open.set(uri, { server: this.#start(uri, languageId), queue: Promise.resolve() });
    void this.#send(uri, "tend.lsp.didOpen", (serverId) => ({
      serverId,
      textDocument: { uri, languageId, text },
    }));
  }

  /** `text` is read when it is sent, so typing costs no copy of the file per key. */
  change(uri: string, text: () => string): void {
    const open = this.#open.get(uri);
    if (!open) return;
    open.text = text;
    clearTimeout(open.timer);
    open.timer = setTimeout(() => this.#flush(uri), PAUSE);
  }

  #flush(uri: string): void {
    const open = this.#open.get(uri);
    if (!open?.text) return;
    clearTimeout(open.timer);
    const text = open.text();
    delete open.text;
    void this.#send(uri, "tend.lsp.didChange", (serverId) => ({
      serverId,
      textDocument: { uri },
      contentChanges: [{ text }],
    }));
  }

  close(uri: string): void {
    const open = this.#open.get(uri);
    if (!open) return;
    clearTimeout(open.timer);
    void this.#send(uri, "tend.lsp.didClose", (serverId) => ({
      serverId,
      textDocument: { uri },
    }));
    this.#open.delete(uri);
  }

  /** Builds the Xcode project of `uri`'s server; the outcome comes as `BUILD_INFO`. */
  buildInfo(uri: string): Promise<unknown> {
    return this.#send(uri, "tend.lsp.buildInfo", (serverId) => ({ serverId }));
  }

  /** An LSP request about `uri`, after what was typed; undefined when nobody can answer. */
  request(uri: string, method: string, params: object = {}): Promise<unknown> {
    this.#flush(uri);
    return this.#send(uri, "tend.lsp.request", (serverId) => ({
      serverId,
      method,
      params: { textDocument: { uri }, ...params },
    }));
  }
}
