// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

/** Every string a view shows (M1 plan, global constraints). */
export const en = {
  editor: {
    empty: "Open a file from the tree.",
    close: (name: string) => `Close ${name}`,
    unsaved: "unsaved",
    split: "Split Editor",
    discardTitle: "Unsaved changes",
    discardButton: "Discard",
    discard: (name: string) => `Discard the unsaved changes to ${name}?`,
    openFailed: (name: string) => `Couldn't open ${name}.`,
    saveFailed: (name: string) => `Couldn't save ${name}.`,
    saveConflict: (name: string) =>
      `${name} changed on disk since it was opened, so it wasn't saved.`,
  },
} as const;
