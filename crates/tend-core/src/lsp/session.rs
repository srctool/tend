// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

//! A server for one language and project root, with the documents open in it. A crash costs one
//! restart, after which the documents are sent again.

use std::collections::BTreeMap;
use std::sync::mpsc::Sender;
use std::time::Duration;

use serde_json::{Value, json};

use super::LspError;
use super::server::{Launch, Notification, Server};

/// Long enough for a first index, short enough that a hung server is noticed.
const TIMEOUT: Duration = Duration::from_secs(60);

struct Document {
    language_id: String,
    version: i32,
    text: String,
}

pub struct Session {
    launch: Launch,
    root_uri: String,
    notifications: Sender<Notification>,
    documents: BTreeMap<String, Document>,
    server: Server,
    capabilities: Value,
    restarted: bool,
}

fn start(
    launch: &mut Launch,
    root_uri: &str,
    notifications: &Sender<Notification>,
) -> Result<(Server, Value), LspError> {
    let mut server = Server::new(launch()?, notifications.clone());
    let answer = server.request(
        "initialize",
        json!({
            "processId": std::process::id(),
            "rootUri": root_uri,
            "workspaceFolders": [{ "uri": root_uri, "name": "root" }],
            "capabilities": {
                "textDocument": {
                    "publishDiagnostics": {},
                    "documentSymbol": { "hierarchicalDocumentSymbolSupport": true },
                    "hover": { "contentFormat": ["markdown", "plaintext"] },
                },
            },
        }),
        TIMEOUT,
    )?;
    server.notify("initialized", json!({}))?;
    Ok((server, answer["capabilities"].clone()))
}

impl Session {
    pub fn start(
        mut launch: Launch,
        root_uri: String,
        notifications: Sender<Notification>,
    ) -> Result<Self, LspError> {
        let (server, capabilities) = start(&mut launch, &root_uri, &notifications)?;
        Ok(Self {
            launch,
            root_uri,
            notifications,
            documents: BTreeMap::new(),
            server,
            capabilities,
            restarted: false,
        })
    }

    pub fn capabilities(&self) -> &Value {
        &self.capabilities
    }

    pub fn did_open(&mut self, uri: &str, language_id: &str, text: &str) -> Result<(), LspError> {
        self.revive()?;
        let document = Document {
            language_id: language_id.to_owned(),
            version: 1,
            text: text.to_owned(),
        };
        open(&self.server, uri, &document)?;
        self.documents.insert(uri.to_owned(), document);
        Ok(())
    }

    /// The whole new text, which every server accepts whatever sync it asked for.
    pub fn did_change(&mut self, uri: &str, text: &str) -> Result<(), LspError> {
        let Some(document) = self.documents.get_mut(uri) else {
            return Ok(());
        };
        document.version += 1;
        text.clone_into(&mut document.text);
        let version = document.version;
        // A restart sends the new text with the document.
        if self.revive()? {
            return Ok(());
        }
        self.server.notify(
            "textDocument/didChange",
            json!({
                "textDocument": { "uri": uri, "version": version },
                "contentChanges": [{ "text": text }],
            }),
        )
    }

    pub fn did_close(&mut self, uri: &str) -> Result<(), LspError> {
        if self.documents.remove(uri).is_none() || !self.server.alive() {
            return Ok(());
        }
        self.server.notify(
            "textDocument/didClose",
            json!({ "textDocument": { "uri": uri } }),
        )
    }

    /// A crash mid-request is reported to the caller; the server is already back for the next.
    pub fn request(&mut self, method: &str, params: Value) -> Result<Value, LspError> {
        self.revive()?;
        let result = self.server.request(method, params, TIMEOUT);
        if result == Err(LspError::Crashed) && !self.restarted {
            let _ = self.restart();
        }
        result
    }

    /// A fresh server with the same documents, for when what it reads at start has changed.
    pub fn reload(&mut self) -> Result<(), LspError> {
        self.restart()?;
        self.restarted = false;
        Ok(())
    }

    /// Restarts a server that has ended, once. True when it did.
    fn revive(&mut self) -> Result<bool, LspError> {
        if self.server.alive() {
            return Ok(false);
        }
        if self.restarted {
            return Err(LspError::Crashed);
        }
        self.restart()?;
        Ok(true)
    }

