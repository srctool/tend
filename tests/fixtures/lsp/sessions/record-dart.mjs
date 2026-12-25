// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// FR-19: records a real `dart language-server` session, definition and references, into dart.json.
// `node tests/fixtures/lsp/sessions/record-dart.mjs`; needs `dart` on PATH. The fixture is copied
// to a temporary folder, whose path is written as /project. Run `pnpm format` afterwards.

import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const temp = mkdtempSync(join(tmpdir(), "tend-lsp-dart-"));
const dir = realpathSync(temp);
cpSync(fileURLToPath(new URL("../projects/dart", import.meta.url)), dir, { recursive: true });

const child = spawn("dart", ["language-server", "--protocol=lsp"], {
  cwd: dir,
  stdio: ["pipe", "pipe", "inherit"],
});
const messages = [];
const pending = new Map();
let analyzed;
const firstAnalysis = new Promise((resolve) => {
  analyzed = resolve;
});

const send = (message) => {
  const full = { jsonrpc: "2.0", ...message };
  messages.push({ from: "client", message: full });
  const body = JSON.stringify(full);
  child.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
};

let buffer = Buffer.alloc(0);
child.stdout.on("data", (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  for (;;) {
    const head = buffer.indexOf("\r\n\r\n");
    if (head < 0) return;
    const length = Number(/Content-Length: (\d+)/i.exec(buffer.subarray(0, head))?.[1]);
    if (buffer.length < head + 4 + length) return;
    const message = JSON.parse(buffer.subarray(head + 4, head + 4 + length));
    buffer = buffer.subarray(head + 4 + length);
    messages.push({ from: "server", message });
    if (message.method === "$/analyzerStatus" && !message.params.isAnalyzing) analyzed();
    if (message.method && message.id !== undefined) {
      const items = message.params?.items;
      send({ id: message.id, result: items ? items.map(() => null) : null });
    } else if (message.id !== undefined) {
      pending.get(message.id)?.(message);
      pending.delete(message.id);
    }
  }
});

const within = (promise, what) => {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out: ${what}`)), 60_000);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
};
let next = 1;
const request = async (method, params) => {
  const id = next++;
  const answer = new Promise((resolve) => pending.set(id, resolve));
  send({ id, method, params });
  const { result, error } = await within(answer, method);
  if (error) throw new Error(`${method}: ${error.message}`);
  return result;
};

try {
  const root = pathToFileURL(dir).href;
  const path = join(dir, "lib/greet.dart");
  const uri = pathToFileURL(path).href;
  const text = readFileSync(path, "utf8");
  const position = (needle, offset) => {
    const before = text.slice(0, text.indexOf(needle) + offset).split("\n");
    return { line: before.length - 1, character: before.at(-1).length };
  };

  await request("initialize", {
    processId: null,
    rootUri: root,
    workspaceFolders: [{ uri: root, name: "dart" }],
    capabilities: {},
  });
  send({ method: "initialized", params: {} });
  send({
    method: "textDocument/didOpen",
    params: { textDocument: { uri, languageId: "dart", version: 1, text } },
  });
  await within(firstAnalysis, "analysis");
  await request("textDocument/definition", {
    textDocument: { uri },
    position: position("  run(Polite", 2),
  });
  await request("textDocument/references", {
    textDocument: { uri },
    position: position("String greet();", 7),
    context: { includeDeclaration: true },
  });
  await request("shutdown", null);
  send({ method: "exit" });

  const version = execFileSync("dart", ["--version"], { encoding: "utf8" }).split(" (")[0];
  let recorded = JSON.stringify({ server: version, messages }, null, 2);
  for (const [found, written] of [
    [pathToFileURL(dir).href, "file:///project"],
    [pathToFileURL(temp).href, "file:///project"],
    [dir, "/project"],
    [temp, "/project"],
  ]) {
    recorded = recorded.replaceAll(found, written);
  }
  // Refuse to write rather than keep anything that names this machine or its user.
  const leak = [homedir(), userInfo().username, tmpdir(), "/private/", "/Users/", "/Volumes/"].find(
    (found) => recorded.includes(found),
  );
  if (leak) throw new Error(`the session still holds a personal path or name: ${leak}`);
  writeFileSync(new URL("dart.json", import.meta.url), `${recorded}\n`);
} finally {
  child.kill();
  rmSync(temp, { recursive: true, force: true });
}
