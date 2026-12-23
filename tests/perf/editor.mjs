// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// NFR-1 and NFR-2 on the built editor view. Headless browsers: frame times show main-thread
// work, not what a display does.

import { fileURLToPath } from "node:url";

import { generate } from "../fixtures/gen/large.mjs";
import { serve } from "../harness/static.mjs";
import { browsers } from "./browsers.mjs";

const root = fileURLToPath(new URL("../../views/editor/dist", import.meta.url));
const { server, url } = await serve(root);
const large = generate(50000);
const small = generate(9000);
const minified = `var data=[${"'abcdefgh',".repeat(20000)}];`;

for (const { name, launch } of browsers) {
  const browser = await launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(url);
  await page.waitForFunction(() => globalThis.tendSpike);

  const open = (doc, filename) =>
    page.evaluate(
      async ([doc, filename]) => {
        const start = performance.now();
        globalThis.view = globalThis.tendSpike.open(doc, { filename, dark: true });
        await new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
        return performance.now() - start;
      },
      [doc, filename],
    );

  const scroll = (step) =>
    page.evaluate(async (step) => {
      const el = globalThis.view.scrollDOM;
      el.scrollTop = 0;
      const frames = [];
      let last = await new Promise(requestAnimationFrame);
      for (let i = 0; i < 300; i++) {
        el.scrollTop += step;
        const now = await new Promise(requestAnimationFrame);
        frames.push(now - last);
        last = now;
      }
      frames.sort((a, b) => a - b);
      return {
        medianMs: frames[150],
        p95Ms: frames[285],
        worstMs: frames[299],
        over20ms: frames.filter((f) => f > 20).length / frames.length,
        reached: el.scrollTop,
      };
    }, step);

  const openMs = await open(large, "large.dart");
  const slow = await scroll(100);
  const fast = await scroll(2000);
  await page.evaluate(() => {
    globalThis.view.scrollDOM.scrollTop = globalThis.view.scrollDOM.scrollHeight;
  });
  const colored = await page.evaluate(async () => {
    await new Promise((r) => setTimeout(r, 500));
    return document.querySelectorAll(".cm-line span[class]").length;
  });

  await open(small, "small.dart");
  await page.evaluate(() => {
    globalThis.view.focus();
    globalThis.view.dispatch({ selection: { anchor: globalThis.view.state.doc.line(5).to } });
    globalThis.keys = [];
    addEventListener(
      "keydown",
      () => {
        const start = performance.now();
        // The task after the next frame starts is where that frame's work is done.
        requestAnimationFrame(() =>
          setTimeout(() => globalThis.keys.push(performance.now() - start)),
        );
      },
      true,
    );
  });
  for (let i = 0; i < 50; i++) {
    await page.keyboard.press("a");
    await page.waitForTimeout(30);
  }
  const keys = await page.evaluate(() => globalThis.keys.sort((a, b) => a - b));
  // How long typing itself takes, without the wait for the next frame.
  const work = await page.evaluate(() => {
    const times = [];
    for (let i = 0; i < 50; i++) {
      const start = performance.now();
      globalThis.view.dispatch(globalThis.view.state.replaceSelection("b"));
      globalThis.view.contentDOM.getBoundingClientRect();
      times.push(performance.now() - start);
    }
    return times.sort((a, b) => a - b);
  });

  const longLineMs = await open(minified, "min.dart");

  console.log(
    JSON.stringify(
      {
        browser: name,
        version: browser.version(),
        open50kMs: openMs,
        scrollSlow: slow,
        scrollFast: fast,
        coloredSpansAtEnd: colored,
        keyToFrameMs: { median: keys[25], p95: keys[47] },
        typingWorkMs: { median: work[25], p95: work[47] },
        longLineOpenMs: longLineMs,
        errors,
      },
      (_, v) => (typeof v === "number" ? Math.round(v * 100) / 100 : v),
    ),
  );
  await browser.close();
}
server.close();
