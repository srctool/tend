// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

//! Talking to one language server (FR-14): framing, requests, and one restart after a crash.

mod frame;
mod server;
mod session;

use serde_json::Value;

pub use frame::{Frames, encode};
pub use server::{Launch, Notification, Pipes, process};
pub use session::Session;

#[derive(Debug, Clone, PartialEq)]
pub enum LspError {
    /// The server's program is not installed or not on the path.
    ServerMissing(String),
    /// The server ended, or its stream can no longer be read.
    Crashed,
    TimedOut,
    /// The server answered with an error.
    Refused {
        code: i64,
        message: String,
    },
}

impl LspError {
    /// The number of 03 - Protocol, where it names one.
    pub fn code(&self) -> i64 {
        match self {
            Self::ServerMissing(_) => -32011,
            Self::Crashed => -32603,
            Self::TimedOut => -32001,
            Self::Refused { code, .. } => *code,
        }
    }

    fn refused(error: &Value) -> Self {
        Self::Refused {
            code: error["code"].as_i64().unwrap_or(-32603),
            message: error["message"].as_str().unwrap_or_default().to_owned(),
        }
    }
}

impl std::fmt::Display for LspError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::ServerMissing(command) => {
                write!(f, "tend-lsp-server-missing: `{command}` was not found")
            }
            Self::Crashed => f.write_str("the language server stopped"),
            Self::TimedOut => f.write_str("the language server did not answer"),
            Self::Refused { message, .. } => f.write_str(message),
        }
    }
}

impl std::error::Error for LspError {}
