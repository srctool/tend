# Ask Farmhand about this (FR-25): design draft

**Status: Proposed, waiting for Wiki's approval. Nothing is built.**
Sources: vault `projects/tend/` 01 (FR-25, US-12), 03 (Protocol: "the interface is not designed yet"), 04 (context menu and Tend menu); Croft's `providers` API (0.10.0).

## What the user sees

1. Select code (or put the cursor on a symbol) and pick **Ask Farmhand about this**: in the Tend menu, or by right-clicking in the editor.
2. Farmhand's prompt gets a reference to it: the file, the lines and the code.
3. The user types the question and sends it. **Nothing is sent to the agent by itself.**

Without Farmhand installed and on in the field, the item is not shown.

## Interface

Farmhand provides `srctool.farmhand/ask@1`; Tend lists it under `[interfaces] recommends`. Tend's sidecar calls it through `providers.call`; sprouts never call each other directly.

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

## Who does what

| Where | Work |
|---|---|
| Tend | the menu item, an editor context menu (there is none yet), a sidecar method that makes the call, `providers.available` to show or hide the item |
| Farmhand | declare `provides`, answer `providers.call`, put the reference into the current chat's prompt (a new chat if there is none) |
| Croft | nothing, if the check below passes |

The call goes through the sidecar, so it needs Tend's `lsp` part or a small part of its own: the editor alone has no sidecar (TD-1). **Pick:** the sidecar starts only when the item is used.

## To check before building

- Whether Farmhand can bring its companion on screen after a call from another sprout (`companions.show`). If not, Croft needs that, and until then Tend says "Added to Farmhand".
- Whether a sprout's view may call `providers.call` itself; then Tend needs no sidecar for this.

## Questions for Wiki

1. Add to the prompt and let you send it (**pick**), or send at once with a fixed question like "Explain this"?
2. Include the code itself (**pick**: the agent sees what you see, also when unsaved), or only the path and lines?
3. Right-click menu and Tend menu only (**pick**), or also a key? IntelliJ has no equivalent key.
