// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// M0-4: which navigation requests each language server answers, on a tiny fixture.
// `node tests/spikes/lsp/probe.mjs [dart kotlin swift objc]`; KOTLIN_LSP names Kotlin's server.
// The fixtures are copied to a temporary folder, so nothing is built inside the repository.
//
// TEND_PROBE_APP names the app that make-app.py builds; the names
// kotlin-gradle, swift-xcode and objc-xcode then probe it in place (see plans/M0-results.md).

import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const fixtures = fileURLToPath(new URL("../../fixtures/lsp/projects", import.meta.url));

// Each mark is [text to find, offset into it]: where the cursor is put.
const languages = {
  dart: {
    project: "dart",
    file: "lib/greet.dart",
    languageId: "dart",
    command: () => ["dart", ["language-server", "--protocol=lsp"]],
    marks: {
      call: ["  run(Polite", 2],
      method: ["String greet();", 7],
      type: ["class Greeter", 6],
      fn: ["String run(", 7],
    },
  },
  kotlin: {
    project: "kotlin",
    file: "src/Greet.kt",
    languageId: "kotlin",
    command: (dir) =>
      process.env.KOTLIN_LSP
        ? [process.env.KOTLIN_LSP, ["--stdio", `--system-path=${join(dir, ".system")}`]]
        : undefined,
    marks: {
      call: ["    run(Polite", 4],
      method: ["fun greet(): String\n}", 4],
      type: ["interface Greeter", 10],
      fn: ["fun run(", 4],
    },
  },
  swift: {
    project: "apple",
    file: "Sources/Greet/Greet.swift",
    languageId: "swift",
    build: (dir) => execFileSync("swift", ["build"], { cwd: dir, stdio: "pipe" }),
    command: () => ["xcrun", ["sourcekit-lsp"]],
    marks: {
      call: ["_ = run(", 4],
      method: ["func greet() -> String\n}", 5],
      type: ["protocol Greeter", 9],
      fn: ["func run(", 5],
    },
  },
  objc: {
    project: "apple",
    file: "Sources/GreetObjC/Greet.m",
    languageId: "objective-c",
    build: (dir) => execFileSync("swift", ["build"], { cwd: dir, stdio: "pipe" }),
    command: () => ["xcrun", ["sourcekit-lsp"]],
    marks: {
      call: ["  run([Polite", 2],
      method: ["[greeter greet]", 9],
      type: ["id<Greeter> greeter", 3],
      fn: ["NSString *run(", 10],
    },
  },
};

function connect([command, args], cwd) {
  const child = spawn(command, args, { cwd, stdio: ["pipe", "pipe", "ignore"] });
  const pending = new Map();
  let buffer = Buffer.alloc(0);
  let next = 1;
  const send = (message) => {
    const body = JSON.stringify({ jsonrpc: "2.0", ...message });
    child.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
  };
  child.stdout.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      const head = buffer.indexOf("\r\n\r\n");
      if (head < 0) return;
      const length = Number(/Content-Length: (\d+)/i.exec(buffer.subarray(0, head))?.[1]);
      if (buffer.length < head + 4 + length) return;
      const message = JSON.parse(buffer.subarray(head + 4, head + 4 + length));
      buffer = buffer.subarray(head + 4 + length);
      if (message.method && message.id !== undefined) {
        // The servers ask for settings and register capabilities; empty answers are enough.
        const items = message.params?.items;
        send({ id: message.id, result: items ? items.map(() => null) : null });
      } else if (message.id !== undefined) {
        pending.get(message.id)?.(message);
        pending.delete(message.id);
      }
    }
  });
  return {
    notify: (method, params) => send({ method, params }),
    request: (method, params, ms = 60_000) =>
      new Promise((resolve) => {
        const id = next++;
        const timer = setTimeout(() => resolve({ error: { message: "timed out" } }), ms);
        pending.set(id, (message) => {
          clearTimeout(timer);
          resolve(message);
        });
        send({ id, method, params });
      }),
    stop: () => child.kill("SIGKILL"),
  };
}

function position(text, [needle, offset]) {
  const at = text.indexOf(needle);
  if (at < 0) throw new Error(`mark not found: ${needle}`);
  const before = text.slice(0, at + offset).split("\n");
  return { line: before.length - 1, character: before.at(-1).length };
}

