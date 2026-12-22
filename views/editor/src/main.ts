// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// M0 spike: no file opening yet (that is M1-1). The measurement script drives `tendSpike`.

import type { EditorView } from "@codemirror/view";

import { createEditor, type EditorOptions, setDark } from "./editor.js";

const parent = document.getElementById("editor") as HTMLElement;
let view: EditorView | undefined;

const spike = {
  open(doc: string, opts: EditorOptions): EditorView {
    view?.destroy();
    view = createEditor(parent, doc, opts);
    return view;
  },
  setDark(dark: boolean): void {
    if (view) setDark(view, dark);
  },
};

export type Spike = typeof spike;
(globalThis as unknown as { tendSpike: Spike }).tendSpike = spike;
