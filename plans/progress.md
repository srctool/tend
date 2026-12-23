# Progress

- 2026-12-22 Vault notes updated with TD-5 to TD-10; M0 planned.
- 2026-12-22 M0-1, M0-2, M0-3 built in `.worktree/m0-setup-and-spikes`, uncommitted; results in `M0-results.md`.
- 2026-12-22 `srctool/tend`, board #14 and M0 issues created: #1 (parent), #2 M0-1, #3 M0-2, #4 M0-3, #5 M0-4.
- 2026-12-22 PR #6 (M0-1 to M0-3) squash-merged into `milestone/m0` as 4da1a00, CI green.
- 2026-12-22 M0-4 done: every navigation request answered in all four languages; results in `M0-results.md`. M1 planned in `M1.md`.
- 2026-12-22 PR #7 (M0-4) squash-merged into `milestone/m0` as 27b1886, CI green. M0 done.
- 2026-12-23 M2 planned in `M2.md` (1.0 is M1 then M2); issues for M1 and M2 on board #14 in Todo.
- 2026-12-23 `milestone/m1` cut from `develop`. M1-1 (#11) built: document store, tabs, split, save.
- 2026-12-23 M1-1 squash-merged as 917fe17 (PR #38). M1-2 (#12) built: Lezer and stream grammars, theme change in place.
- 2026-12-23 M1-4 (#13) built: encodings, line endings, binary refusal.
- 2026-12-23 M1-14 (#15) built: IntelliJ editing keys.
- 2026-12-23 M1-5 (#14) built: reload, conflict bar, deleted files.
- 2026-12-23 M1-3 (#16) built: find, replace, go to line, ⌥⇧click carets.
- 2026-12-23 M1-6 (#17) built: text opener, opens at a line.
- 2026-12-23 M1-7 (#18) built: terminal tabs, rename, kill, bounded queue.

## Rulings

- Ruling: the harness in `tests/harness/` provides the PTY with `node-pty` — Croft's fake host has none — cost if wrong: the harness is thrown away; the view uses only the plugin API.
- Ruling: M0 gets a fourth task, the language server capability spike — TD-5 and TD-8 rest on it — cost if wrong: an hour of work moved.
- Ruling: task worktrees are cut from the local `milestone/m0` — there is no remote yet — cost if wrong: none once `origin` exists.
- Ruling: M0-1 to M0-3 share one worktree — task branches may not be committed yet, so later tasks could not build on a merged scaffold — cost if wrong: one PR and one squash commit cover three issues.
- Ruling: Atom One colours under 4.5:1 are darkened or lightened — the contrast requirement wins — cost if wrong: eight colour values.
- Ruling: `playwright-core` is held at 1.65 — it matches the WebKit already installed, so nothing was downloaded — cost if wrong: bump and install.
- Ruling: the terminal shares one handler per notification and routes by terminal id — the plugin API client allows one — cost if wrong: small refactor in M1-7.
- Ruling: the SDK comes from Croft's v0.8.0 release tarball and `sprout.toml` asks `api = "^0.8"` — the newest release — cost if wrong: version bump.
- Ruling: Dart, Kotlin, Swift and Objective-C use CodeMirror's built-in (stream) highlighters in 1.0, changing FR-2 and TD-4 — Wiki agreed 2026-12-22; no official Lezer grammar exists — cost if wrong: swap the grammars later, in Tend and in Graft's diffs.
- Ruling: task PRs are squash-merged into the milestone branch on green CI without asking (autopilot) — Wiki, 2026-12-22 — cost if wrong: a revert on the milestone branch.
- Ruling: Tend downloads JetBrains' Kotlin server on demand, only after the user accepts its licence — Wiki, 2026-12-23; the server is partly closed source — cost if wrong: swap the server behind the same download step.
- Ruling: hand checks are done by Wiki on the GitHub release build, so no work waits for them — Wiki, 2026-12-23 — cost if wrong: a fault found later, at release.
- Ruling: the editor chrome is plain DOM with `--camo-*` colours, not Lit and Camouflage Web as `M1.md` names — a tab bar needs no framework yet — cost if wrong: rewrite `workspace.ts`'s tab bar.
- Ruling: `lifecycle.saveState` keeps the text of unsaved buffers, not only tabs and positions — a discarded view must lose nothing — cost if wrong: a large state for a large unsaved file.
- Ruling: a save is refused when size or modification time changed since the read, before M1-5 adds the conflict bar — never overwrite without asking — cost if wrong: a false refusal on a touched file.
- Ruling: every grammar is in the editor bundle, not loaded on demand (344 KB gzipped) — `languageFor` stays synchronous and the budgets still hold — cost if wrong: split with dynamic imports.
- Ruling: a file that is not valid UTF-8 and has no BOM is read as Latin-1, byte for byte — nothing is lost on save — cost if wrong: another 8-bit encoding shows the wrong letters until detection is added.
- Ruling: mixed line endings keep each `\r` as a character in the line — unchanged bytes must stay unchanged — cost if wrong: a visible mark at the end of some lines.
- Ruling: the 5 MB large-file mode of 04 - UI Specification is built with M1-4 (no task named it), without the loading progress — cost if wrong: a progress bar later.
- Ruling: Extend Selection steps through word, syntax node, bracket pair, lines and file — the four main languages have no syntax tree — cost if wrong: the steps differ a little from IntelliJ until M2.
- Ruling: find, replace and go to line join the key table with M1-3, reformat, quick documentation and error stepping with M2 — their actions do not exist yet — cost if wrong: none.
- Ruling: Compare shows the unsaved text against the disk's in place (`@codemirror/merge`), not side by side — one editor, no second buffer — cost if wrong: a split diff later.
- Ruling: a file that can no longer be read counts as deleted — the host gives one error for either — cost if wrong: a permission change reads as a deletion; the text is kept.
- Ruling: find and replace are CodeMirror's own panel, with its English labels, not strings from `en.ts` — it already has regex, case, whole word and keyboard use — cost if wrong: pass `EditorState.phrases` or write the bar.
- Ruling: a line reaches the opener as `?line=&column=` on the URI — Croft defines no form for it — cost if wrong: change `targetOf`.
- Ruling: the opener is `patterns = ["*"]`, `rank = -5` — below a specialised sprout's default, above Graft's views; Croft does not read openers yet (L2-5) — cost if wrong: edit `sprout.toml` when `sprout validate` covers it (M1-13).
- Ruling: terminals use the host's default shell until the Shell setting exists (M1-13) — cost if wrong: none; `terminal.open` takes `shell`.
- Ruling: a terminal that is not being drawn queues at most 1 MB and drops the oldest output — cost if wrong: raise `QUEUE_LIMIT`.
- Ruling: xterm.js screen-reader mode is always on (04 - Accessibility) — NFR-3 passes at 10 MB/s; under unlimited output in WebKit echo rises from 67 to 266 ms and the longest gap to 110 ms — cost if wrong: make it a setting (M1-13).
