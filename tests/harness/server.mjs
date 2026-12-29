// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// Dev only. Stands in for the parts of Croft the views need: files, and a real PTY,
// which Croft's fake host does not have. It runs a shell for whoever holds the token, so
// it listens on this machine only and checks the page's origin.

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, realpathSync, watch } from "node:fs";
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { RpcError, RpcPeer } from "@srctool/sprout";
import pty from "node-pty";
import { WebSocketServer } from "ws";

import { serve } from "./static.mjs";

// node-pty's macOS prebuild can arrive without the helper's execute bit.
const helper = join(
  dirname(createRequire(import.meta.url).resolve("node-pty/package.json")),
  "prebuilds",
  `${process.platform}-${process.arch}`,
  "spawn-helper",
);
if (existsSync(helper)) chmodSync(helper, 0o755);

const client = (token) => `<script>
  const socket = new WebSocket("ws://" + location.host + "/", "${token}");
  // Both ways are queued: the host speaks before the view's module has loaded.
  const queue = [], early = [], listeners = [];
  socket.onopen = () => { for (const m of queue.splice(0)) socket.send(m); };
  socket.onmessage = (e) => { const m = JSON.parse(e.data); if (listeners.length === 0) early.push(m); for (const l of listeners) l(m); };
  window.tendTransport = {
    send: (m) => socket.readyState === 1 ? socket.send(JSON.stringify(m)) : queue.push(JSON.stringify(m)),
    // Replayed later: the view registers its handlers right after it starts listening.
    onMessage: (l) => { listeners.push(l); setTimeout(() => { for (const m of early.splice(0)) l(m); }); },
    onClose: (l) => socket.addEventListener("close", l),
    close: () => socket.close(),
  };
</script>`;

/** The sprout's sidecar as a child process, framed like LSP, with the host methods it asks for. */
function startSidecar([command, ...args], publish) {
  const child = spawn(command, args, { stdio: ["pipe", "pipe", "inherit"] });
  let held = Buffer.alloc(0);
  const peer = new RpcPeer({
    send: (message) => {
      const body = Buffer.from(JSON.stringify(message));
      child.stdin.write(`Content-Length: ${body.length}\r\n\r\n`);
      child.stdin.write(body);
    },
    onMessage: (listener) =>
      child.stdout.on("data", (chunk) => {
        held = Buffer.concat([held, chunk]);
        for (let end = held.indexOf("\r\n\r\n"); end >= 0; end = held.indexOf("\r\n\r\n")) {
          const length = Number(/Content-Length: (\d+)/i.exec(held.subarray(0, end))[1]);
          if (held.length < end + 4 + length) return;
          listener(JSON.parse(held.subarray(end + 4, end + 4 + length)));
          held = held.subarray(end + 4 + length);
        }
      }),
    onClose: (listener) => child.on("close", listener),
    close: () => child.kill(),
  });
  peer.handle("fs.localPath", ({ uri }) => ({ path: fileURLToPath(uri) }));
  peer.handle("events.publish", ({ topic, payload }) => {
    publish("events.event", { topic, payload });
    return null;
  });
  return { peer, close: () => child.kill() };
}

