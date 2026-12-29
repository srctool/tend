# Changelog

## Unreleased
- Built against Croft 0.10.0, the first release that lists installed language extensions.
- Ask Farmhand about this (Tend menu, or right click in the editor): the file, lines and code go into Farmhand's prompt for you to send. It needs a Farmhand that takes them, which none does yet. Shift and right click give the system's menu.

## 0.2.0-m2.1
A pre-release of M2 for checking by hand. Nothing here has run in a real Croft window.

**Croft:** 0.9.0 is enough for the editor, the file tree and terminals. The language features need a Croft release newer than 0.9.0, one with `providers.extensions`.

In it:
- Swift and Objective-C in Xcode projects: Tend › Update Xcode Build Information builds the project so that references and usages work, and says when a build is needed.
- File structure (Mod+F12), type hierarchy (Ctrl+H) and call hierarchy (Ctrl+Alt+H).
- Go to declaration (Mod+B or Mod+click), implementations (Mod+Alt+B), usages (Alt+F7), and Back and Forward.
- For Dart, Swift and Objective-C: errors, completion, hover and Reformat Code (Alt+Mod+L), next and previous error (F2, Shift+F2), and the agent tool `tend_problems`. The new language part reads project files and runs `dart`, `sourcekit-lsp` and `xcodebuild`; in Croft install `tend-flutter` or `tend-swift` too, on a Croft newer than 0.9.0.
- A Terminals companion shows the panel's terminals beside other sprouts, and opens when an agent starts a run.
- Agent tabs are named after the chat, and what an agent runs with its own shell shows in a read-only tab (needs Farmhand).
- Settings for the font, its size, the tab size and the terminal's shell (Croft Settings › Tend). They apply without reopening.
- A terminal that does not start now says why. In a new project, trust the folder first: Croft Settings › Permissions.
- A file tree beside the editor: Croft 0.9.0 draws none. Arrow keys move, Enter or a double click opens, right click for Croft's file menu.

Not in it: Kotlin (waits on Croft, srctool/croft#306) and Ask Farmhand (not designed yet). Agent runs need a POSIX shell. A project reached through a symlink reports its Xcode build information as out of date.

Please check:
1. Install Croft, then `srctool.tend-0.2.0-m2.1.sprout` (drag it onto Croft) and open a project. In a new project, trust the folder: Croft Settings › Permissions.
2. Open, edit, split, find and replace, and save a file; change it outside Croft while it is open. Open a file of about 5 MB.
3. File tree: open files with the keys and the mouse; right click for Croft's menu.
4. Terminal: tabs, rename, close, much output; ask an agent to run a command with `tend_run`; with Farmhand, check the agent tab's name and the mirror tab.
5. Companion: the terminals should show beside another sprout and open when an agent starts a run.
6. Settings (Croft Settings › Tend): change font, size, tab size and shell.
7. With Graft, the git gutter should mark a change; with two worktrees, switch both ways by the pill, once with an unsaved edit.
8. On a Croft that has `providers.extensions`, install `tend-flutter`: in a Dart or Flutter project check errors, completion, hover, Reformat Code, F2, go to declaration, implementations, usages, Back and Forward, file structure, type and call hierarchy, and `tend_problems`.
9. The same with `tend-swift` in an Xcode project on macOS: run Tend › Update Xcode Build Information first, then check usages, also in a Flutter `ios/` folder.

## 0.1.0-m1.1
A pre-release of M1 for checking by hand, on Croft 0.9.0 or newer. Nothing here has run in a real Croft window yet.

In it:
- Editor: tabs, split, find and replace, go to line, IntelliJ editing keys, external changes, encodings, git gutter (needs Graft).
- Terminal: tabs, and agent runs through `tend_run`, `tend_output`, `tend_input` and `tend_stop`.
- Tend menu and New File.
- Worktree pill: lists the repository's worktrees and switches between them (Croft 0.9.0).

Not in it yet: the mirror tab, the Terminal companion, and font, tab size and shell settings. Agent runs need a POSIX shell. The git gutter shows unstaged changes of the saved file only.

Please check:
1. Install Croft 0.9.0 or newer, then the `.sprout` (drag it onto Croft) and open a project.
2. Open, edit and save a file; change it outside Croft while it is open, with and without unsaved edits.
3. Split the editor; find and replace; go to line; comment a line (`mod+/`); Save All (`mod+s`).
4. Open a file of about 5 MB.
5. Open terminal tabs, rename and close them, run something with much output.
6. Ask an agent to run a command with `tend_run`: Croft should ask first, the tab should appear and Stop should work.
7. With Graft installed, change a tracked file: the gutter should mark it.
8. Tend menu: New File, and each item.
9. In a repository with two worktrees, click the pill and pick the other one: Croft should ask once, then open it. The pill should name the worktree and its branch.
10. From the linked worktree, the pill should still list the others; switch back.
11. Switch away with an unsaved edit, then switch back: the edit should still be there, and neither folder's file should have changed.

## Unreleased before this
- M0: workspace, editor spike, terminal spike.
