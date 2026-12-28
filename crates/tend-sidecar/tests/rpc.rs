// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

//! The sidecar as Croft would drive it, with a language server in a thread (FR-14).

use std::io::{PipeReader, PipeWriter, Read, Write};
use std::path::Path;
use std::sync::Arc;

use serde_json::{Value, json};
use tend_core::lsp::{Frames, Launch, Pipes, encode};
use tend_sidecar::{Launcher, extensions_in, serve};

/// Says where each request's document is, and reports one problem per opened document.
fn server() -> Launch {
    Box::new(|| {
        let (mut from_client, to_server) = std::io::pipe().unwrap();
        let (from_server, mut to_client) = std::io::pipe().unwrap();
        std::thread::spawn(move || {
            let mut frames = Frames::default();
            let mut buffer = [0; 4096];
            while let Ok(read @ 1..) = from_client.read(&mut buffer) {
                for message in frames.push(&buffer[..read]).unwrap() {
                    let uri = message["params"]["textDocument"]["uri"].clone();
                    let reply = match (message["method"].as_str(), message.get("id")) {
                        (Some("textDocument/didOpen"), _) => json!({ "jsonrpc": "2.0",
                            "method": "textDocument/publishDiagnostics",
                            "params": { "uri": uri, "diagnostics": [{ "message": "no",
                                "range": { "start": { "line": 0, "character": 0 } } }] } }),
                        (Some("textDocument/definition"), Some(id)) => json!({ "jsonrpc": "2.0",
                            "id": id, "result": [{ "uri": uri }] }),
                        (_, Some(id)) => json!({ "jsonrpc": "2.0", "id": id,
                            "result": { "capabilities": { "hoverProvider": true } } }),
                        _ => continue,
                    };
                    to_client.write_all(&encode(&reply)).unwrap();
                }
            }
        });
        Ok(Pipes {
            from_server: Box::new(from_server),
            to_server: Box::new(to_server),
            child: None,
        })
    })
}

struct Croft {
    to: PipeWriter,
    from: PipeReader,
    frames: Frames,
    held: Vec<Value>,
    events: Vec<Value>,
    /// The folder of the one extension Croft lists.
    listed: std::path::PathBuf,
}

impl Croft {
    fn send(&mut self, message: Value) {
        self.to.write_all(&encode(&message)).unwrap();
    }

    fn next(&mut self) -> Value {
        let mut buffer = [0; 4096];
        while self.held.is_empty() {
            let read = self.from.read(&mut buffer).unwrap();
            assert_ne!(read, 0, "the sidecar ended");
            self.held = self.frames.push(&buffer[..read]).unwrap();
        }
        self.held.remove(0)
    }

    /// Asks the sidecar, answering what it asks of the host meanwhile.
    fn ask(&mut self, id: i64, method: &str, params: Value) -> Value {
        self.send(json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }));
        loop {
            let message = self.next();
            if message.get("method").is_none() {
                assert_eq!(message["id"], id);
                return message;
            }
            self.answer(message);
        }
    }

    fn answer(&mut self, message: Value) {
        let result = match message["method"].as_str().unwrap() {
            "fs.localPath" => json!({ "path": "/work/app" }),
            "providers.extensions" => json!({ "extensions": [
                { "id": "x", "version": "1", "manifest": {}, "dir": self.listed } ] }),
            "events.publish" => {
                self.events.push(message["params"].clone());
                Value::Null
            }
            other => panic!("unexpected {other}"),
        };
        self.send(json!({ "jsonrpc": "2.0", "id": message["id"], "result": result }));
    }
}

#[test]
fn fr14_serves_a_view_through_croft() {
    let listed = tempfile::tempdir().unwrap();
    std::fs::write(
        listed.path().join("sprout.toml"),
        "id = \"x\"\nextends = \"srctool.tend/language@1\"\n",
    )
    .unwrap();
    std::fs::write(
        listed.path().join("language.toml"),
        "[language]\nfiles = [\"*.cpp\"]\nserver = { command = \"listed-server\" }\n",
    )
    .unwrap();
    let (from_croft, to) = std::io::pipe().unwrap();
    let (from, to_croft) = std::io::pipe().unwrap();
    let extensions = extensions_in(&Path::new(env!("CARGO_MANIFEST_DIR")).join("../../extensions"));
    assert_eq!(extensions.len(), 3);
    let launcher: Launcher = Arc::new(|command, _, root| {
        assert!(matches!(command, "dart" | "listed-server"));
        assert_eq!(root, Path::new("/work/app"));
        server()
    });
    let sidecar = std::thread::spawn(move || {
        serve(from_croft, Box::new(to_croft), extensions, launcher);
    });
    let mut croft = Croft {
        to,
        from,
        frames: Frames::default(),
        held: Vec::new(),
        events: Vec::new(),
        listed: listed.path().to_path_buf(),
    };

    assert_eq!(
        croft.ask(1, "initialize", json!({}))["result"],
        json!({ "capabilities": {} })
    );
    let started = croft.ask(
        2,
        "tend.lsp.start",
        json!({ "root": "croft://local/p/", "languageId": "dart" }),
    );
    let server_id = started["result"]["serverId"].clone();
    assert_eq!(started["result"]["capabilities"]["hoverProvider"], true);

    let uri = "croft://local/p/lib/main.dart";
    let opened = croft.ask(
        3,
        "tend.lsp.didOpen",
        json!({ "serverId": server_id,
            "textDocument": { "uri": uri, "languageId": "dart", "text": "" } }),
    );
    assert_eq!(opened["result"], json!({}));
    let found = croft.ask(
        4,
        "tend.lsp.request",
        json!({ "serverId": server_id, "method": "textDocument/definition",
            "params": { "textDocument": { "uri": uri } } }),
    );
    // The server was asked about `file:///work/app/…`; the view hears its own address.
    assert_eq!(found["result"][0]["uri"], uri);

    while croft.events.is_empty() {
        let message = croft.next();
        croft.answer(message);
    }
    assert_eq!(croft.events[0]["topic"], "srctool.tend.lsp.diagnostics");
    assert_eq!(croft.events[0]["payload"]["path"], uri);

    // FR-18 lists by path, with lines counted from 1.
    let listed = croft.ask(8, "tend.lsp.problems", json!({ "path": "lib/main.dart" }));
    assert_eq!(listed["result"]["items"][0]["path"], uri);
    assert_eq!(listed["result"]["items"][0]["line"], 1);
    assert_eq!(listed["result"]["items"][0]["severity"], "error");
    let other = croft.ask(9, "tend.lsp.problems", json!({ "path": "other.dart" }));
    assert_eq!(other["result"]["items"], json!([]));

    let rename = croft.ask(
        5,
        "tend.lsp.request",
        json!({ "serverId": server_id, "method": "textDocument/rename", "params": {} }),
    );
    assert_eq!(rename["error"]["code"], -32601);
    let none = croft.ask(
        6,
        "tend.lsp.start",
        json!({ "root": "croft://local/p", "languageId": "cobol" }),
    );
    assert_eq!(none["error"]["data"]["code"], "tend-lsp-server-missing");

    // What Croft lists is used when the command line gave nothing for the language.
    let listed = croft.ask(
        10,
        "tend.lsp.start",
        json!({ "root": "croft://local/p", "languageId": "cpp" }),
    );
    assert_eq!(listed["result"]["capabilities"]["hoverProvider"], true);

    assert_eq!(croft.ask(7, "shutdown", json!({}))["result"], Value::Null);
    croft.send(json!({ "jsonrpc": "2.0", "method": "exit" }));
    sidecar.join().unwrap();
}
