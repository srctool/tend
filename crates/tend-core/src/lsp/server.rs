// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

//! One run of a language server, over any pair of byte streams.

use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use serde_json::{Value, json};

use super::{Frames, LspError, encode};

/// The server's end of the conversation.
pub struct Pipes {
    pub from_server: Box<dyn Read + Send>,
    pub to_server: Box<dyn Write + Send>,
    /// Killed when the run is dropped.
    pub child: Option<Child>,
}

/// Starts a server; called again for the restart.
pub type Launch = Box<dyn FnMut() -> Result<Pipes, LspError> + Send>;

/// A notification from the server, such as `textDocument/publishDiagnostics`.
#[derive(Debug, Clone, PartialEq)]
pub struct Notification {
    pub method: String,
    pub params: Value,
}

/// A language server as a child process, started in `root`.
pub fn process(command: String, args: Vec<String>, root: &Path) -> Launch {
    let root = root.to_path_buf();
    Box::new(move || {
        let mut child = Command::new(&command)
            .args(&args)
            .current_dir(&root)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            // The sidecar's stderr is its log, and a full pipe would stall the server.
            .stderr(Stdio::inherit())
            .spawn()
            .map_err(|_| LspError::ServerMissing(command.clone()))?;
        let (Some(stdin), Some(stdout)) = (child.stdin.take(), child.stdout.take()) else {
            return Err(LspError::Crashed);
        };
        Ok(Pipes {
            from_server: Box::new(stdout),
            to_server: Box::new(stdin),
            child: Some(child),
        })
    })
}

type Waiting = HashMap<i64, Sender<Result<Value, LspError>>>;

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

pub(super) struct Server {
    writer: Arc<Mutex<Box<dyn Write + Send>>>,
    /// `None` once the stream has ended: nothing sent now would be answered.
    waiting: Arc<Mutex<Option<Waiting>>>,
    child: Option<Child>,
    next: i64,
}

impl Server {
    pub(super) fn new(pipes: Pipes, notifications: Sender<Notification>) -> Self {
        let writer = Arc::new(Mutex::new(pipes.to_server));
        let waiting = Arc::new(Mutex::new(Some(Waiting::new())));
        let (replies, answers) = (Arc::clone(&writer), Arc::clone(&waiting));
        let mut reader = pipes.from_server;
        std::thread::spawn(move || {
            let mut frames = Frames::default();
            let mut buffer = [0; 16 * 1024];
            while let Ok(read @ 1..) = reader.read(&mut buffer) {
                let Some(messages) = frames.push(&buffer[..read]) else {
                    break;
                };
                for message in messages {
                    receive(&message, &replies, &answers, &notifications);
                }
            }
            // Whoever is still waiting hears that the server is gone.
            for (_, waiter) in lock(&answers).take().into_iter().flatten() {
                let _ = waiter.send(Err(LspError::Crashed));
            }
        });
        Self {
            writer,
            waiting,
            child: pipes.child,
            next: 0,
        }
    }

    pub(super) fn alive(&self) -> bool {
        lock(&self.waiting).is_some()
    }

    pub(super) fn notify(&self, method: &str, params: Value) -> Result<(), LspError> {
        send(
            &self.writer,
            &json!({ "jsonrpc": "2.0", "method": method, "params": params }),
        )
    }

    pub(super) fn request(
        &mut self,
        method: &str,
        params: Value,
        timeout: Duration,
    ) -> Result<Value, LspError> {
        self.next += 1;
        let id = self.next;
        let (answer, answered) = mpsc::channel();
        lock(&self.waiting)
            .as_mut()
            .ok_or(LspError::Crashed)?
            .insert(id, answer);
        send(
            &self.writer,
            &json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }),
        )?;
        match answered.recv_timeout(timeout) {
            Ok(result) => result,
            Err(mpsc::RecvTimeoutError::Disconnected) => Err(LspError::Crashed),
            Err(mpsc::RecvTimeoutError::Timeout) => {
                if let Some(waiting) = lock(&self.waiting).as_mut() {
                    waiting.remove(&id);
                }
                let _ = self.notify("$/cancelRequest", json!({ "id": id }));
                Err(LspError::TimedOut)
            }
        }
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        let _ = self.notify("exit", Value::Null);
        if let Some(child) = &mut self.child {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

fn send(writer: &Mutex<Box<dyn Write + Send>>, message: &Value) -> Result<(), LspError> {
    let mut writer = lock(writer);
    writer
        .write_all(&encode(message))
        .and_then(|()| writer.flush())
        .map_err(|_| LspError::Crashed)
}

fn receive(
    message: &Value,
    writer: &Mutex<Box<dyn Write + Send>>,
    waiting: &Mutex<Option<Waiting>>,
    notifications: &Sender<Notification>,
) {
    match (message["method"].as_str(), message.get("id")) {
        // The server asks something of the client. Tend offers no settings, so the answer is
        // empty; leaving it unanswered would stall some servers.
        (Some(method), Some(id)) => {
            let result = match method {
                "workspace/configuration" => {
                    let asked = message["params"]["items"].as_array().map_or(0, Vec::len);
                    Value::Array(vec![Value::Null; asked])
                }
                _ => Value::Null,
            };
            let _ = send(
                writer,
                &json!({ "jsonrpc": "2.0", "id": id, "result": result }),
            );
        }
        (Some(method), None) => {
            let _ = notifications.send(Notification {
                method: method.to_owned(),
                params: message["params"].clone(),
            });
        }
        (None, Some(id)) => {
            let waiter = id
                .as_i64()
                .and_then(|id| lock(waiting).as_mut()?.remove(&id));
            if let Some(waiter) = waiter {
                let _ = waiter.send(match message.get("error") {
                    Some(error) => Err(LspError::refused(error)),
                    None => Ok(message["result"].clone()),
                });
            }
        }
        (None, None) => {}
    }
}
