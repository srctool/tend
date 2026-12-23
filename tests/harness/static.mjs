// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// Dev only: serves one built view to a browser on this machine.

import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";

const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };

/** `inject` is put at the top of `<head>`, so it runs before the view's module. */
export async function serve(root, { inject = "" } = {}) {
  const server = createServer(async (request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    const file = normalize(join(root, path === "/" ? "index.html" : path));
    if (!file.startsWith(root + sep)) return response.writeHead(403).end();
    try {
      let body = await readFile(file);
      if (file.endsWith(".html")) body = body.toString().replace("<head>", `<head>${inject}`);
      response.writeHead(200, {
        "content-type": types[extname(file)] ?? "application/octet-stream",
      });
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, url: `http://127.0.0.1:${server.address().port}/` };
}
