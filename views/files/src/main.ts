// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// The side view: the project's files. A file opens through `openers.open`, so Croft picks the
// sprout for it, and Tend's text opener is the fallback (FR-6).

import { connectView, type Transport, windowTransport } from "@srctool/sprout";
import { applyTheme, en } from "@srctool/tend-shared";

import { Tree } from "./tree.js";

// The dev harness sets `tendTransport`; inside Croft the view talks to its parent window.
const host = globalThis as unknown as { tendTransport?: Transport; tendReady?: boolean };
const croft = connectView(host.tendTransport ?? windowTransport());
const root = document.getElementById("files") as HTMLElement;
root.setAttribute("aria-label", en.files.title);

let projectId = "";
const tree = new Tree(
  async (uri) => (await croft.request("fs.list", { uri: uri as never })).entries,
);

function render(): void {
  const rows = tree.rows().map((row, index) => {
    const line = document.createElement("div");
    line.className = "row";
    line.id = `row-${index}`;
    line.setAttribute("role", "treeitem");
    line.setAttribute("aria-level", String(row.depth + 1));
    line.setAttribute("aria-selected", String(row.uri === tree.selected));
    if (row.kind === "dir") line.setAttribute("aria-expanded", String(row.expanded));
    line.style.paddingLeft = `${8 + row.depth * 12}px`;
    const twist = line.appendChild(document.createElement("span"));
    twist.className = "twist";
    twist.setAttribute("aria-hidden", "true");
    twist.textContent = row.kind === "dir" ? (row.expanded ? "▾" : "▸") : "";
    line.appendChild(document.createElement("span")).textContent = row.name;
    line.addEventListener("click", () => {
      select(row.uri);
      if (row.kind === "dir") void tree.toggle(row.uri).then(render);
    });
    line.addEventListener("dblclick", () => {
      if (row.kind !== "dir") open(row.uri);
    });
    line.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      select(row.uri);
      const at = { x: event.clientX, y: event.clientY };
      croft.request("ui.resourceMenu", { at, items: [], uris: [row.uri as never] }).catch(() => {});
    });
    return line;
  });
  root.replaceChildren(...rows);
  const active = root.querySelector('[aria-selected="true"]');
  if (active) root.setAttribute("aria-activedescendant", active.id);
  else root.removeAttribute("aria-activedescendant");
}

/** The selection is the project's, shared with other sprouts (ADR-71). */
function share(uri: string): void {
  croft
    .request("projects.setSelection", { selection: { projectId, uris: [uri as never] } })
    .catch(() => {});
}

function select(uri: string): void {
  tree.selected = uri;
  share(uri);
  root.focus();
  render();
}

function open(uri: string): void {
  croft.request("openers.open", { uri: uri as never }).catch(() => {});
}

root.addEventListener("keydown", (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (
    !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "Enter"].includes(event.key)
  )
    return;
  event.preventDefault();
  const before = tree.selected;
  void tree.key(event.key).then((file) => {
    if (tree.selected && tree.selected !== before) share(tree.selected);
    if (file) open(file);
    render();
    root.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  });
});

let saved: string[] = [];
const ready = croft.ready.then(async ({ theme }) => {
  applyTheme(document.documentElement, theme);
  const { project } = await croft.request("projects.active");
  if (!project) return void root.append(en.files.noProject);
  projectId = project.id;
  const [first] = (await croft.request("projects.roots", { projectId })).roots;
  if (!first) return void root.append(en.files.noFolder);
  await tree.open(first, saved);
  render();
  // Without the watch the tree still refreshes whenever the sprout is shown again.
  croft.request("fs.watch", { uri: first, recursive: true }).catch(() => {});
  host.tendReady = true;
});

croft.onNotification("fs.changed", (params) => {
  const { paths } = params as { paths: string[] };
  void tree.changed(paths).then(render);
});
const refresh = () => void tree.refresh().then(render);
croft.onNotification("fs.rescan", refresh);
croft.onNotification("lifecycle.shown", refresh);
croft.onNotification("theme.changed", (params) => {
  applyTheme(document.documentElement, (params as { tokens: Record<string, string> }).tokens);
});
croft.handle("lifecycle.saveState", async () => ({ state: { expanded: tree.expanded() } }));
croft.handle("lifecycle.restoreState", async (params) => {
  const { state } = params as { state: { expanded?: string[] } | null };
  saved = state?.expanded ?? [];
  await ready;
  for (const uri of [...saved].sort((a, b) => a.length - b.length)) {
    if (!tree.expanded().includes(uri)) await tree.toggle(uri);
  }
  render();
  return null;
});
