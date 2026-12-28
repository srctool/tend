// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

//! A language extension's manifest (`srctool.tend/language@1`), and where its server starts.

use std::path::{Path, PathBuf};

use serde::Deserialize;

pub const INTERFACE: &str = "srctool.tend/language@1";

/// The keys of `sprout.toml` that matter here.
#[derive(Deserialize)]
struct Manifest {
    id: String,
    extends: String,
}

/// `language.toml`, beside the manifest: Croft's manifest takes no keys of an interface's own.
#[derive(Deserialize)]
struct Data {
    language: Language,
}

#[derive(Debug)]
pub struct Extension {
    pub id: String,
    pub language: Language,
}

#[derive(Debug, Deserialize)]
pub struct Language {
    /// Exact file names, or `*` followed by a suffix.
    pub files: Vec<String>,
    pub server: Command,
    pub debugger: Option<Command>,
    pub tests: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Command {
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
}

#[derive(Debug)]
pub enum ManifestError {
    Read(std::io::Error),
    Toml(toml::de::Error),
    /// The manifest extends something else.
    Interface(String),
}

impl Extension {
    pub fn parse(manifest: &str, language: &str) -> Result<Self, ManifestError> {
        let manifest: Manifest = toml::from_str(manifest).map_err(ManifestError::Toml)?;
        if manifest.extends != INTERFACE {
            return Err(ManifestError::Interface(manifest.extends));
        }
        let data: Data = toml::from_str(language).map_err(ManifestError::Toml)?;
        Ok(Self {
            id: manifest.id,
            language: data.language,
        })
    }

    /// The extension installed in `folder`.
    pub fn load(folder: &Path) -> Result<Self, ManifestError> {
        let read = |name| std::fs::read_to_string(folder.join(name)).map_err(ManifestError::Read);
        Self::parse(&read("sprout.toml")?, &read("language.toml")?)
    }
}

impl Language {
    pub fn handles(&self, file_name: &str) -> bool {
        self.files
            .iter()
            .any(|pattern| match pattern.strip_prefix('*') {
                Some(suffix) => file_name.ends_with(suffix),
                None => file_name == pattern,
            })
    }
}

/// The closest folder above `file`, up to the project root, that holds one of the markers.
/// Paths are compared as written: symlinks are not resolved.
pub fn nearest_root(file: &Path, project: &Path, markers: &[&str]) -> Option<PathBuf> {
    file.ancestors()
        .skip(1)
        .take_while(|folder| folder.starts_with(project))
        .find(|folder| markers.iter().any(|marker| folder.join(marker).exists()))
        .map(Path::to_path_buf)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    const MANIFEST: &str = r#"
id = "srctool.tend-flutter"
kind = "extension"
extends = "srctool.tend/language@1"
"#;

    const DART: &str = r#"
[language]
files = ["*.dart", "pubspec.yaml"]
server = { command = "dart", args = ["language-server", "--protocol=lsp"] }
debugger = { command = "flutter", args = ["debug_adapter"] }
tests = "flutter-test"

[devices]
uses = "devices"
"#;

    #[test]
    fn fr19_reads_an_extension_folder() {
        let folder = tempfile::tempdir().unwrap();
        fs::write(folder.path().join("sprout.toml"), MANIFEST).unwrap();
        assert!(matches!(
            Extension::load(folder.path()),
            Err(ManifestError::Read(_))
        ));
        fs::write(folder.path().join("language.toml"), DART).unwrap();
        let extension = Extension::load(folder.path()).unwrap();
        assert_eq!(extension.id, "srctool.tend-flutter");
        assert_eq!(extension.language.server.command, "dart");
        assert_eq!(
            extension.language.server.args,
            ["language-server", "--protocol=lsp"]
        );
        assert!(extension.language.handles("main.dart"));
        assert!(extension.language.handles("pubspec.yaml"));
        assert!(!extension.language.handles("main.dart.bak"));
    }

    #[test]
    fn fr19_refuses_another_interface() {
        let other = MANIFEST.replace("language@1", "language@2");
        assert!(matches!(
            Extension::parse(&other, DART),
            Err(ManifestError::Interface(_))
        ));
        assert!(matches!(
            Extension::parse("id = 1", DART),
            Err(ManifestError::Toml(_))
        ));
    }

    #[test]
    fn fr19_root_is_the_nearest_marker_inside_the_project() {
        let temp = tempfile::tempdir().unwrap();
        let project = temp.path().join("project");
        let app = project.join("apps/one");
        fs::create_dir_all(app.join("lib")).unwrap();
        fs::write(app.join("pubspec.yaml"), "").unwrap();
        // A marker above the project must not be used.
        fs::write(temp.path().join("build.gradle"), "").unwrap();

        let file = app.join("lib/main.dart");
        assert_eq!(
            nearest_root(&file, &project, &["pubspec.yaml"]),
            Some(app.clone())
        );
        assert_eq!(nearest_root(&file, &project, &["build.gradle"]), None);
        assert_eq!(nearest_root(temp.path(), &project, &["build.gradle"]), None);
    }
}
