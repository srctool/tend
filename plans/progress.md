# Progress

- 2026-12-22 Vault notes updated with TD-5 to TD-10; M0 planned.

## Rulings

- Ruling: the harness in `tests/harness/` provides the PTY with `node-pty` — Croft's fake host has none — cost if wrong: the harness is thrown away; the view uses only the plugin API.
- Ruling: M0 gets a fourth task, the language server capability spike — TD-5 and TD-8 rest on it — cost if wrong: an hour of work moved.
- Ruling: task worktrees are cut from the local `milestone/m0` — there is no remote yet — cost if wrong: none once `origin` exists.
