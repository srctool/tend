// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

//! A recorded server session, replayed through the client on every system (FR-14).

use std::io::{Read, Write};
use std::path::Path;
use std::sync::mpsc;

use serde_json::{Value, json};
use tend_core::lsp::{Frames, Launch, Pipes, Session, encode};

/// Answers each request with what the recorded server answered to that method, after what it
/// said on the way.
fn replay(messages: Vec<Value>) -> Launch {
    Box::new(move || {
        let (mut from_client, to_server) = std::io::pipe().unwrap();
        let (from_server, mut to_client) = std::io::pipe().unwrap();
        let messages = messages.clone();
        std::thread::spawn(move || {
            let mut frames = Frames::default();
            let mut buffer = [0; 4096];
            while let Ok(read @ 1..) = from_client.read(&mut buffer) {
                for asked in frames.push(&buffer[..read]).unwrap() {
                    let Some(id) = asked.get("id") else { continue };
                    let at = messages
                        .iter()
                        .position(|m| {
                            m["from"] == "client" && m["message"]["method"] == asked["method"]
                        })
                        .unwrap();
                    let recorded = &messages[at]["message"]["id"];
                    for later in &messages[at + 1..] {
                        if later["from"] != "server" {
                            continue;
                        }
                        let mut message = later["message"].clone();
                        let answer = message.get("method").is_none() && message["id"] == *recorded;
                        if answer {
                            message["id"] = id.clone();
                        }
                        to_client.write_all(&encode(&message)).unwrap();
                        if answer {
                            break;
                        }
                    }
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

#[test]
fn fr14_replays_the_recorded_dart_session() {
    let fixture =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/fixtures/lsp/sessions/dart.json");
    let session: Value = serde_json::from_str(&std::fs::read_to_string(fixture).unwrap()).unwrap();
    let messages = session["messages"].as_array().unwrap().clone();
    let recorded = |method: &str| {
        let asked = messages
            .iter()
            .find(|m| m["from"] == "client" && m["message"]["method"] == method)
            .unwrap();
        messages
            .iter()
            .find(|m| {
                m["from"] == "server"
                    && m["message"].get("method").is_none()
                    && m["message"]["id"] == asked["message"]["id"]
            })
            .unwrap()["message"]["result"]
            .clone()
    };

    let (notify, notified) = mpsc::channel();
    let mut client =
        Session::start(replay(messages.clone()), "file:///project".into(), notify).unwrap();
    assert_eq!(client.capabilities()["definitionProvider"], true);
    client
        .did_open("file:///project/lib/main.dart", "dart", "")
        .unwrap();
    for method in ["textDocument/definition", "textDocument/references"] {
        assert_eq!(
            client.request(method, json!({})).unwrap(),
            recorded(method),
            "{method}"
        );
    }
    assert!(
        notified
            .try_iter()
            .any(|notification| notification.method == "$/analyzerStatus")
    );
}
