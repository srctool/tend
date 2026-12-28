// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

//! Tend's sidecar: JSON-RPC 2.0 with Croft over stdio, `Content-Length` framed like LSP.

mod host;
mod paths;
mod servers;
mod xcodebuild;

use std::io::{Read, Write};
use std::path::Path;
use std::sync::Arc;

use serde_json::{Value, json};
use tend_core::language::Extension;
use tend_core::lsp::Frames;

pub use servers::{BUILD_INFO, DIAGNOSTICS, Launcher};

/// The language extensions under `folder`, one folder each. One that does not read is skipped.
pub fn extensions_in(folder: &Path) -> Vec<Extension> {
    let Ok(entries) = std::fs::read_dir(folder) else {
        return Vec::new();
    };
    let mut paths: Vec<_> = entries.flatten().map(|entry| entry.path()).collect();
    paths.sort();
    paths
        .iter()
        .filter_map(|path| std::fs::read_to_string(path.join("sprout.toml")).ok())
        .filter_map(|manifest| Extension::parse(&manifest).ok())
        .collect()
}

/// Serves until the host says `exit` or closes the input.
pub fn serve(
    mut input: impl Read,
    output: Box<dyn Write + Send>,
    extensions: Vec<Extension>,
    launcher: Launcher,
) {
    let host = Arc::new(host::Host::new(output));
    let mut servers = servers::Servers::new(Arc::clone(&host), extensions, launcher);
    let mut frames = Frames::default();
    let mut buffer = [0; 64 * 1024];
    'input: while let Ok(read @ 1..) = input.read(&mut buffer) {
        let Some(messages) = frames.push(&buffer[..read]) else {
            break;
        };
        for mut message in messages {
            let params = message["params"].take();
            let id = message.get("id").cloned();
            let method = message["method"].as_str().map(str::to_owned);
            match (method.as_deref(), id) {
                (Some("exit"), _) => break 'input,
                (Some("initialize"), Some(id)) => {
                    host.reply(&id, Ok(json!({ "capabilities": {} })));
                }
                (Some("shutdown"), Some(id)) => {
                    servers.stop();
                    host.reply(&id, Ok(Value::Null));
                }
                (Some(method), Some(id)) => servers.handle(id, method, params),
                (None, Some(_)) => host.answered(&message),
                _ => {}
            }
        }
    }
    servers.stop();
}
