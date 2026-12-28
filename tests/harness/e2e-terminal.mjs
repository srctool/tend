// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// The terminal panel over a real PTY, in WebKit (FR-7, FR-8).

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { webkit } from "playwright-core";

import { startHarness } from "./server.mjs";

const project = await realpath(await mkdtemp(join(tmpdir(), "tend-e2e-")));
const view = fileURLToPath(new URL("../../views/terminal/dist", import.meta.url));
const harness = await startHarness({ view, project });
const browser = await webkit.launch();
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));

const screen = () => page.locator(".screen:not([hidden]) .xterm-rows").innerText();
async function until(check) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await page.waitForTimeout(100);
  }
  assert.fail(`timed out: ${check}\n${await screen().catch(() => "")}`);
}
const run = async (line) => {
  await page.keyboard.type(line);
  await page.keyboard.press("Enter");
};
const tab = (name) => page.getByRole("tab", { name });

try {
  await page.goto(harness.url);
  await page.waitForFunction(() => globalThis.tendSpike);
  await run("pwd; echo one-$((40+2))");
  await until(async () => {
    const text = (await screen()).replaceAll("\n", "");
    return text.includes(project) && text.includes("one-42");
  });

  await page.getByRole("button", { name: "New Terminal", exact: true }).click();
  await until(async () => (await page.getByRole("tab").count()) === 2);
  await page.waitForTimeout(500);
  await run("echo two-$((40+3))");
  await until(async () => (await screen()).includes("two-43"));
  assert.ok(!(await screen()).includes("one-42"));

  await page.getByRole("tab").first().click();
  assert.ok((await screen()).includes("one-42"));
  assert.ok(!(await screen()).includes("two-43"));

  await page.getByRole("tab").first().dblclick();
  await page.getByRole("textbox", { name: "Name of the terminal" }).fill("server");
  await page.keyboard.press("Enter");
  await tab("server").waitFor();

  await run("exit 3");
  await tab(/server.*exited 3/).waitFor();

  await page.getByRole("button", { name: "Kill server" }).click();
  await page.getByRole("button", { name: /^Kill / }).click();
  await page.getByText("No terminals.").waitFor();

  // FR-9: an agent's run is a tab of its own, with its output, input and exit code.
  const call = async (tool, input) => (await harness.request("mcp.call", { tool, input })).output;
  const { runId, tab: named } = await call("run", {
    command: 'read line; echo "got $line"; false',
    name: "agent",
  });
  assert.equal(named, "agent");
  await tab("agent").waitFor();
  await call("input", { runId, text: "r\r" });
  await until(async () => (await call("output", { runId })).running === false);
  const done = await call("output", { runId });
  assert.match(done.text, /got r/);
  assert.equal(done.exitCode, 1);

  const sleeper = await call("run", { command: "sleep 60", name: "sleeper" });
  await call("stop", { runId: sleeper.runId });
  assert.equal((await call("output", { runId: sleeper.runId })).running, false);

  // FR-10: the bar marks an agent's tab, and its Stop ends the run.
  const waiting = await call("run", { command: "sleep 60", name: "served" });
  const bar = page.locator(".agent");
  assert.match(await bar.innerText(), /Started by an agent/);
  await bar.getByRole("button", { name: "Stop" }).click();
  await until(async () => (await call("output", { runId: waiting.runId })).running === false);
  await page.getByRole("button", { name: "New Terminal", exact: true }).click();
  await until(async () => (await bar.count()) === 0);

  // FR-11: what an agent ran itself has a read-only tab, named after the chat.
  const ran = (output) =>
    harness.notify("events.event", {
      topic: "srctool.farmhand.agent.command",
      payload: { agent: "claude", chat: { id: "c", title: "Fix login" }, command: "ls", output },
    });
  await ran("alpha\n");
  await tab("Fix login").waitFor();
  await tab("Fix login").click();
  await ran("alpha\nbeta\n");
  await until(async () => (await screen()).includes("beta"));
  assert.equal((await screen()).match(/alpha/g).length, 1);
  assert.match(await bar.innerText(), /Read only/);

  // FR-12, AC-4: a run asks for the companion, which shows the panel's terminals.
  assert.ok(harness.shown.includes("terminals"));
  const beside = await browser.newPage();
  beside.on("pageerror", (error) => errors.push(error.message));
  await beside.goto(`${harness.url}companion.html`);
  const there = () => beside.locator(".xterm-rows").innerText();
  const list = beside.getByRole("combobox");
  await list.waitFor();
  await list.selectOption({ label: "Fix login" });
  await until(async () => (await there()).includes("beta"));
  await page.getByRole("button", { name: "New Terminal", exact: true }).click();
  await until(
    async () => (await list.locator("option").count()) === (await page.getByRole("tab").count()),
  );
  const last = await list.locator("option").last().getAttribute("value");
  await list.selectOption(last);
  await beside.locator(".xterm-helper-textarea").focus();
  await beside.keyboard.type("echo from-$((40+4))\n");
  await until(async () => (await there()).includes("from-44"));

  assert.deepEqual(errors, []);
  console.log("terminal e2e: ok");
} finally {
  await browser.close();
  harness.close();
  await rm(project, { recursive: true, force: true });
}
