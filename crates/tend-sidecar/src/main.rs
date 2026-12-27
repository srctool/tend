// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

//! Started by Croft for the `lsp` part. stdout carries the protocol; logs go to stderr.

use std::sync::Arc;

use tend_core::lsp::process;

fn main() {
    let mut args = std::env::args().skip(1);
    // For development, until Croft can list the installed language extensions (croft#305).
    let extensions = match (args.next().as_deref(), args.next()) {
        (Some("--extensions"), Some(folder)) => tend_sidecar::extensions_in(folder.as_ref()),
        _ => Vec::new(),
    };
    tend_sidecar::serve(
        std::io::stdin().lock(),
        Box::new(std::io::stdout()),
        extensions,
        Arc::new(|command, args, root| process(command.to_owned(), args.to_vec(), root)),
    );
}
