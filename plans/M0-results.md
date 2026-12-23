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
- M0-4, the language server probe: below.

## Language servers (M0-4)

`node tests/spikes/lsp/probe.mjs` (small fixtures), and `python3 tests/spikes/lsp/make-app.py <folder>` followed by the same probe for a real Gradle and Xcode project: a fresh `flutter create` app with Kotlin, Swift and Objective-C added, declaration and caller in separate files. Flutter 3.47.1, Dart 3.13.1, JetBrains Kotlin server ILS-271.4960.0 (from the VS Code extension), `sourcekit-lsp` from Xcode with Swift 6.4.2.

| Request | Dart (package) | Kotlin (Flutter `android/`) | Swift (Flutter `ios/`) | Objective-C (Flutter `ios/`) |
|---|---|---|---|---|
| definition | yes | yes | yes | yes |
| declaration | not offered | not offered | not offered | yes |
| references | yes | yes | yes | yes |
| implementation | yes | yes | yes | yes |
| document symbols | yes | yes | yes | yes |
| call hierarchy (incoming) | yes | yes | yes | yes |
| type hierarchy (subtypes) | yes | yes | yes | yes |

All four languages answer the navigation Tend needs, under these conditions:

- **Go to Declaration** uses `definition`; only Objective-C answers `declaration`.
- **Kotlin needs a Gradle project.** On a lone `.kt` file it finds only definitions and file symbols.
- **Xcode needs build information.** On the bare `ios/` folder, Swift and Objective-C find only definitions and file symbols. With a `compile_commands.json` made from an `xcodebuild` log (`tests/spikes/lsp/compile-commands.py`), everything works. No third-party tool was needed. M2-4 has to produce this and refresh it when files are added.
- **The index follows the path spelling of the build.** Opening `/private/tmp/…` after building as `/tmp/…` returned no Swift references, so Tend must not resolve symlinks differently from the build.
- **The Kotlin server is partly closed source.** Its repository says so, and the VS Code build is under the JetBrains Free Plugin License. Decided (Wiki, 2026-12-23): Tend downloads it on demand, after the user accepts its licence (M2-3).

Not tested: a large real app (indexing time and memory), completion, diagnostics, formatting, and rebuilding after edits.

