// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import { moveLineDown, moveLineUp, redo, toggleBlockComment } from "@codemirror/commands";
import { type Extension, Prec, type StateCommand } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import { type ActionId, KEYMAP, type Platform } from "@srctool/tend-shared";

import { deleteLines, duplicate, lineComment } from "./lines.js";
import {
  addAllOccurrences,
  addNextOccurrence,
  extendSelection,
  selectionSteps,
  shrinkSelection,
} from "./selection.js";

/** `saveAll` is the workspace's: it saves files, not the text of one editor. */
export const commands: Record<Exclude<ActionId, "saveAll">, StateCommand> = {
  duplicate,
  deleteLine: deleteLines,
  lineComment,
  blockComment: toggleBlockComment,
  extendSelection,
  shrinkSelection,
  moveLineUp,
  moveLineDown,
  addNextOccurrence,
  addAllOccurrences,
  redo,
};

export const platform = (): Platform =>
  /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? "") ? "mac" : "other";

/** Above CodeMirror's own bindings: several of these keys mean something else there. */
export function editorKeymap(on: Platform): Extension {
  return [
    selectionSteps,
    Prec.high(
      keymap.of(
        KEYMAP.flatMap((binding) =>
          binding.id === "saveAll"
            ? []
            : [{ key: binding[on], run: commands[binding.id], preventDefault: true }],
        ),
      ),
    ),
  ];
}
