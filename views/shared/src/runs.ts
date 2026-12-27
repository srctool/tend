// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// The runs an agent starts (FR-9). Each keeps the end of its output; offsets count from the
// run's first character (in UTF-16 units), so they stay true after old output is dropped.

/** What one run keeps of its output. */
export const RUN_BUFFER = 1024 * 1024;
/** Finished runs that can still be read. */
export const FINISHED_KEPT = 20;

export interface RunOptions {
  cwd: string;
  name?: string;
  env?: Record<string, string>;
  /** The agent that asked, as its client named it. */
  by?: string;
}

export interface RunProcess {
  write(text: string): Promise<void>;
  /** Resolves once the process is asked to end; `exit` reports the end itself. */
  stop(): Promise<void>;
}

export interface RunEvents {
  data(text: string): void;
  exit(code?: number): void;
}

/** Starts `command` in a terminal of its own. */
export type Spawn = (command: string, opts: RunOptions, events: RunEvents) => Promise<RunProcess>;

export interface Run {
  id: string;
  name: string;
}

export interface Output {
  text: string;
  /** Pass as `since` to get only what came after. */
  offset: number;
  running: boolean;
  exitCode?: number;
}

export class RunNotFound extends Error {
  /** The JSON-RPC code of 03 - Protocol. */
  readonly code = -32002;
  readonly data = { code: "tend-run-notFound" };

  constructor(runId: string) {
    super(`no run ${runId}`);
    this.name = "RunNotFound";
  }
}

interface State extends Run {
  buffer: string;
  /** The offset of `buffer`'s first character. */
  start: number;
  running: boolean;
  exitCode?: number;
  process?: RunProcess;
  exited: Array<() => void>;
}

const isLowSurrogate = (unit: number) => unit >= 0xdc00 && unit <= 0xdfff;

export class Runs {
  readonly #spawn: Spawn;
  readonly #runs = new Map<string, State>();
  #next = 1;

  constructor(spawn: Spawn) {
    this.#spawn = spawn;
  }

  async start(command: string, opts: RunOptions): Promise<Run> {
    const id = `run${this.#next++}`;
    const run: State = {
      id,
      name: opts.name ?? command,
      buffer: "",
      start: 0,
      running: true,
      exited: [],
    };
    // Registered before the process starts, so that early output has somewhere to go.
    this.#runs.set(id, run);
    try {
      run.process = await this.#spawn(command, opts, {
        data: (text) => this.#append(run, text),
        exit: (code) => this.#finish(run, code),
      });
    } catch (error) {
      this.#runs.delete(id);
      throw error;
    }
    return { id, name: run.name };
  }

  read(runId: string, since?: number, tail?: number): Output {
    const run = this.#get(runId);
    let text = run.buffer.slice(Math.max((since ?? 0) - run.start, 0));
    if (tail !== undefined) {
      // A final newline ends the last line; it does not start another.
      const lines = text.split("\n");
      const keep = text.endsWith("\n") ? tail + 1 : tail;
      text = tail > 0 ? lines.slice(-keep).join("\n") : "";
    }
    return {
      text,
      offset: run.start + run.buffer.length,
      running: run.running,
      ...(run.exitCode === undefined ? {} : { exitCode: run.exitCode }),
    };
  }

  async input(runId: string, text: string): Promise<void> {
    const run = this.#get(runId);
    if (run.running) await run.process?.write(text);
  }

  /** Ends the process and waits for it; a finished run answers at once. */
  async stop(runId: string): Promise<{ exitCode?: number }> {
    const run = this.#get(runId);
    if (run.running) {
      const ended = new Promise<void>((resolve) => run.exited.push(resolve));
      await run.process?.stop();
      await ended;
    }
    return run.exitCode === undefined ? {} : { exitCode: run.exitCode };
  }

  #get(runId: string): State {
    const run = this.#runs.get(runId);
    if (!run) throw new RunNotFound(runId);
    return run;
  }

  #append(run: State, text: string): void {
    run.buffer += text;
    let drop = run.buffer.length - RUN_BUFFER;
    if (drop <= 0) return;
    if (isLowSurrogate(run.buffer.charCodeAt(drop))) drop++;
    run.buffer = run.buffer.slice(drop);
    run.start += drop;
  }

  #finish(run: State, code?: number): void {
    if (!run.running) return;
    run.running = false;
    if (code !== undefined) run.exitCode = code;
    for (const resolve of run.exited.splice(0)) resolve();
    const finished = [...this.#runs.values()].filter((other) => !other.running);
    for (const old of finished.slice(0, -FINISHED_KEPT)) this.#runs.delete(old.id);
  }
}