    fn restart(&mut self) -> Result<(), LspError> {
        self.restarted = true;
        let (server, capabilities) = start(&mut self.launch, &self.root_uri, &self.notifications)?;
        for (uri, document) in &self.documents {
            open(&server, uri, document)?;
        }
        self.server = server;
        self.capabilities = capabilities;
        Ok(())
    }
}

fn open(server: &Server, uri: &str, document: &Document) -> Result<(), LspError> {
    server.notify(
        "textDocument/didOpen",
        json!({ "textDocument": {
            "uri": uri,
            "languageId": document.language_id,
            "version": document.version,
            "text": document.text,
        } }),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::lsp::{Frames, Pipes, encode, process};
    use std::io::{Read, Write};
    use std::sync::{Arc, Mutex, mpsc};

    type Log = Arc<Mutex<Vec<Value>>>;

    /// A server in a thread. It answers every request with the number of its run, reports each
    /// opened document, and ends without answering when asked to `die`.
    fn fake(log: Log) -> Launch {
        let mut run = 0;
        Box::new(move || {
            run += 1;
            let (mut from_client, to_server) = std::io::pipe().unwrap();
            let (from_server, mut to_client) = std::io::pipe().unwrap();
            let log = Arc::clone(&log);
            std::thread::spawn(move || {
                let mut frames = Frames::default();
                let mut buffer = [0; 1024];
                while let Ok(read @ 1..) = from_client.read(&mut buffer) {
                    for message in frames.push(&buffer[..read]).unwrap() {
                        log.lock().unwrap().push(message.clone());
                        let method = message["method"].as_str().unwrap_or_default();
                        if method == "die" || method == "exit" {
                            return;
                        }
                        let reply = if method == "textDocument/didOpen" {
                            json!({ "jsonrpc": "2.0", "method": "textDocument/publishDiagnostics",
                                "params": { "uri": message["params"]["textDocument"]["uri"] } })
                        } else if let Some(id) = message.get("id") {
                            json!({ "jsonrpc": "2.0", "id": id,
                                "result": { "run": run, "capabilities": { "run": run } } })
                        } else {
                            continue;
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

    fn opened(log: &Log) -> Vec<(String, i64)> {
        log.lock()
            .unwrap()
            .iter()
            .filter(|message| message["method"] == "textDocument/didOpen")
            .map(|message| {
                let document = &message["params"]["textDocument"];
                (
                    document["text"].as_str().unwrap().to_owned(),
                    document["version"].as_i64().unwrap(),
                )
            })
            .collect()
    }

    #[test]
    fn fr14_restarts_a_crashed_server_once() {
        let log = Log::default();
        let (notify, notified) = mpsc::channel();
        let mut session =
            Session::start(fake(Arc::clone(&log)), "file:///p".into(), notify).unwrap();
        session.did_open("file:///p/a", "dart", "one").unwrap();
        session.did_change("file:///p/a", "two").unwrap();
        assert_eq!(session.request("x", json!({})).unwrap()["run"], 1);
        assert_eq!(
            notified.recv().unwrap().method,
            "textDocument/publishDiagnostics"
        );

        // The caller hears of the crash; the next request reaches the second run, which has the
        // document as it stands.
        assert_eq!(session.request("die", json!({})), Err(LspError::Crashed));
        assert_eq!(session.request("x", json!({})).unwrap()["run"], 2);
        assert_eq!(session.capabilities()["run"], 2);
        assert_eq!(opened(&log), [("one".into(), 1), ("two".into(), 2)]);

        // There is no third run.
        assert_eq!(session.request("die", json!({})), Err(LspError::Crashed));
        assert_eq!(session.request("x", json!({})), Err(LspError::Crashed));
        assert_eq!(opened(&log).len(), 2);
    }

    #[test]
    fn fr14_a_missing_server_says_which() {
        let temp = tempfile::tempdir().unwrap();
        let launch = process("tend-no-such-server".into(), Vec::new(), temp.path());
        let error = Session::start(launch, "file:///p".into(), mpsc::channel().0)
            .err()
            .unwrap();
        assert_eq!(error.code(), -32011);
        assert!(error.to_string().starts_with("tend-lsp-server-missing"));
    }
}