const app = process.env.TEND_PROBE_APP;
const kt = "app/src/main/kotlin/dev/tendprobe/probe_app";
const real = (project, languageId, use, decl, marks, command) => ({
  project,
  inPlace: true,
  file: use,
  decl,
  languageId,
  marks,
  command,
});
Object.assign(languages, {
  "kotlin-gradle": real(
    "android",
    "kotlin",
    `${kt}/Caller.kt`,
    `${kt}/Greet.kt`,
    {
      call: ["    run(Polite", 4],
      fn: ["fun run(", 4],
      method: ["fun greet(): String\n}", 4, "decl"],
      type: ["interface Greeter", 10, "decl"],
    },
    languages.kotlin.command,
  ),
  "swift-xcode": real(
    "ios",
    "swift",
    "Runner/Caller.swift",
    "Runner/Greet.swift",
    {
      call: ["_ = runSwift(", 4],
      fn: ["func runSwift(", 5],
      method: ["func greet() -> String\n}", 5, "decl"],
      type: ["protocol SwiftGreeter", 9, "decl"],
    },
    languages.swift.command,
  ),
  "objc-xcode": real(
    "ios",
    "objective-c",
    "Runner/ObjcCaller.m",
    "Runner/ObjcGreet.h",
    {
      call: ["  runObjc([", 2],
      fn: ["NSString *runObjc(", 10],
      method: ["[greeter greet]", 9],
      type: ["id<ObjcGreeter> greeter", 3],
    },
    languages.objc.command,
  ),
});

const names = process.argv.slice(2);
for (const name of names.length ? names : ["dart", "kotlin", "swift", "objc"]) {
  const language = languages[name];
  if (language.inPlace && !app) {
    console.log(JSON.stringify({ language: name, skipped: "TEND_PROBE_APP is not set" }));
    continue;
  }
  // In place, the path stays as given: the build index records it that way.
  const dir = (language.inPlace ? String : realpathSync)(
    language.inPlace
      ? join(app, language.project)
      : mkdtempSync(join(tmpdir(), `tend-lsp-${name}-`)),
  );
  if (!language.inPlace) cpSync(join(fixtures, language.project), dir, { recursive: true });
  const command = language.command(dir);
  if (!command) {
    console.log(JSON.stringify({ language: name, skipped: "no server named" }));
    continue;
  }
  language.build?.(dir);
  const open = (file) => {
    const path = join(dir, file);
    return { uri: pathToFileURL(path).href, text: readFileSync(path, "utf8") };
  };
  const use = open(language.file);
  const decl = language.decl ? open(language.decl) : use;
  const uri = use.uri;
  const root = pathToFileURL(dir).href;
  const server = connect(command, dir);
  const initialized = await server.request(
    "initialize",
    {
      processId: process.pid,
      rootUri: root,
      workspaceFolders: [{ uri: root, name }],
      capabilities: {
        workspace: { configuration: true, workspaceFolders: true },
        textDocument: {
          documentSymbol: { hierarchicalDocumentSymbolSupport: true },
          typeHierarchy: { dynamicRegistration: false },
          callHierarchy: { dynamicRegistration: false },
        },
      },
    },
    180_000,
  );
  server.notify("initialized", {});
  for (const document of new Set([use, decl])) {
    server.notify("textDocument/didOpen", {
      textDocument: { ...document, languageId: language.languageId, version: 1 },
    });
  }

  const at = (name) => {
    const [needle, offset, where] = language.marks[name];
    const document = where === "decl" ? decl : use;
    return {
      textDocument: { uri: document.uri },
      position: position(document.text, [needle, offset]),
    };
  };
  const size = (result) => (Array.isArray(result) ? result.length : result ? 1 : 0);
  const ask = async (method, params) => {
    const answer = await server.request(method, params);
    return answer.error ? `error: ${answer.error.message.slice(0, 80)}` : (answer.result ?? []);
  };
  // Servers answer empty or partly while they index: wait for a use besides the declaration.
  const until = Date.now() + Number(process.env.TEND_INDEX_WAIT_MS ?? 90_000);
  const uses = () =>
    ask("textDocument/references", { ...at("method"), context: { includeDeclaration: true } });
  while (size(await uses()) < 2 && Date.now() < until) {
    await new Promise((r) => setTimeout(r, 3000));
  }

  const count = (result) => (typeof result === "string" ? result : size(result));
  const follow = async (prepare, mark, method) => {
    const items = await ask(prepare, at(mark));
    if (typeof items === "string" || items.length === 0) return count(items);
    return count(await ask(method, { item: items[0] }));
  };
  console.log(
    JSON.stringify({
      language: name,
      server: initialized.result?.serverInfo ?? null,
      definition: count(await ask("textDocument/definition", at("call"))),
      declaration: count(await ask("textDocument/declaration", at("call"))),
      references: count(
        await ask("textDocument/references", {
          ...at("method"),
          context: { includeDeclaration: true },
        }),
      ),
      implementation: count(await ask("textDocument/implementation", at("method"))),
      documentSymbol: count(await ask("textDocument/documentSymbol", { textDocument: { uri } })),
      incomingCalls: await follow(
        "textDocument/prepareCallHierarchy",
        "fn",
        "callHierarchy/incomingCalls",
      ),
      subtypes: await follow("textDocument/prepareTypeHierarchy", "type", "typeHierarchy/subtypes"),
    }),
  );
  server.stop();
  if (!language.inPlace) rmSync(dir, { recursive: true, force: true });
}
