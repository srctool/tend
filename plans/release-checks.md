# Hand checks on the release build

Wiki checks these on the GitHub release build. Nothing here has run in a real Croft window.
The same list goes into the release notes (the version's section of `CHANGELOG.md`).

1. Install Croft, then `srctool.tend-0.2.0-m2.1.sprout` (drag it onto Croft) and open a project. In a new project, trust the folder: Croft Settings › Permissions.
2. Open, edit, split, find and replace, and save a file; change it outside Croft while it is open. Open a file of about 5 MB.
3. File tree: open files with the keys and the mouse; right click for Croft's menu.
4. Terminal: tabs, rename, close, much output; ask an agent to run a command with `tend_run`; with Farmhand, check the agent tab's name and the mirror tab.
5. Companion: the terminals should show beside another sprout and open when an agent starts a run.
6. Settings (Croft Settings › Tend): change font, size, tab size and shell.
7. With Graft, the git gutter should mark a change; with two worktrees, switch both ways by the pill, once with an unsaved edit.
8. On a Croft that has `providers.extensions`, install `tend-flutter`: in a Dart or Flutter project check errors, completion, hover, Reformat Code, F2, go to declaration, implementations, usages, Back and Forward, file structure, type and call hierarchy, and `tend_problems`.
9. The same with `tend-swift` in an Xcode project on macOS: run Tend › Update Xcode Build Information first, then check usages, also in a Flutter `ios/` folder.
10. Ask Farmhand (not in v0.2.0-m2.1; needs a Farmhand that takes it): select code, ask from the right-click menu and from the Tend menu; the reference should land in Farmhand's prompt, unsent, and Farmhand should show beside Tend. Without Farmhand, a right click gives the system's menu.
