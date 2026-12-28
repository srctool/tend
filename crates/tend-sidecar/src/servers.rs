// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

//! `tend.lsp.*` (03 - Protocol). Each server has a worker thread, so its messages keep their
//! order and a slow one does not hold up the others.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex, PoisonError};
use std::thread::JoinHandle;

use serde_json::{Value, json};
use tend_core::language::{Command, Extension, INTERFACE};
use tend_core::lsp::{Launch, LspError, Notification, Session};

use crate::host::{Host, RpcError};
use crate::paths::Roots;
use crate::xcodebuild;

pub const DIAGNOSTICS: &str = "srctool.tend.lsp.diagnostics";
/// How a build for Xcode's build information went, or that one is needed.
pub const BUILD_INFO: &str = "srctool.tend.lsp.buildInfo";

/// What `tend.lsp.request` may ask. Rename is not here (TD-7).
const METHODS: [&str; 17] = [
    "textDocument/completion",
    "completionItem/resolve",
    "textDocument/hover",
    "textDocument/formatting",
    "textDocument/rangeFormatting",
    "textDocument/definition",
    "textDocument/declaration",
    "textDocument/references",
    "textDocument/implementation",
    "textDocument/documentSymbol",
    "textDocument/prepareTypeHierarchy",
    "typeHierarchy/supertypes",
    "typeHierarchy/subtypes",
    "textDocument/prepareCallHierarchy",
    "callHierarchy/incomingCalls",
    "callHierarchy/outgoingCalls",
    "workspace/symbol",
];

/// A file each language id would be in, to find the extension that handles it.
const SAMPLES: [(&str, &str); 7] = [
    ("dart", "a.dart"),
    ("kotlin", "a.kt"),
    ("swift", "a.swift"),
    ("objective-c", "a.m"),
    ("objective-cpp", "a.mm"),
    ("c", "a.c"),
    ("cpp", "a.cpp"),
];

/// Makes the launch for an extension's server in a folder.
pub type Launcher = Arc<dyn Fn(&str, &[String], &Path) -> Launch + Send + Sync>;

type Job = Box<dyn FnOnce(&mut Worker) + Send>;

struct Worker {
    session: Result<Session, RpcError>,
    roots: Roots,
}

impl Worker {
    fn session(&mut self) -> Result<&mut Session, RpcError> {
        self.session.as_mut().map_err(|error| error.clone())
    }
}

fn failed(error: LspError) -> RpcError {
    let mut answer = RpcError::new(error.code(), error.to_string());
    if matches!(error, LspError::ServerMissing(_)) {
        answer.name = Some("tend-lsp-server-missing");
    }
    answer
}

fn missing(message: String) -> RpcError {
    RpcError {
        code: -32011,
        message,
        name: Some("tend-lsp-server-missing"),
    }
}

/// Which languages `sourcekit-lsp` reads an Xcode project for.
fn needs_xcode(server_id: &str) -> bool {
    ["swift ", "objective-c ", "objective-cpp "]
        .iter()
        .any(|language| server_id.starts_with(language))
}

fn tell(host: &Host, ok: bool, message: &str) {
    let _ = host.request(
        "events.publish",
        json!({ "topic": BUILD_INFO, "payload": { "ok": ok, "message": message } }),
    );
}

fn text<'a>(value: &'a Value, name: &str) -> Result<&'a str, RpcError> {
    value
        .as_str()
        .ok_or_else(|| RpcError::invalid(format!("{name} is needed")))
}

/// The last diagnostics of each file a server has spoken of.
type Problems = Arc<Mutex<BTreeMap<String, Value>>>;

const SEVERITY: [&str; 4] = ["error", "warning", "info", "hint"];

/// `tend_problems`: every item, or those of `path`, which may be an address or end one.
fn listed(problems: &Problems, path: Option<&str>) -> Value {
    let wanted = path.map(|path| path.trim_start_matches("./"));
    let held = problems.lock().unwrap_or_else(PoisonError::into_inner);
    let items: Vec<Value> = held
        .iter()
        .filter(|(uri, _)| {
            wanted
                .is_none_or(|wanted| uri.as_str() == wanted || uri.ends_with(&format!("/{wanted}")))
        })
        .flat_map(|(uri, items)| {
            items.as_array().into_iter().flatten().map(move |item| {
                let severity = item["severity"].as_u64().unwrap_or(1).clamp(1, 4);
                json!({
                    "path": uri,
                    "line": item["range"]["start"]["line"].as_u64().unwrap_or(0) + 1,
                    "severity": SEVERITY[usize::try_from(severity - 1).unwrap_or(0)],
                    "message": item["message"],
                    "source": item["source"],
                })
            })
        })
        .collect();
    json!({ "items": items })
}

