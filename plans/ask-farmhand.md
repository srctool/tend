# Ask Farmhand about this (FR-25): design draft

**Status: approved as drafted (Wiki, 2026-12-29). Tend's side is built; Farmhand's is not.**
Sources: vault `projects/tend/` 01 (FR-25, US-12), 03 (Protocol: "the interface is not designed yet"), 04 (context menu and Tend menu); Croft's `providers` API (0.10.0).

## What the user sees

1. Select code (or put the cursor on a symbol) and pick **Ask Farmhand about this**: in the Tend menu, or by right-clicking in the editor.
2. Farmhand's prompt gets a reference to it: the file, the lines and the code.
3. The user types the question and sends it. **Nothing is sent to the agent by itself.**

Without Farmhand installed and on in the field, the right-click menu is the system's own. Croft can't hide a menu item, so the one in the Tend menu stays and says what is missing. Shift and a right click always give the system's menu (cut, copy, paste).

## Interface

Farmhand provides `srctool.farmhand/ask@1`; Tend lists it under `[interfaces] recommends`. Tend's editor view calls it through `providers.call`; sprouts never call each other directly. No sidecar is needed.

Method `attach`:

```json
{
  "root": "croft://local/p1",
  "path": "lib/main.dart",
  "startLine": 12,
  "endLine": 20,
  "languageId": "dart",
  "text": "…",
  "symbol": "Greeting.text",
  "unsaved": false
}
```

- Lines count from 1, both ends included. `path` is relative to `root`.
- `text` is the selection, or the whole declaration at the cursor when nothing is selected (from the language server; without one, the line). At most 8 KB, cut at a line end; `endLine` says where it was cut.
- `symbol` only when the language server names one. `unsaved` is true when the text differs from the file on disk.
- Answer: `{}`. An error carries a message Tend shows in its status line.

## What Farmhand has to build

1. In `sprout.toml`: `[interfaces] provides = ["srctool.farmhand/ask@1"]`, and an `api` range that includes the Croft it runs on (`^0.8` on `milestone/m3` does not include 0.10).
2. In its **sidecar** (Croft delivers the call there, never to a view), answer the request `providers.call` with params `{ "interface": "srctool.farmhand/ask@1", "method": "attach", "params": {…} }`. Another `method` is `-32601`.
3. `attach` params: `root` (string, the project root's `croft://` URI), `path` (string, under `root`, `/` separators, not percent-encoded), `startLine`, `endLine` (from 1, both included), `text` (string, at most 8 KB, may be empty on an empty line), `unsaved` (bool), and, only when known, `languageId` (`dart`, `kotlin`, `swift`, `objective-c`, `objective-cpp`) and `symbol` (dotted, `Greeting.text`).
4. Add the reference to the prompt of the current chat (a new chat if there is none, in the project of `root`). Never send it: the user does.
5. Answer `{}` within Croft's call timeout. A JSON-RPC error's `message` is shown in Tend's status line.
6. After adding it, call `companions.show { viewId: "chat" }` so Farmhand is on screen. Declaring the interface makes an integration with Tend (on by default, ADR-53), which is what lets the companion show beside Tend; it also lets it open by itself there.

Croft needs nothing new.

## Not checked

Read in Croft 0.10.1's code, not tried in a Croft window: that the call from Tend's view reaches Farmhand, and that Farmhand's companion then shows beside Tend.
