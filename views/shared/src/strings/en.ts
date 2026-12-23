// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

/** Every string a view shows (M1 plan, global constraints). */
export const en = {
  editor: {
    empty: "Open a file from the tree.",
    close: (name: string) => `Close ${name}`,
    unsaved: "unsaved",
    split: "Split Editor",
    changes: { added: "Added", changed: "Changed", removed: "Removed" },
    discardTitle: "Unsaved changes",
    discardButton: "Discard",
    discard: (name: string) => `Discard the unsaved changes to ${name}?`,
    openFailed: (name: string) => `Couldn't open ${name}.`,
    saveFailed: (name: string) => `Couldn't save ${name}.`,
    notText: (name: string) => `${name} isn't a text file.`,
    openWith: "Open with…",
    saveEncoding: (name: string, encoding: string) =>
      `${name} has characters ${encoding} can't hold, so it wasn't saved.`,
    large: (name: string) => `${name} is over 5 MB: read-only, without highlighting.`,
    changed: (name: string) => `${name} changed on disk.`,
    deleted: (name: string) => `${name} was deleted on disk. Save to restore it.`,
    keepMine: "Keep mine",
    loadTheirs: "Load theirs",
    compare: "Compare",
    saveConflict: (name: string) =>
      `${name} changed on disk since it was opened, so it wasn't saved.`,
  },
} as const;
