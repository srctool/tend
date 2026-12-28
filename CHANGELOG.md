# Changelog

## Unreleased
- Swift and Objective-C in Xcode projects: Tend › Update Xcode Build Information builds the project so that references and usages work, and says when a build is needed.
- File structure (Mod+F12), type hierarchy (Ctrl+H) and call hierarchy (Ctrl+Alt+H).
- Go to declaration (Mod+B or Mod+click), implementations (Mod+Alt+B), usages (Alt+F7), and Back and Forward.
- For Dart, Swift and Objective-C: errors, completion, hover and Reformat Code (Alt+Mod+L), next and previous error (F2, Shift+F2), and the agent tool `tend_problems`. The new language part reads project files and runs `dart`, `sourcekit-lsp` and `xcodebuild`; in Croft install `tend-flutter` or `tend-swift` too, on a Croft newer than 0.9.0.
- A Terminals companion shows the panel's terminals beside other sprouts, and opens when an agent starts a run.
- Agent tabs are named after the chat, and what an agent runs with its own shell shows in a read-only tab (needs Farmhand).
- Settings for the font, its size, the tab size and the terminal's shell (Croft Settings › Tend). They apply without reopening.
- A terminal that does not start now says why. In a new project, trust the folder first: Croft Settings › Permissions.
- A file tree beside the editor: Croft 0.9.0 draws none. Arrow keys move, Enter or a double click opens, right click for Croft's file menu.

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