/// Servers report here; what matters to views goes on as an event.
fn forward(
    host: Arc<Host>,
    roots: Roots,
    problems: Problems,
    notifications: Receiver<Notification>,
) {
    std::thread::spawn(move || {
        for Notification { method, mut params } in notifications {
            if method != "textDocument/publishDiagnostics" {
                continue;
            }
            roots.rewrite(&mut params, Roots::to_croft);
            if let Some(uri) = params["uri"].as_str() {
                problems
                    .lock()
                    .unwrap_or_else(PoisonError::into_inner)
                    .insert(uri.to_owned(), params["diagnostics"].clone());
            }
            let payload = json!({ "path": params["uri"], "items": params["diagnostics"] });
            // A refused event is not worth ending diagnostics over.
            let _ = host.request(
                "events.publish",
                json!({ "topic": DIAGNOSTICS, "payload": payload }),
            );
        }
    });
}

/// The server of the extension that handles `file`, from the command line or Croft's list.
fn server_for(
    host: &Host,
    extensions: &[Extension],
    language: &str,
    file: &str,
) -> Result<Command, RpcError> {
    let handles = |extension: &&Extension| extension.language.handles(file);
    if let Some(found) = extensions.iter().find(handles) {
        return Ok(found.language.server.clone());
    }
    // A Croft without the call answers with an error: then there is none.
    let listed = host
        .request("providers.extensions", json!({ "interface": INTERFACE }))
        .unwrap_or_default();
    listed["extensions"]
        .as_array()
        .into_iter()
        .flatten()
        // `dir` comes to the sidecar only; its files are the extension's data.
        .filter_map(|each| Extension::load(Path::new(each["dir"].as_str()?)).ok())
        .find(|extension| handles(&extension))
        .map(|extension| extension.language.server)
        .ok_or_else(|| missing(format!("no language extension for {language} is installed")))
}

pub struct Servers {
    host: Arc<Host>,
    /// Given on the command line, for development; else Croft is asked.
    extensions: Arc<Vec<Extension>>,
    launcher: Launcher,
    problems: Problems,
    /// Keyed by `serverId`: the language and the root's address.
    workers: BTreeMap<String, (Sender<Job>, JoinHandle<()>)>,
}

impl Servers {
    pub fn new(host: Arc<Host>, extensions: Vec<Extension>, launcher: Launcher) -> Self {
        Self {
            host,
            extensions: Arc::new(extensions),
            launcher,
            problems: Problems::default(),
            workers: BTreeMap::new(),
        }
    }

    /// Answers `id`, now or from the server's worker.
    pub fn handle(&mut self, id: Value, method: &str, params: Value) {
        let done = match method {
            "tend.lsp.start" => self.start(&id, &params),
            "tend.lsp.didOpen" | "tend.lsp.didChange" | "tend.lsp.didClose" => {
                self.document(&id, method, params)
            }
            "tend.lsp.request" => self.request(&id, params),
            "tend.lsp.buildInfo" => self.build_info(&id, &params),
            "tend.lsp.problems" => {
                let found = listed(&self.problems, params["path"].as_str());
                self.host.reply(&id, Ok(found));
                Ok(())
            }
            _ => Err(RpcError::new(-32601, format!("no method {method}"))),
        };
        if let Err(error) = done {
            self.host.reply(&id, Err(error));
        }
    }

    fn on(
        &self,
        server_id: &str,
        id: &Value,
        job: impl FnOnce(&mut Worker) -> Result<Value, RpcError> + Send + 'static,
    ) -> Result<(), RpcError> {
        let (jobs, _) = self
            .workers
            .get(server_id)
            .ok_or_else(|| RpcError::new(-32002, "no such server"))?;
        let (host, id) = (Arc::clone(&self.host), id.clone());
        jobs.send(Box::new(move |worker| host.reply(&id, job(worker))))
            .map_err(|_| RpcError::new(-32603, "that server's worker ended"))
    }

    fn start(&mut self, id: &Value, params: &Value) -> Result<(), RpcError> {
        let root = text(&params["root"], "root")?
            .trim_end_matches('/')
            .to_owned();
        let language = text(&params["languageId"], "languageId")?.to_owned();
        let server_id = format!("{language} {root}");
        if !self.workers.contains_key(&server_id) {
            let file = SAMPLES
                .iter()
                .find(|(each, _)| *each == language)
                .map(|(_, file)| *file)
                .ok_or_else(|| missing(format!("no language extension for {language}")))?;
            let worker = self.worker(root, language, file, needs_xcode(&server_id));
            self.workers.insert(server_id.clone(), worker);
        }
        let answer = server_id.clone();
        self.on(&server_id, id, move |worker| {
            let capabilities = worker.session()?.capabilities().clone();
            Ok(json!({ "serverId": answer, "capabilities": capabilities }))
        })
    }

