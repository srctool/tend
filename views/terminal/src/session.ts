// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

/** What a session needs from the plugin API connection (`ViewClient` fits). */
export interface TerminalClient {
  request(method: string, params?: unknown): Promise<unknown>;
  onNotification(method: string, handler: (params: unknown) => void): unknown;
}

/** What a session needs from xterm.js. */
export interface TerminalLike {
  readonly cols: number;
  readonly rows: number;
  write(data: string): void;
  onData(listener: (data: string) => void): { dispose(): void };
}

export interface Session {
  id: string;
  write(data: string): Promise<void>;
  /** Ends the process but keeps the screen; `onExit` hears of it if the host says so. */
  end(): Promise<void>;
  resize(cols: number, rows: number): void;
  dispose(): void;
}

/** Runs `flush` soon: once per frame, and also when no frames come (a hidden view). */
export type Schedule = (flush: () => void) => void;

const nextFrame: Schedule = (flush) => {
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    flush();
  };
  const timer = setTimeout(run, 100);
  requestAnimationFrame(run);
};

/** What a terminal that is not being drawn may hold; the oldest output goes first. */
export const QUEUE_LIMIT = 1024 * 1024;

interface Stream {
  size: number;
  chunks: string[];
  exit?: { code?: number };
  term?: TerminalLike;
  onExit?: (code?: number) => void;
  /** Everything received, drawn or not. */
  onData?: (data: string) => void;
  queued: boolean;
}

/**
 * The plugin API allows one handler per notification, so all terminals share this one and
 * it routes by id. Output is kept until its terminal is known and written once per frame.
 */
export function connectTerminals(client: TerminalClient, schedule: Schedule = nextFrame) {
  const streams = new Map<string, Stream>();
  let opening = 0;

  const streamFor = (id: string): Stream | undefined => {
    let stream = streams.get(id);
    // An unknown id is only worth keeping while an open has not answered yet.
    if (!stream && opening > 0) {
      stream = { chunks: [], size: 0, queued: false };
      streams.set(id, stream);
    }
    return stream;
  };

  const flush = (id: string) => {
    const stream = streams.get(id);
    if (!stream?.term) return;
    stream.queued = false;
    if (stream.chunks.length > 0) stream.term.write(stream.chunks.splice(0).join(""));
    stream.size = 0;
    if (stream.exit) {
      const code = stream.exit.code === undefined ? "" : ` with code ${stream.exit.code}`;
      stream.term.write(`\r\n[process exited${code}]\r\n`);
      streams.delete(id);
      stream.onExit?.(stream.exit.code);
    }
  };

  client.onNotification("terminal.data", (params) => {
    const { terminalId, data } = params as { terminalId: string; data: string };
    const stream = streamFor(terminalId);
    if (!stream) return;
    stream.onData?.(data);
    stream.chunks.push(data);
    stream.size += data.length;
    while (stream.size > QUEUE_LIMIT && stream.chunks.length > 1) {
      stream.size -= stream.chunks.shift()?.length ?? 0;
    }
    if (stream.term && !stream.queued) {
      stream.queued = true;
      schedule(() => flush(terminalId));
    }
  });

  client.onNotification("terminal.exit", (params) => {
    const { terminalId, code } = params as { terminalId: string; code?: number };
    const stream = streamFor(terminalId);
    if (!stream) return;
    stream.exit = code === undefined ? {} : { code };
    flush(terminalId);
  });

  return {
    async open(
      term: TerminalLike,
      cwd: string,
      onExit?: (code?: number) => void,
      onData?: (data: string) => void,
      shell?: string,
    ): Promise<Session> {
      opening++;
      let id: string;
      try {
        ({ terminalId: id } = (await client.request("terminal.open", {
          cwd,
          ...(shell ? { shell } : {}),
        })) as {
          terminalId: string;
        });
      } finally {
        opening--;
      }
      const stream = streams.get(id) ?? { chunks: [], size: 0, queued: false };
      stream.term = term;
      if (onExit) stream.onExit = onExit;
      if (onData) {
        // What arrived before the open was answered.
        for (const chunk of stream.chunks) onData(chunk);
        stream.onData = onData;
      }
      streams.set(id, stream);

      const resize = (cols: number, rows: number) => {
        client.request("terminal.resize", { terminalId: id, cols, rows }).catch(() => {});
      };
      resize(term.cols, term.rows);
      const keys = term.onData((data) => {
        client.request("terminal.write", { terminalId: id, data }).catch(() => {});
      });
      if (stream.chunks.length > 0 || stream.exit) schedule(() => flush(id));

      return {
        id,
        resize,
        async write(data: string) {
          await client.request("terminal.write", { terminalId: id, data });
        },
        async end() {
          await client.request("terminal.close", { terminalId: id });
        },
        dispose() {
          keys.dispose();
          streams.delete(id);
          client.request("terminal.close", { terminalId: id }).catch(() => {});
        },
      };
    },
  };
}
