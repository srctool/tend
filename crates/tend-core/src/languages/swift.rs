// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

//! Swift and Objective-C (FR-19, M2-4). `sourcekit-lsp` reads a Swift package by itself; an Xcode
//! project also needs the build information of [`crate::xcode`].

use std::fmt;
use std::path::{Path, PathBuf};

/// Where `sourcekit-lsp` starts for a file.
#[derive(Debug, PartialEq, Eq)]
pub enum Root {
    /// A folder with `Package.swift`.
    Package(PathBuf),
    /// A folder with an `.xcodeproj` or `.xcworkspace`.
    Xcode(PathBuf),
}

#[derive(Debug)]
pub struct Unsupported;

impl fmt::Display for Unsupported {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Swift and Objective-C need macOS with Xcode")
    }
}

impl std::error::Error for Unsupported {}

/// Tend offers Swift and Objective-C on macOS only. `os` is `std::env::consts::OS`.
pub fn check_platform(os: &str) -> Result<(), Unsupported> {
    if os == "macos" {
        Ok(())
    } else {
        Err(Unsupported)
    }
}

/// The closest package or Xcode project above `file`, up to the project root.
pub fn root(file: &Path, project: &Path) -> Option<Root> {
    file.ancestors()
        .skip(1)
        .take_while(|folder| folder.starts_with(project))
        .find_map(|folder| {
            if folder.join("Package.swift").is_file() {
                return Some(Root::Package(folder.to_path_buf()));
            }
            // An unreadable folder has no project that could be built.
            let has_project = folder.read_dir().ok()?.flatten().any(|entry| {
                Path::new(&entry.file_name())
                    .extension()
                    .is_some_and(|e| e == "xcodeproj" || e == "xcworkspace")
            });
            has_project.then(|| Root::Xcode(folder.to_path_buf()))
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::language::Extension;
    use std::fs;

    const MANIFEST: &str = include_str!("../../../../extensions/swift/sprout.toml");

    #[test]
    fn fr19_swift_manifest_starts_sourcekit_lsp() {
        let data = include_str!("../../../../extensions/swift/language.toml");
        let extension = Extension::parse(MANIFEST, data).unwrap();
        assert_eq!(extension.id, "srctool.tend-swift");
        assert_eq!(extension.language.server.command, "sourcekit-lsp");
        for file in ["A.swift", "A.m", "A.mm", "A.h", "Package.swift"] {
            assert!(extension.language.handles(file), "{file}");
        }
        assert!(!extension.language.handles("A.kt"));
    }

    #[test]
    fn fr19_swift_needs_macos() {
        assert!(check_platform("macos").is_ok());
        for other in ["linux", "windows"] {
            let message = check_platform(other).unwrap_err().to_string();
            assert!(message.contains("macOS"), "{message}");
        }
    }

    #[test]
    fn fr19_swift_root_is_the_nearest_xcode_project_or_package() {
        let temp = tempfile::tempdir().unwrap();
        let project = temp.path().join("app");
        let ios = project.join("ios");
        let package = ios.join("Packages/Kit");
        fs::create_dir_all(ios.join("Runner.xcodeproj")).unwrap();
        fs::create_dir_all(ios.join("Runner")).unwrap();
        fs::create_dir_all(package.join("Sources")).unwrap();
        fs::write(package.join("Package.swift"), "").unwrap();
        // Above the project: must not be used.
        fs::create_dir_all(temp.path().join("Other.xcworkspace")).unwrap();

        assert_eq!(
            root(&ios.join("Runner/AppDelegate.swift"), &project),
            Some(Root::Xcode(ios.clone()))
        );
        assert_eq!(
            root(&package.join("Sources/Kit.swift"), &project),
            Some(Root::Package(package.clone()))
        );
        assert_eq!(root(&project.join("lib/main.swift"), &project), None);
    }
}
