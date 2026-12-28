# Tend: instructions for coding agents

Tend is Croft's **code sprout**: an editor, terminals, git marks and code navigation for Dart, Kotlin, Swift and Objective-C first (1.0), then run and debug, and tests. Repository: `srctool/tend`, MPL-2.0, L5 (Croft ADR-49).

These instructions apply to every agent (Claude Code, Cursor, Copilot, …) and to people.

## 1. Design docs are the source of truth

The design is written **before** code, in the author's notes (the Obsidian vault "Software Engineer", `projects/tend/`). Until a mirror exists in this repository, **read the vault; never edit it**. If a note is missing or out of date, say so and stop.

Before any task, read:
1. `00 - Overview.md`: scope and Done-when.
2. `07 - Decisions.md`: Tend's ADRs (TD-n). **Accepted ones are binding.**
3. `06 - Roadmap.md`: what belongs to the current milestone and its numbered work items.
4. `01 - Requirements.md` (FR, NFR, AC ids), `02 - Architecture.md`, `03 - Protocol.md`, `04 - UI Specification.md`, `05 - Development.md`.
5. Croft's shared rules for every sprout: `projects/croft/04 - Sprout Development/` (Lifecycle, Repository Template, Conventions, Testing, CI and Release).

Rules:
- **Docs win over code.** If code disagrees with a note, the note is right unless you have found a real problem in it.
- **Gaps:** small ones become a *Ruling* in the ledger (§3); anything that changes the protocol, an ADR decision or the manifest's permissions: stop and ask.
- **Don't build ahead.** Only the current milestone's plan.

## 2. Architecture rules

| Rule | Source |
|---|---|
| Views never touch the OS; they go through the plugin API. No network in views | Croft ADR-18 |
| Editor is CodeMirror 6, themed from Camouflage's tokens and Atom One | Croft ADR-32 |
| `editor`, `terminal` and `git-gutter` need no sidecar; the Rust sidecar starts only for `lsp` (on by default from 1.0), `run-debug` or `tests` | TD-1 |
| Agent runs are normal terminal tabs, not a separate panel | TD-2 |
| Agent `act` tools ask first and work only inside the project root | NFR-5 |
| No VS Code extensions | Croft ADR-26 |
| No Rename refactoring | TD-7 |
| IntelliJ keymap, with IntelliJ's behaviour | TD-6 |

## 3. How work is executed

Croft's git model applies to every sprout; the wording follows Bloom's `AGENTS.md` §3.

1. **One plan per milestone** in `plans/<milestone>.md` (M0 first), from the Roadmap's work items: tasks, source notes, files, tests, *Done when*. A plan is reviewed before coding.
2. **One task at a time:** read its notes, write tests first where it makes sense, implement, run the checks (§5), update `plans/progress.md`, open the PR (6), clean up after the merge (7), then **stop and report** (what changed, real test output, rulings, the PR link, what's next).
3. **Ledger** `plans/progress.md`: one line per state change, plus `Ruling:` lines (`what — why — cost if wrong`).
4. **Worktrees:** every task runs in its **own git worktree** on its own branch, cut from the **milestone branch** (`milestone/m<n>`, see 8), **inside the repository** under `.worktree/` (git-ignored): `git worktree add -b <type>/<task-id>-<slug> .worktree/<task-id>-<slug> origin/milestone/m<n>`. Never outside the repository. Nothing is edited or committed in the main checkout, and nothing is committed directly to `milestone/*`, `develop` or `main`.
5. **Commits** on the task's branch: Conventional Commits, `git commit -s`, one per task unless asked otherwise.
6. **Pull requests:** when the task is done and the checks pass, push the branch and open a **pull request to the milestone branch**: what changed, real test output, rulings, `Closes #<issue>`. When CI is green it is **squash-merged** without asking (autopilot, Wiki 2026-12-22).
7. **Clean up after every merge:** remove the task's worktree (`git worktree remove <path>`), delete its local and remote branch, and fast-forward the local milestone branch (`git fetch`). The main checkout stays on `develop`. No merged worktree is left behind.
8. **Branches:** the milestone branch is where the work happens, `develop` is where it is tested, and `main` changes only when a release is published.
   - **`milestone/m<n>`**: cut from `develop` when the milestone starts. Task PRs are **squash-merged** into it. Don't stack a task branch on another unmerged task branch.
   - **`develop`**: the default branch. When a milestone is done, one PR merges `milestone/m<n>` into `develop` with a **merge commit**, then the milestone branch is deleted.
   - **`main`**: one PR merges `develop` into `main` with a **merge commit** when a release is published; the tag goes on that merge commit.
   - Milestone branches are merged into `develop`, and `main` is updated, only on the user's go-ahead.
9. **Roles:** Developers implement and test. Git and GitHub work (commit, push, PR, CI, conflicts, merge, board, cleanup) is done by the Project Manager session. Autopilot covers task PRs into `milestone/*` only: nothing goes into `develop` or `main`, and nothing is tagged or released, without the user's explicit go-ahead.

## 4. Testing rules

- Tests named after the requirement they cover (`FR-3 …`).
- No network in unit tests; temp directories for anything on disk.
- Recorded LSP sessions are scrubbed fixtures: no tokens or personal paths.

## 5. Commands

TypeScript and Rust (stable). Node 22.18 or newer, pnpm.

| Command | Does |
|---|---|
| `pnpm install` | install; builds `node-pty` for the dev harness |
| `pnpm build` | type-check and build every view |
| `pnpm test` | unit tests |
| `pnpm check` | everything CI runs: Biome, build, tests |
| `pnpm e2e:editor` | the editor in WebKit against real files (WebKit installed) |
| `pnpm e2e:terminal` | the terminal panel in WebKit over a real PTY |
| `pnpm format` | format with Biome |
| `cargo fmt --all --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`, `cargo deny check` | the Rust crates, as CI runs them |
| `pnpm perf:editor`, `pnpm perf:terminal` | M0 measurements in WebKit and Chrome (need both installed) |

## 6. Code conventions

- Every source file starts with `SPDX-License-Identifier: MPL-2.0` and `Copyright (C) <year> Tend contributors`.
- Dependencies: Apache-2.0, MIT, BSD, ISC, MPL-2.0 only; say why in the PR.
- Comments explain *why*.

## 7. Current state

| | |
|---|---|
| Milestone | **M2** (1.0): released as the pre-release v0.2.0-m2.1; its hand checks (`plans/release-checks.md`) are still to do |
| Next | what waits for 1.0: Kotlin (srctool/croft#306), Ask Farmhand, the hand checks |
