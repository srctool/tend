// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

//! Kotlin (FR-19, M2-3).

use std::fmt;
use std::path::{Path, PathBuf};

use crate::language::nearest_root;

/// Why Kotlin's server has no project: without Gradle it finds only definitions and file
/// symbols (plans/M0-results.md).
#[derive(Debug, PartialEq, Eq)]
pub struct NoGradleBuild;

impl fmt::Display for NoGradleBuild {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(
            "Kotlin needs a Gradle build: no settings.gradle(.kts) or build.gradle(.kts) \
             from this file up to the project's folder",
        )
    }
}

impl std::error::Error for NoGradleBuild {}

/// The Gradle build `file` belongs to. A settings file names the whole build, so it wins over
/// a module's own build file (Flutter's `android/` over `android/app/`).
pub fn root(file: &Path, project: &Path) -> Result<PathBuf, NoGradleBuild> {
    nearest_root(file, project, &["settings.gradle.kts", "settings.gradle"])
        .or_else(|| nearest_root(file, project, &["build.gradle.kts", "build.gradle"]))
        .ok_or(NoGradleBuild)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::language::Extension;
    use std::fs;

    fn touch(path: &Path) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, "").unwrap();
    }

    #[test]
    fn fr19_kotlin_manifest_names_its_files_and_server() {
        let manifest = include_str!("../../../../extensions/kotlin/sprout.toml");
        let data = include_str!("../../../../extensions/kotlin/language.toml");
        let extension = Extension::parse(manifest, data).unwrap();
        assert_eq!(extension.id, "srctool.tend-kotlin");
        assert_eq!(extension.language.server.command, "intellij-server");
        assert_eq!(extension.language.server.args, ["--stdio"]);
        assert!(extension.language.handles("Main.kt"));
        assert!(extension.language.handles("build.gradle.kts"));
        assert!(!extension.language.handles("Main.java"));
    }

    #[test]
    fn fr19_kotlin_root_is_the_gradle_build_not_the_module() {
        let temp = tempfile::tempdir().unwrap();
        let android = temp.path().join("android");
        touch(&android.join("settings.gradle.kts"));
        touch(&android.join("build.gradle.kts"));
        touch(&android.join("app/build.gradle.kts"));
        let file = android.join("app/src/main/kotlin/Main.kt");
        assert_eq!(root(&file, temp.path()), Ok(android));
    }

    #[test]
    fn fr19_kotlin_root_without_settings_is_the_nearest_build_file() {
        let temp = tempfile::tempdir().unwrap();
        touch(&temp.path().join("lib/build.gradle"));
        let file = temp.path().join("lib/src/Main.kt");
        assert_eq!(root(&file, temp.path()), Ok(temp.path().join("lib")));
    }

    #[test]
    fn fr19_lone_kotlin_file_says_why() {
        let temp = tempfile::tempdir().unwrap();
        let project = temp.path().join("project");
        // A Gradle build above the project is not this file's.
        touch(&temp.path().join("settings.gradle"));
        let error = root(&project.join("Main.kt"), &project).unwrap_err();
        assert_eq!(error, NoGradleBuild);
        assert!(error.to_string().contains("Gradle"));
    }
}
