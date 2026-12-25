// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

//! Dart (FR-19, M2-2).

use std::path::{Path, PathBuf};

use crate::language::nearest_root;

/// The package `file` belongs to, inside `project`: where `dart language-server` starts.
/// `None` when no `pubspec.yaml` is found.
pub fn root(file: &Path, project: &Path) -> Option<PathBuf> {
    nearest_root(file, project, &["pubspec.yaml"])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::language::Extension;
    use std::fs;

    #[test]
    fn fr19_dart_root_and_command() {
        let manifest =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../../extensions/flutter/sprout.toml");
        let extension = Extension::parse(&fs::read_to_string(manifest).unwrap()).unwrap();
        assert_eq!(extension.id, "srctool.tend-flutter");
        assert_eq!(extension.language.server.command, "dart");
        assert_eq!(
            extension.language.server.args,
            ["language-server", "--protocol=lsp"]
        );
        assert!(extension.language.handles("main.dart"));
        assert!(extension.language.handles("pubspec.yaml"));
        assert!(!extension.language.handles("Main.kt"));

        // A Flutter app with a package inside it: each file gets its closest package.
        let temp = tempfile::tempdir().unwrap();
        let app = temp.path().join("app");
        let package = app.join("packages/one");
        fs::create_dir_all(app.join("lib")).unwrap();
        fs::create_dir_all(package.join("lib")).unwrap();
        fs::write(app.join("pubspec.yaml"), "").unwrap();
        fs::write(package.join("pubspec.yaml"), "").unwrap();

        assert_eq!(root(&app.join("lib/main.dart"), &app), Some(app.clone()));
        assert_eq!(
            root(&package.join("lib/one.dart"), &app),
            Some(package.clone())
        );
        // A pubspec above the project is not the project's.
        assert_eq!(root(&app.join("lib/main.dart"), &app.join("lib")), None);
    }
}