    fn worker(
        &self,
        root: String,
        language: String,
        file: &'static str,
        xcode: bool,
    ) -> (Sender<Job>, JoinHandle<()>) {
        let (jobs, queue) = mpsc::channel::<Job>();
        let (host, launcher) = (Arc::clone(&self.host), Arc::clone(&self.launcher));
        let problems = Arc::clone(&self.problems);
        let extensions = Arc::clone(&self.extensions);
        let thread = std::thread::spawn(move || {
            let started = server_for(&host, &extensions, &language, file)
                .and_then(|command| {
                    let path = host.request("fs.localPath", json!({ "uri": root }))?;
                    Ok((command, path))
                })
                .and_then(|(command, answer)| {
                    let path = PathBuf::from(text(&answer["path"], "path")?);
                    let roots = Roots::new(&root, &path.to_string_lossy());
                    let (notify, notifications) = mpsc::channel();
                    forward(Arc::clone(&host), roots.clone(), problems, notifications);
                    // `sourcekit-lsp` reads the database beside the Xcode project.
                    let folder = xcode
                        .then(|| xcodebuild::container(&path))
                        .flatten()
                        .map_or_else(|| path.clone(), |found| found.folder);
                    if xcode && let Some(advice) = xcodebuild::advice(&path) {
                        tell(&host, false, advice);
                    }
                    let launch = launcher(&command.command, &command.args, &folder);
                    let server_root = Roots::new(&root, &folder.to_string_lossy());
                    let session =
                        Session::start(launch, server_root.file_root().to_owned(), notify)
                            .map_err(failed)?;
                    Ok((session, roots))
                });
            let mut worker = match started {
                Ok((session, roots)) => Worker {
                    session: Ok(session),
                    roots,
                },
                Err(error) => Worker {
                    session: Err(error),
                    roots: Roots::new(&root, "/"),
                },
            };
            for job in queue {
                job(&mut worker);
            }
        });
        (jobs, thread)
    }

    fn document(&mut self, id: &Value, method: &str, params: Value) -> Result<(), RpcError> {
        let server_id = text(&params["serverId"], "serverId")?.to_owned();
        let method = method.to_owned();
        self.on(&server_id, id, move |worker| {
            let document = &params["textDocument"];
            let uri = worker
                .roots
                .to_file(text(&document["uri"], "textDocument.uri")?);
            let session = worker.session()?;
            match method.as_str() {
                "tend.lsp.didOpen" => session.did_open(
                    &uri,
                    text(&document["languageId"], "textDocument.languageId")?,
                    text(&document["text"], "textDocument.text")?,
                ),
                "tend.lsp.didChange" => session.did_change(
                    &uri,
                    text(&params["contentChanges"][0]["text"], "contentChanges")?,
                ),
                _ => session.did_close(&uri),
            }
            .map_err(failed)?;
            Ok(json!({}))
        })
    }

    /// Answers at once and builds on the server's worker; the outcome comes as an event.
    fn build_info(&mut self, id: &Value, params: &Value) -> Result<(), RpcError> {
        let server_id = text(&params["serverId"], "serverId")?.to_owned();
        if !needs_xcode(&server_id) {
            return Err(RpcError::invalid("not a Swift or Objective-C server"));
        }
        let (jobs, _) = self
            .workers
            .get(&server_id)
            .ok_or_else(|| RpcError::new(-32002, "no such server"))?;
        let host = Arc::clone(&self.host);
        jobs.send(Box::new(move |worker| {
            let path = PathBuf::from(worker.roots.local_path());
            let built = xcodebuild::container(&path)
                .ok_or_else(|| "no Xcode project in this folder".to_owned())
                .and_then(|found| xcodebuild::build(&found, &xcodebuild::xcodebuild))
                .and_then(|files| {
                    let session = worker.session().map_err(|error| error.message)?;
                    session.reload().map_err(|error| error.to_string())?;
                    Ok(files)
                });
            match built {
                Ok(files) => tell(
                    &host,
                    true,
                    &format!("Xcode build information is up to date: {files} files."),
                ),
                Err(why) => tell(&host, false, &format!("Xcode build failed: {why}")),
            }
        }))
        .map_err(|_| RpcError::new(-32603, "that server's worker ended"))?;
        self.host.reply(id, Ok(json!({})));
        Ok(())
    }

    fn request(&mut self, id: &Value, mut params: Value) -> Result<(), RpcError> {
        let server_id = text(&params["serverId"], "serverId")?.to_owned();
        let method = text(&params["method"], "method")?.to_owned();
        if !METHODS.contains(&method.as_str()) {
            return Err(RpcError::new(-32601, format!("{method} is not offered")));
        }
        self.on(&server_id, id, move |worker| {
            let mut asked = params["params"].take();
            worker.roots.rewrite(&mut asked, Roots::to_file);
            let mut result = worker.session()?.request(&method, asked).map_err(failed)?;
            worker.roots.rewrite(&mut result, Roots::to_croft);
            Ok(result)
        })
    }

    /// Ends every server, after what is queued for it.
    pub fn stop(&mut self) {
        for (_, (jobs, thread)) in std::mem::take(&mut self.workers) {
            drop(jobs);
            let _ = thread.join();
        }
    }
}
