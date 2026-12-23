// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// NFR-3 on the built terminal view, with a real PTY behind the dev harness.

import { fileURLToPath } from "node:url";

import { startHarness } from "../harness/server.mjs";
import { browsers } from "./browsers.mjs";

const view = fileURLToPath(new URL("../../views/terminal/dist", import.meta.url));
const project = fileURLToPath(new URL(".", import.meta.url));
const harness = await startHarness({ view, project, shell: "/bin/sh" });
const node = JSON.stringify(process.execPath);

for (const { name, launch } of browsers) {
  const browser = await launch();
  for (const [label, rate, total] of [
    ["10 MB/s", 10, 50],
    ["no limit", 0, 100],
  ]) {
    const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(String(error).slice(0, 200)));
    await page.goto(harness.url);
    await page.waitForFunction(() => globalThis.tendSpike);
    await page.evaluate(() => {
      const { term } = globalThis.tendSpike;
      const write = term.write.bind(term);
      const m = { replaced: 0, maxGap: 0, echoes: [], sentAt: 0, end: 0 };
      globalThis.m = m;
      term.write = (data) => {
        if (data.includes("\ufffd")) m.replaced++;
        const echo = m.sentAt && data.includes("~");
        const end = data.includes("FLOOD-END");
        write(data, () => {
          if (echo && m.sentAt) {
            m.echoes.push(performance.now() - m.sentAt);
            m.sentAt = 0;
          }
          if (end) m.end = performance.now();
        });
      };
      let last = performance.now();
      setInterval(() => {
        const now = performance.now();
        if (m.start && !m.end) m.maxGap = Math.max(m.maxGap, now - last);
        last = now;
      }, 10);
    });
    await page.keyboard.type(`${node} flood.mjs ${rate} ${total}`);
    await page.evaluate(() => {
      globalThis.m.start = performance.now();
    });
    await page.keyboard.press("Enter");
    // Keys pressed while the flood runs; flood.mjs answers each with `~`.
    // `TEND_NO_KEYS=1` leaves typing out, to tell echo effects from broken decoding.
    for (let i = 0; i < (process.env.TEND_NO_KEYS ? 0 : 10); i++) {
      await page.waitForTimeout(250);
      const running = await page.evaluate(() => {
        const m = globalThis.m;
        if (m.end) return false;
        if (!m.sentAt) m.sentAt = performance.now();
        return true;
      });
      if (!running) break;
      await page.keyboard.type("k");
    }
    const finished = await page
      .waitForFunction(() => globalThis.m.end, undefined, { timeout: 90_000 })
      .then(() => true)
      .catch(() => false);
    const m = await page.evaluate(() => globalThis.m);
    const echoes = m.echoes.sort((a, b) => a - b);
    const round = (n) => Math.round(n * 10) / 10;
    console.log(
      JSON.stringify({
        browser: name,
        run: label,
        finished,
        seconds: finished ? round((m.end - m.start) / 1000) : null,
        mbPerSecond: finished ? round(total / ((m.end - m.start) / 1000)) : null,
        longestGapMs: round(m.maxGap),
        echoMs: echoes.length
          ? { median: round(echoes[echoes.length >> 1]), all: m.echoes.map(round) }
          : null,
        brokenCharacters: m.replaced,
        errors: errors.slice(0, 2),
      }),
    );
    await page.close();
  }
  await browser.close();
}
harness.close();
