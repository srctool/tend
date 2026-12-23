// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { test } from "node:test";

import { FINISHED_KEPT, RUN_BUFFER, type RunEvents, RunNotFound, Runs } from "./runs.js";

function fakes() {
  const processes: Array<RunEvents & { typed: string[] }> = [];
  const runs = new Runs(async (_command, _opts, events) => {
    const typed: string[] = [];
    processes.push({ ...events, typed });
    return {
      write: async (text) => void typed.push(text),
      stop: async () => events.exit(130),
    };
  });
  return { runs, processes };
}

const at = { cwd: "file:///p" };

test("FR-9 offsets survive the ring wrapping", async () => {
  const { runs, processes } = fakes();
  const { id } = await runs.start("yes", at);
  processes[0]?.data("a".repeat(RUN_BUFFER));
  const first = runs.read(id);
  assert.equal(first.offset, RUN_BUFFER);
  processes[0]?.data("bcd");
  assert.deepEqual(runs.read(id, first.offset), {
    text: "bcd",
    offset: RUN_BUFFER + 3,
    running: true,
  });
  assert.equal(runs.read(id).text.length, RUN_BUFFER);
  // Older than what is kept: everything there is, never a shifted slice.
  assert.ok(runs.read(id, 1).text.endsWith("abcd"));
});

test("FR-9 a dropped character is never cut in half", async () => {
  const { runs, processes } = fakes();
  const { id } = await runs.start("x", at);
  processes[0]?.data(`😀${"a".repeat(RUN_BUFFER - 1)}`);
  assert.equal(runs.read(id).text[0], "a");
  assert.equal(runs.read(id).offset, RUN_BUFFER + 1);
});

test("FR-9 tail, input, stop and exit code", async () => {
  const { runs, processes } = fakes();
  const { id, name } = await runs.start("flutter run", at);
  assert.equal(name, "flutter run");
  processes[0]?.data("1\n2\n3\n");
  assert.equal(runs.read(id, 0, 2).text, "2\n3\n");
  assert.equal(runs.read(id, 0, 0).text, "");
  await runs.input(id, "r");
  assert.deepEqual(processes[0]?.typed, ["r"]);
  assert.deepEqual(await runs.stop(id), { exitCode: 130 });
  assert.equal(runs.read(id).running, false);
  await runs.input(id, "r");
  assert.deepEqual(processes[0]?.typed, ["r"]);
});

test("FR-9 two runs never cross, and an unknown one is not found", async () => {
  const { runs, processes } = fakes();
  const a = await runs.start("a", at);
  const b = await runs.start("b", { ...at, name: "B" });
  processes[1]?.data("from b");
  processes[0]?.data("from a");
  assert.equal(runs.read(a.id).text, "from a");
  assert.equal(runs.read(b.id).text, "from b");
  assert.throws(
    () => runs.read("run99"),
    (error) => error instanceof RunNotFound && error.data.code === "tend-run-notFound",
  );
});

test("FR-9 only the latest finished runs are kept", async () => {
  const { runs, processes } = fakes();
  const running = await runs.start("serve", at);
  for (let i = 0; i <= FINISHED_KEPT; i++) {
    await runs.start("true", at);
    processes.at(-1)?.exit(0);
  }
  assert.throws(() => runs.read("run2"), RunNotFound);
  assert.equal(runs.read("run3").exitCode, 0);
  assert.equal(runs.read(running.id).running, true);
});
