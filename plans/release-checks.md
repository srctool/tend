# Hand checks on the release build

Wiki checks these on the GitHub release build. Nothing here has run in a real Croft window.
The same list goes into the release notes (the version's section of `CHANGELOG.md`).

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
