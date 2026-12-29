// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// The editor's part of the Tend menu. The manifest declares the items; the view registers
// the commands behind them and runs the one the host names.

import { en } from "@srctool/tend-shared";

export interface MenuTarget {
  newFile(): void;
  save(): void;
  saveAll(): void;
  split(): void;
  goToLine(): void;
  commentLine(): void;
  goToDeclaration(): void;
  goToImplementation(): void;
  findUsages(): void;
  fileStructure(): void;
  typeHierarchy(): void;
  callHierarchy(): void;
  buildInfo(): void;
  askFarmhand(): void;
  back(): void;
  forward(): void;
}

/** `owner.area.verb`, as the host requires; the owner is the sprout's id. */
export const COMMANDS: Array<{ id: string; title: string; run: keyof MenuTarget }> = [
  { id: "srctool.tend.file.new", title: en.menu.newFile, run: "newFile" },
  { id: "srctool.tend.file.save", title: en.menu.save, run: "save" },
  { id: "srctool.tend.file.saveAll", title: en.menu.saveAll, run: "saveAll" },
  { id: "srctool.tend.editor.split", title: en.editor.split, run: "split" },
  { id: "srctool.tend.editor.goToLine", title: en.menu.goToLine, run: "goToLine" },
  { id: "srctool.tend.editor.commentLine", title: en.menu.commentLine, run: "commentLine" },
  {
    id: "srctool.tend.navigate.declaration",
    title: en.navigation.declaration,
    run: "goToDeclaration",
  },
  {
    id: "srctool.tend.navigate.implementation",
    title: en.navigation.implementation,
    run: "goToImplementation",
  },
  { id: "srctool.tend.navigate.usages", title: en.navigation.usages, run: "findUsages" },
  { id: "srctool.tend.navigate.structure", title: en.navigation.structure, run: "fileStructure" },
  { id: "srctool.tend.navigate.types", title: en.navigation.types, run: "typeHierarchy" },
  { id: "srctool.tend.navigate.calls", title: en.navigation.calls, run: "callHierarchy" },
  { id: "srctool.tend.lsp.buildInfo", title: en.navigation.buildInfo, run: "buildInfo" },
  { id: "srctool.tend.farmhand.ask", title: en.farmhand.ask, run: "askFarmhand" },
  { id: "srctool.tend.navigate.back", title: en.navigation.back, run: "back" },
  { id: "srctool.tend.navigate.forward", title: en.navigation.forward, run: "forward" },
];

export interface CommandClient {
  request(method: string, params?: unknown): Promise<unknown>;
  onNotification(method: string, handler: (params: unknown) => void): unknown;
  handle(method: string, handler: (params: unknown) => Promise<unknown>): unknown;
}

export function connectMenu(client: CommandClient, target: () => MenuTarget | undefined): void {
  const execute = (params: unknown) => {
    const { id } = params as { id: string };
    const command = COMMANDS.find((each) => each.id === id);
    // Another view's commands arrive here too.
    if (command) target()?.[command.run]();
  };
  client.onNotification("commands.execute", execute);
  client.handle("commands.execute", async (params) => {
    execute(params);
    return null;
  });
  for (const { id, title } of COMMANDS) {
    // Refused when a reloaded view registers again; the first registration still counts.
    client.request("commands.register", { id, title }).catch(() => {});
  }
}
