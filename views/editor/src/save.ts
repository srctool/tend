// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import { en } from "@srctool/tend-shared";

import { type DocumentStore, SaveConflict } from "./documents.js";
import { Unencodable } from "./encoding.js";

export const fileName = (uri: string) => decodeURIComponent(uri.slice(uri.lastIndexOf("/") + 1));

/** IntelliJ's ⌘S saves everything. Returns one message per file that wasn't saved. */
export async function saveAll(store: DocumentStore): Promise<string[]> {
  const uris = store.dirtyUris();
  const results = await Promise.allSettled(uris.map((uri) => store.save(uri)));
  return results.flatMap((result, i) => {
    if (result.status === "fulfilled") return [];
    const name = fileName(uris[i] as string);
    const { reason } = result;
    if (reason instanceof SaveConflict) return [en.editor.saveConflict(name)];
    if (reason instanceof Unencodable) return [en.editor.saveEncoding(name, reason.encoding)];
    return [en.editor.saveFailed(name)];
  });
}
