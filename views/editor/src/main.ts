// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import type { EditorView } from "@codemirror/view";
import { connectView, type Transport, windowTransport } from "@srctool/sprout";
import {
  applyTheme,
  en,
  isDark,
  readPrefs,
  type SettingsClient,
  withSetting,
} from "@srctool/tend-shared";

import { askFarmhand, farmhandAvailable } from "./ask.js";
import { DocumentStore, type FsClient } from "./documents.js";
import { createEditor, type EditorOptions, setDark } from "./editor.js";
import { BUILD_INFO, DIAGNOSTICS, Lsp } from "./lsp/client.js";
import { type CommandClient, connectMenu } from "./menu.js";
import { createFile, newFileUri } from "./new-file.js";
import { handleOpen } from "./opener.js";
import { type ScmClient, scmHunks } from "./scm.js";
import type { WatchClient } from "./watch.js";
import { type SavedWorkspace, Workspace } from "./workspace.js";
import { worktreePill } from "./worktree-pill.js";

// The dev harness sets `tendTransport`; inside Croft the view talks to its parent window.
const host = globalThis as unknown as { tendTransport?: Transport; tendSpike?: unknown };
const croft = connectView(host.tendTransport ?? windowTransport());
const root = document.getElementById("editor") as HTMLElement;

let workspace: Workspace | undefined;
const pill = worktreePill(
  document.getElementById("worktree") as HTMLButtonElement,
  croft as unknown as ScmClient,
  (message) => workspace?.report(message),
);
// The server of a file is the one for the project root it is in.
const lsp = new Lsp(
  (method, params) => croft.request("sidecar.call", { method, params: params as never }),
  async (uri) => {
    const { project } = await croft.request("projects.active");
    if (!project) return;
    const { roots } = await croft.request("projects.roots", { projectId: project.id });
    return roots.find((root) => uri.startsWith(`${root.replace(/\/+$/, "")}/`));
  },
  (message) => workspace?.report(message),
);
croft.onNotification("events.event", (params) => {
  const { topic, payload } = params as { topic: string; payload: unknown };
  if (topic === BUILD_INFO) workspace?.report((payload as { message: string }).message);
  if (topic !== DIAGNOSTICS) return;
  const { path, items } = payload as { path: string; items: unknown };
  workspace?.diagnostics(path, items);
});
for (const topic of [DIAGNOSTICS, BUILD_INFO]) {
  croft.request("events.subscribe", { topic }).catch(() => {});
}
// Known before a right click, which has to be answered at once.
let farmhand = false;
const findFarmhand = async () => {
  farmhand = await farmhandAvailable(croft);
};
// Turned on or off elsewhere while this view was out of sight.
window.addEventListener("focus", () => void findFarmhand());

async function ask(): Promise<void> {
  const editor = await ready;
  const reference = await editor.reference();
  if (!reference) return editor.report(en.farmhand.nothing);
  const answer = await askFarmhand(croft, reference);
  if (typeof answer === "object") return editor.report(en.farmhand.failed(answer.error));
  editor.report(en.farmhand[answer]);
}

let prefs = readPrefs(croft as unknown as SettingsClient);
const ready = croft.ready.then(async ({ theme }) => {
  applyTheme(document.documentElement, theme);
  const first = await prefs;
  workspace = new Workspace({
    root,
    store: new DocumentStore(croft as unknown as FsClient),
    dark: isDark(theme),
    lsp,
    farmhand: { available: () => farmhand, ask: () => void ask() },
    read: async (uri) => (await croft.request("fs.read", { uri, encoding: "utf8" })).content,
    client: croft as unknown as WatchClient,
    hunks: scmHunks(croft as unknown as ScmClient),
    openWith: (uri) => void croft.request("openers.open", { uri, target: "ask" }),
    confirmDiscard: async (name) => {
      const { confirmed } = await croft.request("ui.confirm", {
        title: en.editor.discardTitle,
        message: en.editor.discard(name),
        confirmLabel: en.editor.discardButton,
        destructive: true,
      });
      return confirmed;
    },
  });
  workspace.setPrefs(first);
  void pill.refresh();
  void findFarmhand();
  return workspace;
});

async function newFile(): Promise<void> {
  const { project } = await croft.request("projects.active");
  if (!project) return;
  const [first] = (await croft.request("projects.roots", { projectId: project.id })).roots;
  if (!first) return;
  const { value } = await croft.request("ui.input", { prompt: en.menu.newFilePrompt });
  if (value === null) return;
  const editor = await ready;
  const uri = newFileUri(first, value);
  if (!uri) return editor.report(en.menu.badPath);
  try {
    await createFile(croft as unknown as CommandClient, uri);
  } catch {
    return editor.report(en.editor.saveFailed(value));
  }
  await editor.open(uri);
}

connectMenu(croft as unknown as CommandClient, () => {
  const editor = workspace;
  return (
    editor && {
      newFile: () => void newFile(),
      save: () => void editor.saveActive(),
      saveAll: () => void editor.saveAll(),
      split: () => editor.splitEditor(),
      goToLine: () => editor.edit("goToLine"),
      commentLine: () => editor.edit("commentLine"),
      goToDeclaration: () => editor.navigate("goToDeclaration"),
      goToImplementation: () => editor.navigate("goToImplementation"),
      findUsages: () => editor.navigate("findUsages"),
      fileStructure: () => editor.navigate("fileStructure"),
      typeHierarchy: () => editor.navigate("typeHierarchy"),
      callHierarchy: () => editor.navigate("callHierarchy"),
      buildInfo: () => editor.buildInfo(),
      askFarmhand: () => void ask(),
      back: () => editor.navigate("back"),
      forward: () => editor.navigate("forward"),
    }
  );
});

croft.onNotification("fs.changed", (params) => {
  const { paths } = params as { paths: string[] };
  void workspace?.changedOnDisk(paths);
});
croft.onNotification("fs.rescan", () => void workspace?.changedOnDisk());
croft.onNotification("lifecycle.shown", () => void pill.refresh());
croft.onNotification("settings.changed", (params) => {
  const { key, value } = params as { key: string; value: unknown };
  prefs = prefs.then((current) => {
    const next = withSetting(current, key, value);
    workspace?.setPrefs(next);
    return next;
  });
});
croft.onNotification("theme.changed", (params) => {
  const { tokens } = params as { tokens: Record<string, string> };
  applyTheme(document.documentElement, tokens);
  workspace?.setDark(isDark(tokens));
});
croft.handle("openers.handle", async (params) => {
  const { uris } = params as { uris: string[] };
  return handleOpen(await ready, uris);
});
croft.handle("lifecycle.saveState", async () => ({
  state: (await ready).save() as unknown as Record<string, never>,
}));
croft.handle("lifecycle.restoreState", async (params) => {
  const { state } = params as { state: SavedWorkspace | null };
  if (state?.layout) await (await ready).restore(state);
  return null;
});

// The measurement script and the dev harness drive this; neither runs inside Croft.
let measured: EditorView | undefined;
const spike = {
  open(doc: string, opts: EditorOptions): EditorView {
    measured?.destroy();
    root.replaceChildren();
    measured = createEditor(root, doc, opts);
    return measured;
  },
  setDark(dark: boolean): void {
    if (measured) setDark(measured, dark);
  },
  openFile: async (uri: string) => (await ready).open(uri),
};

export type Spike = typeof spike;
host.tendSpike = spike;
