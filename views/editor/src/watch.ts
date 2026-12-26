// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// Hearing about changes on disk (FR-5): the folders of the open files are watched, not the
// whole project.

export interface WatchClient {
  request(method: "fs.watch", params: { uri: string }): Promise<{ watchId: string }>;
  request(method: "fs.unwatch", params: { watchId: string }): Promise<unknown>;
}

export const folderOf = (uri: string) => uri.slice(0, uri.lastIndexOf("/"));

export class Watches {
  readonly #client: WatchClient;
  readonly #watched = new Map<string, Promise<string | undefined>>();

  constructor(client: WatchClient) {
    this.#client = client;
  }

  /** Watches what `uris` need and nothing else. A folder that can't be watched is skipped. */
  follow(uris: Iterable<string>, started: () => void): void {
    const wanted = new Set([...uris].map(folderOf));
    for (const folder of wanted) {
      if (this.#watched.has(folder)) continue;
      this.#watched.set(
        folder,
        this.#client.request("fs.watch", { uri: folder }).then(
          ({ watchId }) => {
            // What changed between the read and the watch would otherwise go unheard.
            started();
            return watchId;
          },
          () => undefined,
        ),
      );
    }
    for (const [folder, watching] of this.#watched) {
      if (wanted.has(folder)) continue;
      this.#watched.delete(folder);
      void watching.then((watchId) => {
        if (watchId) void this.#client.request("fs.unwatch", { watchId }).catch(() => {});
      });
    }
  }
}
