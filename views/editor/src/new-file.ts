// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// New File: a path from the project's root. An existing file is opened, never emptied.

/** Undefined when the path would leave the root. */
export function newFileUri(root: string, path: string): string | undefined {
  const base = `${root.replace(/\/+$/, "")}/`;
  const name = path.trim();
  if (!name || name.startsWith("/") || name.endsWith("/")) return undefined;
  const uri = new URL(name.split("/").map(encodeURIComponent).join("/"), base).href;
  return uri.startsWith(base) && !uri.endsWith("/") ? uri : undefined;
}

export interface FileClient {
  request(method: string, params?: unknown): Promise<unknown>;
}

export async function createFile(client: FileClient, uri: string): Promise<void> {
  try {
    await client.request("fs.stat", { uri });
  } catch {
    await client.request("fs.write", { uri, content: "", encoding: "utf8" });
  }
}