export async function startHarness({
  view,
  project,
  shell = process.env.SHELL ?? "/bin/sh",
  sidecar: command,
}) {
  const attached = [];
  const root = realpathSync(project);
  const token = randomBytes(24).toString("hex");
  const { server, url } = await serve(view, { inject: client(token) });
  const origin = url.slice(0, -1);
  const sockets = new WebSocketServer({
    server,
    handleProtocols: () => token,
    verifyClient: ({ req }) =>
      req.headers.origin === origin && req.headers["sec-websocket-protocol"] === token,
  });

  let latest;
  const opened = [];
  // One sprout, several views: what the host tells the sprout reaches all of them.
  const peers = new Set();
  const terminals = new Map();
  const shown = [];
  let next = 1;
  const broadcast = (method, params) => {
    for (const each of peers) each.notify(method, params);
  };
  const sidecar = command && startSidecar(command, broadcast);
  sockets.on("connection", (socket) => {
    const mine = new Set();
    const peer = new RpcPeer({
      send: (message) => socket.readyState === 1 && socket.send(JSON.stringify(message)),
      onMessage: (listener) => socket.on("message", (data) => listener(JSON.parse(data))),
      onClose: (listener) => socket.on("close", listener),
      close: () => socket.close(),
    });
    const find = (id) => {
      const terminal = terminals.get(id);
      if (!terminal) throw new RpcError(-32002, "no such terminal");
      return terminal;
    };
    peer.handle("projects.active", () => ({ project: { id: "p", name: "harness" } }));
    peer.handle("projects.roots", () => ({ roots: [pathToFileURL(root).href] }));
    // Files, inside the project only, with the symlink's target checked and not its name.
    const inside = (uri) => {
      const path = realpathSync(fileURLToPath(uri));
      if (path !== root && !path.startsWith(root + sep))
        throw new RpcError(-32000, "outside the project");
      return path;
    };
    peer.handle("fs.stat", async ({ uri }) => {
      const info = await stat(inside(uri));
      return {
        kind: info.isDirectory() ? "dir" : "file",
        size: info.size,
        modifiedMs: Math.floor(info.mtimeMs),
      };
    });
    peer.handle("fs.list", async ({ uri }) => ({
      entries: (await readdir(inside(uri), { withFileTypes: true })).map((each) => ({
        name: each.name,
        kind: each.isDirectory() ? "dir" : "file",
        uri: `${uri.replace(/\/$/, "")}/${encodeURIComponent(each.name)}`,
      })),
    }));
    peer.handle("projects.setSelection", () => null);
    peer.handle("openers.open", async ({ uri }) => {
      opened.push(uri);
      return { opened: true };
    });
    peer.handle("settings.get", () => ({ value: null }));
    peers.add(peer);
    socket.on("close", () => peers.delete(peer));
    peer.handle("events.subscribe", () => null);
    if (sidecar) {
      peer.handle("sidecar.call", ({ method, params }) => sidecar.peer.request(method, params));
    }
    peer.handle("events.publish", ({ topic, payload }) => {
      broadcast("events.event", { topic, payload });
      return null;
    });
    peer.handle("companions.show", ({ viewId }) => {
      shown.push(viewId);
      return null;
    });
    peer.handle("ui.quickPick", () => ({ ids: null }));
    peer.handle("fs.read", async ({ uri, encoding = "utf8" }) => ({
      content: await readFile(inside(uri), encoding),
      encoding,
    }));
    peer.handle("fs.write", async ({ uri, content, encoding = "utf8" }) => {
      await writeFile(inside(uri), content, encoding);
      return null;
    });
    const watchers = new Map();
    peer.handle("fs.watch", ({ uri, recursive = false }) => {
      const folder = inside(uri);
      const watchId = `w${next++}`;
      const watcher = watch(folder, { recursive }, (_event, name) => {
        if (!name) return;
        peer.notify("fs.changed", {
          watchId,
          root: pathToFileURL(root).href,
          kind: "modified",
          paths: [`${uri.replace(/\/$/, "")}/${name.split(sep).map(encodeURIComponent).join("/")}`],
        });
      });
      watchers.set(watchId, watcher);
      socket.on("close", () => watcher.close());
      return { watchId };
    });
    peer.handle("fs.unwatch", ({ watchId }) => watchers.get(watchId)?.close() ?? null);
    // A stand-in for Graft: line 2 of any file is "changed".
    // A stand-in for Farmhand; what it was asked to attach is read back by the test.
    peer.handle("providers.available", () => ({ available: true, version: "1" }));
    peer.handle("providers.call", ({ method, params }) => {
      if (method === "attach") {
        attached.push(params);
        return {};
      }
      const changed = [
        {
          newStart: 2,
          newCount: 1,
          lines: [
            { kind: "removed", text: "was" },
            { kind: "added", text: "is" },
          ],
        },
      ];
      return { hunks: params.path.endsWith("g.txt") ? changed : [] };
    });
    peer.handle("ui.confirm", () => ({ confirmed: true }));
    peer.handle("terminal.open", ({ cwd }) => {
      const folder = realpathSync(fileURLToPath(cwd));
      if (folder !== root && !folder.startsWith(root + sep)) {
        throw new RpcError(-32000, "outside the project");
      }
      const terminalId = `t${next++}`;
      // FR-8: a cleaned environment, not everything this process happens to hold.
      const env = Object.fromEntries(
        ["HOME", "PATH", "USER", "LANG", "TMPDIR"].flatMap((k) =>
          process.env[k] ? [[k, process.env[k]]] : [],
        ),
      );
      const terminal = pty.spawn(shell, [], {
        name: "xterm-256color",
        cwd: folder,
        env: { LANG: "en_US.UTF-8", ...env },
      });
      terminals.set(terminalId, terminal);
      mine.add(terminal);
      terminal.onData((data) => broadcast("terminal.data", { terminalId, data }));
      terminal.onExit(({ exitCode }) => {
        terminals.delete(terminalId);
        broadcast("terminal.exit", { terminalId, code: exitCode });
      });
      return { terminalId };
    });
    peer.handle("terminal.write", ({ terminalId, data }) => find(terminalId).write(data) ?? null);
    peer.handle("terminal.resize", ({ terminalId, cols, rows }) => {
      find(terminalId).resize(cols, rows);
      return null;
    });
    peer.handle("terminal.close", ({ terminalId }) => find(terminalId).kill() ?? null);
    socket.on("close", () => {
      for (const terminal of mine) terminal.kill();
    });
    latest = peer;
    void peer.request("initialize", { theme: {} }).catch(() => {});
  });

  return {
    url,
    // The files the view asked the host to open.
    opened,
    // The companions the view asked the host to show.
    shown,
    // What the host asks of the view, such as `lifecycle.saveState`.
    attached,
    request: (method, params) => latest.request(method, params),
    notify: (method, params) => latest.notify(method, params),
    close: () => {
      sidecar?.close();
      for (const socket of sockets.clients) socket.terminate();
      server.close();
    },
  };
}
