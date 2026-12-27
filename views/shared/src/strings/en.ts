// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

/** Every string a view shows (M1 plan, global constraints). */
export const en = {
  worktree: {
    placeholder: "Worktrees",
    current: "open now",
    noSwitch: "Couldn't switch from Tend. Open the worktree's folder in Croft.",
  },
  navigation: {
    declaration: "Declaration",
    implementation: "Implementations",
    usages: "Usages",
    back: "Back",
    forward: "Forward",
    close: "Close",
    none: (what: string) => `No ${what.toLowerCase()} found.`,
    found: (what: string, count: number) => `${what} (${count})`,
  },
  editor: {
    empty: "Open a file from the tree.",
    close: (name: string) => `Close ${name}`,
    unsaved: "unsaved",
    split: "Split Editor",
    goToLine: "Line[:column]",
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
  files: {
    title: "Project files",
    noProject: "No project is open.",
    noFolder: "This project has no folder.",
  },
  terminal: {
    newTerminal: "New Terminal",
    byAgent: (agent = "an agent") => `Started by ${agent}. You can type into it.`,
    mirrored: (agent: string) => `What ${agent} ran with its own shell. Read only.`,
    stop: "Stop",
    folder: "Folder for new terminals",
    none: "No terminals.",
    companion: "Terminal shown here",
    noRuns: "Runs started here or by Farmhand appear here.",
    kill: (name: string) => `Kill ${name}`,
    rename: "Name of the terminal",
    exited: (code?: number) => (code === undefined ? "exited" : `exited ${code}`),
    noProject: "No project is open.",
    noFolder: "This project has no folder.",
    failed: "The shell did not start.",
    permissions: "See Croft Settings › Permissions.",
  },
  licence: {
    title: (name: string) => `Download ${name}?`,
    accept: "Accept and Download",
    message: (name: string, version: string, licence: string) =>
      `Tend downloads ${name} ${version} only if you accept its licence. Read it first: ${licence}`,
  },
  kotlin: {
    noGradle: (name: string) =>
      `${name} isn't in a Gradle build, so only definitions and file symbols work.`,
  },
  menu: {
    newFile: "New File…",
    save: "Save",
    saveAll: "Save All",
    goToLine: "Go to Line…",
    commentLine: "Comment Line",
    newFilePrompt: "Path of the new file, from the project's folder",
    badPath: "That path isn't inside the project.",
  },
} as const;
