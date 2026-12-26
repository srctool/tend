// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  connectTerminals,
  QUEUE_LIMIT,
  type TerminalClient,
  type TerminalLike,
} from "./session.js";

function fakes() {
  const calls: Array<[string, unknown]> = [];
  const handlers = new Map<string, (params: unknown) => void>();
  let answerOpen: (result: unknown) => void = () => {};
  const client: TerminalClient = {
    request: (method, params) => {
      calls.push([method, params]);
      if (method !== "terminal.open") return Promise.resolve(null);
      return new Promise((resolve) => {
        answerOpen = resolve;
      });
    },
    onNotification: (method, handler) => {
      handlers.set(method, handler);
    },
  };
  const writes: string[] = [];
  let type: (data: string) => void = () => {};
  const term: TerminalLike = {
    cols: 80,
    rows: 24,
    write: (data) => {
      writes.push(data);
    },
    onData: (listener) => {
      type = listener;
      return { dispose: () => {} };
    },
  };
  const frames: Array<() => void> = [];
  const hub = connectTerminals(client, (flush) => frames.push(flush));
  return {
    calls,
    writes,
    term,
    hub,
    frame: () => {
      for (const flush of frames.splice(0)) flush();
    },
    type: (data: string) => type(data),
    opened: (terminalId = "t1") => answerOpen({ terminalId }),
    emit: (method: string, params: unknown) => handlers.get(method)?.(params),
  };
}

test("FR-7 opens in a folder, sizes the PTY, writes keys and resizes", async () => {
  const f = fakes();
  const pending = f.hub.open(f.term, "file:///project");
  f.opened();
  const session = await pending;
  f.type("ls\r");
  session.resize(100, 30);
  session.dispose();
  assert.deepEqual(f.calls, [
    ["terminal.open", { cwd: "file:///project" }],
    ["terminal.resize", { terminalId: "t1", cols: 80, rows: 24 }],
    ["terminal.write", { terminalId: "t1", data: "ls\r" }],
    ["terminal.resize", { terminalId: "t1", cols: 100, rows: 30 }],
    ["terminal.close", { terminalId: "t1" }],
  ]);
});

test("NFR-3 many chunks in one frame become one write", async () => {
  const f = fakes();
  const pending = f.hub.open(f.term, "file:///project");
  f.opened();
  await pending;
  for (const data of ["a", "b", "c"]) f.emit("terminal.data", { terminalId: "t1", data });
  assert.deepEqual(f.writes, []);
  f.frame();
  assert.deepEqual(f.writes, ["abc"]);
});

test("FR-7 output sent before the open reply is not lost", async () => {
  const f = fakes();
  const pending = f.hub.open(f.term, "file:///project");
  f.emit("terminal.data", { terminalId: "t1", data: "$ " });
  f.opened();
  await pending;
  f.frame();
  assert.deepEqual(f.writes, ["$ "]);
});

test("FR-7 exit flushes pending output, then shows the code", async () => {
  const f = fakes();
  const pending = f.hub.open(f.term, "file:///project");
  f.opened();
  await pending;
  f.emit("terminal.data", { terminalId: "t1", data: "bye" });
  f.emit("terminal.exit", { terminalId: "t1", code: 3 });
  assert.deepEqual(f.writes, ["bye", "\r\n[process exited with code 3]\r\n"]);
  f.frame();
  assert.equal(f.writes.length, 2);
});

test("FR-7 several terminals do not cross", async () => {
  const f = fakes();
  const other: string[] = [];
  const first = f.hub.open(f.term, "file:///a");
  f.opened("t1");
  await first;
  const exits: unknown[] = [];
  const second = f.hub.open(
    { ...f.term, write: (data) => void other.push(data) },
    "file:///b",
    (code) => exits.push(code),
  );
  f.opened("t2");
  await second;
  f.emit("terminal.data", { terminalId: "t2", data: "two" });
  f.emit("terminal.data", { terminalId: "t1", data: "one" });
  f.frame();
  f.emit("terminal.exit", { terminalId: "t2", code: 1 });
  assert.deepEqual(f.writes, ["one"]);
  assert.equal(other[0], "two");
  assert.deepEqual(exits, [1]);
});

test("FR-7 output that is not drawn stays bounded", async () => {
  const f = fakes();
  const pending = f.hub.open(f.term, "file:///project");
  f.opened();
  await pending;
  const chunk = "x".repeat(QUEUE_LIMIT / 4);
  for (let i = 0; i < 20; i++) f.emit("terminal.data", { terminalId: "t1", data: chunk });
  f.emit("terminal.data", { terminalId: "t1", data: "end" });
  f.frame();
  assert.ok((f.writes[0]?.length ?? 0) <= QUEUE_LIMIT);
  assert.ok(f.writes[0]?.endsWith("end"));
});

test("FR-9 a run hears all its output, also from before the open reply", async () => {
  const f = fakes();
  const heard: string[] = [];
  const pending = f.hub.open(f.term, "file:///project", undefined, (data) => heard.push(data));
  f.emit("terminal.data", { terminalId: "t1", data: "a" });
  f.opened();
  await pending;
  f.emit("terminal.data", { terminalId: "t1", data: "b" });
  assert.deepEqual(heard, ["a", "b"]);
});
