// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// The agent's run tools (FR-9), as 03 - Protocol has them. The host asks the user before an
// `act` tool runs; here the input is checked and the folder is held inside the project (NFR-5).

import { type McpCaller, RpcError } from "@srctool/sprout";
import { RunNotFound, type Runs } from "@srctool/tend-shared";

export const OUTSIDE_PROJECT = -32010;
const INVALID_PARAMS = -32602;

const outside = () =>
  new RpcError(OUTSIDE_PROJECT, "cwd is outside the project", { code: "tend-run-outsideProject" });

/** The folder to run in: a URI, or a path under the first root. */
export function folderFor(roots: readonly string[], cwd?: string): string {
  const [first] = roots;
  if (!first) throw new RpcError(-32002, "no project folder is open");
  if (cwd === undefined || cwd === "" || cwd === ".") return first;
  const isUri = /^[a-z][a-z0-9+.-]+:\/\//i.test(cwd);
  if (!isUri && /^([/\\]|[a-z]:)/i.test(cwd)) throw outside();
  const base = (root: string) => `${root.replace(/\/+$/, "")}/`;
  // `URL` resolves `.` and `..`, written out or percent-encoded, before the check.
  const target = isUri
    ? new URL(cwd).href
    : new URL(cwd.split("/").map(encodeURIComponent).join("/"), base(first)).href;
  if (!roots.some((root) => `${target}/`.startsWith(base(root)))) throw outside();
  return target.replace(/\/+$/, "");
}

function text(input: Record<string, unknown>, name: string): string {
  const value = input[name];
  if (typeof value !== "string" || value === "") {
    throw new RpcError(INVALID_PARAMS, `${name} is needed`);
  }
  return value;
}

function count(input: Record<string, unknown>, name: string): number | undefined {
  const value = input[name];
  if (value === undefined) return undefined;
  if (!Number.isInteger(value) || (value as number) < 0) {
    throw new RpcError(INVALID_PARAMS, `${name} is a whole number`);
  }
  return value as number;
}

export interface ToolContext {
  runs: Runs;
  roots(): Promise<readonly string[]>;
  /** The language servers' diagnostics, from the sidecar (FR-18). */
  problems(path?: string): Promise<unknown>;
}

export function runTools({ runs, roots, problems }: ToolContext) {
  type Tool = (input: Record<string, unknown>, caller?: McpCaller) => Promise<unknown>;
  const tools: Record<string, Tool> = {
    async run(input, caller) {
      const command = text(input, "command");
      const cwd = input.cwd === undefined ? undefined : text(input, "cwd");
      const env = (input.env ?? {}) as Record<string, unknown>;
      for (const [key, value] of Object.entries(env)) {
        if (!/^[A-Za-z_]\w*$/.test(key) || typeof value !== "string") {
          throw new RpcError(INVALID_PARAMS, "env holds names and strings");
        }
      }
      const run = await runs.start(command, {
        cwd: folderFor(await roots(), cwd),
        env: env as Record<string, string>,
        // FR-10: a tab is named after the chat that asked, unless the agent named it.
        ...(typeof input.name === "string" && input.name
          ? { name: input.name }
          : caller?.chat?.title
            ? { name: caller.chat.title }
            : {}),
        ...(caller ? { by: caller.agent } : {}),
      });
      return { runId: run.id, tab: run.name };
    },
    async problems(input) {
      return problems(input.path === undefined ? undefined : text(input, "path"));
    },
    async output(input) {
      return runs.read(text(input, "runId"), count(input, "since"), count(input, "tail"));
    },
    async input(input) {
      await runs.input(text(input, "runId"), text(input, "text"));
      return {};
    },
    async stop(input) {
      return runs.stop(text(input, "runId"));
    },
  };

  return async (tool: string, input: unknown, caller?: McpCaller): Promise<unknown> => {
    const run = Object.hasOwn(tools, tool) ? tools[tool] : undefined;
    if (!run) throw new RpcError(-32601, `no tool ${tool}`);
    try {
      return await run((input ?? {}) as Record<string, unknown>, caller);
    } catch (error) {
      if (error instanceof RunNotFound) throw new RpcError(error.code, error.message, error.data);
      throw error;
    }
  };
}

const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

/**
 * What is typed into the new terminal, since `terminal.open` takes no command. The shell
 * reads the whole line first, so `exit` is never taken as the program's input, and passes
 * the program's exit code on. POSIX shells.
 */
export function commandLine(command: string, env: Record<string, string> = {}): string {
  const set = Object.entries(env).map(([key, value]) => `export ${key}=${quote(value)}; `);
  const line = command.trimEnd().replace(/;+$/, "");
  return `${set.join("")}${line}${/(^|[^&])&$/.test(line) ? "" : ";"} exit\r`;
}
