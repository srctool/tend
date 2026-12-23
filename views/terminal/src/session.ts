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

interface Stream {
  chunks: string[];
  exit?: { code?: number };
  term?: TerminalLike;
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
      stream = { chunks: [], queued: false };
      streams.set(id, stream);
    }
    return stream;
  };

  const flush = (id: string) => {
    const stream = streams.get(id);
    if (!stream?.term) return;
    stream.queued = false;
    if (stream.chunks.length > 0) stream.term.write(stream.chunks.splice(0).join(""));
    if (stream.exit) {
      const code = stream.exit.code === undefined ? "" : ` with code ${stream.exit.code}`;
      stream.term.write(`\r\n[process exited${code}]\r\n`);
      streams.delete(id);
    }
  };

  client.onNotification("terminal.data", (params) => {
    const { terminalId, data } = params as { terminalId: string; data: string };
    const stream = streamFor(terminalId);
    if (!stream) return;
    stream.chunks.push(data);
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
    async open(term: TerminalLike, cwd: string): Promise<Session> {
      opening++;
      let id: string;
      try {
        ({ terminalId: id } = (await client.request("terminal.open", { cwd })) as {
          terminalId: string;
        });
      } finally {
        opening--;
      }
      const stream = streams.get(id) ?? { chunks: [], queued: false };
      stream.term = term;
      streams.set(id, stream);

      const resize = (cols: number, rows: number) => {
        void client.request("terminal.resize", { terminalId: id, cols, rows });
      };
      resize(term.cols, term.rows);
      const keys = term.onData((data) => {
        void client.request("terminal.write", { terminalId: id, data });
      });
      if (stream.chunks.length > 0 || stream.exit) schedule(() => flush(id));

      return {
        id,
        resize,
        dispose() {
          keys.dispose();
          streams.delete(id);
          void client.request("terminal.close", { terminalId: id });
        },
      };
    },
  };
}
