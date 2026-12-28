// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

//! The sidecar's side of the conversation with Croft: replies to what it is asked, and its own
//! requests to the host.

use std::collections::HashMap;
use std::io::Write;
use std::sync::mpsc::{self, Sender};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use serde_json::{Value, json};
use tend_core::lsp::encode;

const TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, PartialEq)]
pub struct RpcError {
    pub code: i64,
    pub message: String,
    /// The `tend-…` name of 03 - Protocol, where it has one.
    pub name: Option<&'static str>,
}

impl RpcError {
    pub fn new(code: i64, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            name: None,
        }
    }

    pub fn invalid(message: impl Into<String>) -> Self {
        Self::new(-32602, message)
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

type Waiting = HashMap<u64, Sender<Result<Value, RpcError>>>;

pub struct Host {
    output: Mutex<Box<dyn Write + Send>>,
    waiting: Mutex<(u64, Waiting)>,
}

impl Host {
    pub fn new(output: Box<dyn Write + Send>) -> Self {
        Self {
            output: Mutex::new(output),
            waiting: Mutex::new((0, Waiting::new())),
        }
    }

    fn send(&self, message: &Value) {
        let mut output = lock(&self.output);
        // A host that has gone ends the input too, which ends the sidecar.
        let _ = output
            .write_all(&encode(message))
            .and_then(|()| output.flush());
    }

    pub fn reply(&self, id: &Value, result: Result<Value, RpcError>) {
        self.send(&match result {
            Ok(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }),
            Err(error) => {
                let mut body = json!({ "code": error.code, "message": error.message });
                if let Some(name) = error.name {
                    body["data"] = json!({ "code": name });
                }
                json!({ "jsonrpc": "2.0", "id": id, "error": body })
            }
        });
    }

    /// Call from a worker only: the answer is read by the loop that handles input.
    pub fn request(&self, method: &str, params: Value) -> Result<Value, RpcError> {
        let (sender, answer) = mpsc::channel();
        let id = {
            let mut waiting = lock(&self.waiting);
            waiting.0 += 1;
            let id = waiting.0;
            waiting.1.insert(id, sender);
            id
        };
        self.send(&json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }));
        answer.recv_timeout(TIMEOUT).unwrap_or_else(|_| {
            lock(&self.waiting).1.remove(&id);
            Err(RpcError::new(-32001, format!("{method} was not answered")))
        })
    }

    /// A reply from the host to one of `request`'s calls.
    pub fn answered(&self, message: &Value) {
        let Some(sender) = message["id"]
            .as_u64()
            .and_then(|id| lock(&self.waiting).1.remove(&id))
        else {
            return;
        };
        let answer = match message.get("error") {
            Some(error) => Err(RpcError::new(
                error["code"].as_i64().unwrap_or(-32603),
                error["message"].as_str().unwrap_or_default(),
            )),
            None => Ok(message["result"].clone()),
        };
        let _ = sender.send(answer);
    }
}
