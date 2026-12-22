// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// Run inside the terminal: `node flood.mjs <MB per second, 0 for no limit> <total MB>`.

const [rate, total] = process.argv.slice(2).map(Number);
const line = `${"é✓漢 output line ".repeat(5)}\r\n`;
const chunk = line.repeat(Math.ceil(65536 / Buffer.byteLength(line)));
const size = Buffer.byteLength(chunk);
const goal = total * 1e6;
const start = Date.now();
let sent = 0;

// Each key is answered in the output stream, so the reply waits behind the flood as a real
// program's would. (The terminal driver's own echo drops and splits characters under load.)
process.stdin.setRawMode(true);
process.stdin.on("data", (keys) => {
  for (const _ of keys.toString()) process.stdout.write("~");
});

function pump() {
  while (sent < goal) {
    if (rate > 0 && sent >= ((Date.now() - start) / 1000) * rate * 1e6) return setTimeout(pump, 5);
    sent += size;
    if (!process.stdout.write(chunk)) return process.stdout.once("drain", pump);
    // A terminal write can be synchronous; without a turn of the loop no key would be read.
    if (rate === 0) return setImmediate(pump);
  }
  // Built from parts, so that typing this command does not already show the marker.
  process.stdout.write(`\r\n${["FLOOD", "END"].join("-")} ${sent}\r\n`, () => process.exit());
}
pump();
