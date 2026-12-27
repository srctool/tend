// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import { moveLineDown, moveLineUp, redo, toggleBlockComment } from "@codemirror/commands";
import { type Extension, Prec, type StateCommand } from "@codemirror/state";
import { type Command, keymap } from "@codemirror/view";
import { type ActionId, KEYMAP, type NavigationId, type Platform } from "@srctool/tend-shared";

import { deleteLines, duplicate, lineComment } from "./lines.js";
import { find, goToLine, replace } from "./search.js";
import {
  addAllOccurrences,
  addNextOccurrence,
  extendSelection,
  selectionSteps,
  shrinkSelection,
} from "./selection.js";

/** These open a panel, so they need the view and not only its state. */
export const viewCommands = { find, replace, goToLine } satisfies Record<string, Command>;

/** `saveAll` is the workspace's: it saves files, not the text of one editor. */
export const commands: Record<
  Exclude<ActionId, "saveAll" | NavigationId | keyof typeof viewCommands>,
  StateCommand
> = {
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

const all = { ...commands, ...viewCommands };

/** Above CodeMirror's own bindings: several of these keys mean something else there. */
export function editorKeymap(on: Platform): Extension {
  return [
    selectionSteps,
    Prec.high(
      keymap.of(
        KEYMAP.flatMap((binding) => {
          // Saving and navigating are the workspace's.
          const run = (all as Record<string, Command | undefined>)[binding.id];
          return run ? [{ key: binding[on], run, preventDefault: true }] : [];
        }),
      ),
    ),
  ];
}
