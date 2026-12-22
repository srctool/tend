# M0 results

Measured 2026-12-22 with `pnpm perf:editor` and `pnpm perf:terminal` on the author's Mac, headless WebKit 27.2 and Chrome 159. Headless frame times show main-thread work, not a display. Not measured: a real Croft window, Windows (WebView2), Linux, the 16 GB reference machine.

## Editor (M0-2)

| Check | Budget | WebKit | Chrome |
|---|---|---|---|
| Open 50,000 lines (NFR-1) | < 300 ms | 61 ms | 42 ms |
| Scroll, median frame | ≤ 16.7 ms | 17 ms (WebKit's timer has 1 ms steps) | 16.7 ms |
| Scroll, frames over 20 ms | ≤ 5 % | 1–2 % | 0 % |
| Key to next frame, 9,000 lines, median / p95 (NFR-2) | < 16 ms | 9–10 / 18 ms | 10–11 / 17–20 ms |
| Work per typed character | — | 1 ms | 0.6 ms |
| 200,000-character line opens | usable | 18 ms | 11 ms |

The p95 key-to-frame time includes waiting for the next 60 Hz frame; the editor's own work is about 1 ms.

## Terminal (M0-3), real PTY behind the dev harness

| Check | Budget | WebKit | Chrome |
|---|---|---|---|
| 10 MB/s for 50 MB: rate seen | ≥ 10 MB/s offered | 9.8 MB/s (keeps up) | 9.8 MB/s |
| Longest main-thread gap | < 100 ms | 36 ms | 25 ms |
| Key to reply during the flood, median / worst (NFR-3) | < 100 ms | 21 / 44 ms | 28 / 39 ms |
| Unlimited output: rate | — | 20.8 MB/s | 15.6 MB/s |
| Unlimited output: key to reply, median / worst | — | 179 / 321 ms | 534 / 557 ms |
| Broken multi-byte characters | 0 | 0 | 0 |

xterm.js's default renderer was enough; the WebGL addon was not added.

**Finding:** above the view's parse rate, output queues without bound because `terminal.data` has no flow control. Nothing freezes, but keys answer late, and xterm.js discards data past about 50 MB queued.

**Finding:** the terminal driver's own echo can split a multi-byte character under heavy output. That happens in any terminal and is not a decoding fault.

## Not covered

- Resize during heavy output (review focus 4).
- Theme change with a file open (review focus 5): `setDark` swaps the theme in place; no test drives it.
- Grammars: Dart, Kotlin, Swift and Objective-C use CodeMirror's stream parsers, not Lezer.
- M0-4, the language server probe: its own task.
