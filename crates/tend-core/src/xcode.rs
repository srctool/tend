// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

//! Xcode build information for sourcekit-lsp (M2-4): `compile_commands.json` from the log of an
//! `xcodebuild build`, and whether it is older than the sources. Nothing here starts a process.
//!
//! Paths in a log stay strings, exactly as the build wrote them: the index follows that spelling
//! (M0-results), and a log with macOS paths has to parse the same on any system.

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;
use std::time::SystemTime;
use std::{fmt, fs, io};

use serde::{Deserialize, Serialize};

pub const DATABASE: &str = "compile_commands.json";

/// One entry of the compilation database.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct CompileCommand {
    pub directory: String,
    pub file: String,
    pub arguments: Vec<String>,
}

#[derive(Debug, PartialEq, Eq)]
pub enum LogError {
    /// A compiler line with an unfinished quote or escape.
    Quoting { line: usize },
    /// The list of Swift sources that a compiler line names could not be read.
    FileList(String),
}

impl fmt::Display for LogError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Quoting { line } => write!(f, "line {line} of the build log is cut off"),
            Self::FileList(path) => write!(f, "cannot read the list of Swift files {path}"),
        }
    }
}

impl std::error::Error for LogError {}

/// The compile commands of the Swift and Objective-C files in a build log, sorted by file.
/// `folder` is the project's folder; `file_list` reads a `.SwiftFileList` the log points to.
///
/// An incremental build logs only what it compiled again: see [`merge`]. The build has to run with
/// `COMPILER_INDEX_STORE_ENABLE=YES`: `xcodebuild` alone writes no index, and without one
/// `sourcekit-lsp` finds no usages.
pub fn parse_log(
    log: &str,
    folder: &str,
    mut file_list: impl FnMut(&str) -> Option<String>,
) -> Result<Vec<CompileCommand>, LogError> {
    let mut entries = BTreeMap::new();
    for (index, line) in log.lines().enumerate() {
        let line = line.trim();
        let split =
            |command: &str| shlex::split(command).ok_or(LogError::Quoting { line: index + 1 });
        if let Some(command) = line.strip_prefix("builtin-Swift-Compilation -- ") {
            let arguments = split(command)?;
            for list in arguments
                .iter()
                .filter_map(|a| a.strip_prefix('@'))
                .filter(|a| a.ends_with(".SwiftFileList"))
            {
                let sources =
                    file_list(list).ok_or_else(|| LogError::FileList(list.to_string()))?;
                for source in sources.lines().filter(|l| !l.is_empty()) {
                    entries.insert(unescape(source), arguments.clone());
                }
            }
        } else if line.contains("/clang -x objective-c") {
            let arguments = split(line)?;
            // Other lines only mention the compiler: dependency scans, for one.
            let compiler = arguments.first().is_some_and(|a| a.ends_with("/clang"));
            let objective_c = arguments
                .windows(2)
                .any(|a| a[0] == "-x" && (a[1] == "objective-c" || a[1] == "objective-c++"));
            let source = arguments
                .windows(2)
                .find(|a| a[0] == "-c")
                .map(|a| a[1].clone());
            if let (true, true, Some(source)) = (compiler, objective_c, source) {
                entries.insert(source, arguments);
            }
        }
    }
    Ok(entries
        .into_iter()
        .map(|(file, arguments)| CompileCommand {
            directory: folder.to_string(),
            file,
            arguments,
        })
        .collect())
}

/// A `.SwiftFileList` escapes spaces and the like with a backslash.
fn unescape(line: &str) -> String {
    let mut characters = line.chars();
    let mut path = String::with_capacity(line.len());
    while let Some(c) = characters.next() {
        match c {
            '\\' => path.extend(characters.next()),
            _ => path.push(c),
        }
    }
    path
}

/// The database after another build: its entries replace those of the same file, the rest stay.
pub fn merge(previous: Vec<CompileCommand>, next: Vec<CompileCommand>) -> Vec<CompileCommand> {
    previous
        .into_iter()
        .chain(next)
        .map(|command| (command.file.clone(), command))
        .collect::<BTreeMap<_, _>>()
        .into_values()
        .collect()
}

/// A Swift, Objective-C or header file of the project, and when it last changed.
#[derive(Debug)]
pub struct Source {
    pub path: String,
    pub modified: SystemTime,
}

/// Why the build information no longer matches the sources.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Staleness {
    /// Changed after the build.
    pub changed: Vec<String>,
    /// Compiled sources the build information does not have.
    pub missing: Vec<String>,
    /// In the build information, but gone.
    pub removed: Vec<String>,
}

impl Staleness {
    pub fn is_stale(&self) -> bool {
        *self != Self::default()
    }
}

/// Compares the database, built at `built`, with the sources. Headers have no entry of their own,
/// so they can only be changed.
pub fn staleness(
    database: &[CompileCommand],
    built: SystemTime,
    sources: &[Source],
    exists: impl Fn(&str) -> bool,
) -> Staleness {
    let known: BTreeSet<&str> = database.iter().map(|c| c.file.as_str()).collect();
    Staleness {
        changed: sources
            .iter()
            .filter(|s| s.modified > built)
            .map(|s| s.path.clone())
            .collect(),
        missing: sources
            .iter()
            .filter(|s| !s.path.ends_with(".h") && !known.contains(s.path.as_str()))
            .map(|s| s.path.clone())
            .collect(),
        removed: known
            .into_iter()
            .filter(|file| !exists(file))
            .map(str::to_string)
            .collect(),
    }
}

/// The sources under `root`, spelled from `root` as given, sorted. Hidden folders, what
/// CocoaPods, Flutter and Xcode generate, and package manifests are left out.
pub fn sources(root: &Path) -> io::Result<Vec<Source>> {
    let mut found = Vec::new();
    let mut folders = vec![root.to_path_buf()];
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(folder)? {
            let entry = entry?;
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if name.starts_with('.') {
                continue;
            }
            let path = entry.path();
            // A linked folder is not followed: it can loop.
            if entry.file_type()?.is_dir() {
                if !matches!(&*name, "Pods" | "build" | "DerivedData" | "ephemeral") {
                    folders.push(path);
                }
            } else if name != "Package.swift"
                && path
                    .extension()
                    .is_some_and(|e| ["swift", "m", "mm", "h"].iter().any(|x| e == *x))
            {
                // A broken link has nothing to compile.
                if let (Some(path), Ok(data)) = (path.to_str(), fs::metadata(&path)) {
                    found.push(Source {
                        path: path.to_string(),
                        modified: data.modified()?,
                    });
                }
            }
        }
    }
    found.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(found)
}

/// The database in `root` and when it was built; `None` when there is none yet.
pub fn read_database(root: &Path) -> io::Result<Option<(Vec<CompileCommand>, SystemTime)>> {
    let path = root.join(DATABASE);
    let text = match fs::read(&path) {
        Ok(text) => text,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error),
    };
    let database = serde_json::from_slice(&text)?;
    Ok(Some((database, fs::metadata(path)?.modified()?)))
}

/// Writes the database into `root`, dated with the build's start: a file saved while the build
/// ran may not be in it.
pub fn write_database(
    root: &Path,
    database: &[CompileCommand],
    build_started: SystemTime,
) -> io::Result<()> {
    let path = root.join(DATABASE);
    fs::write(&path, serde_json::to_vec_pretty(database)?)?;
    fs::File::options()
        .write(true)
        .open(path)?
        .set_modified(build_started)
}

/// The state of the build information in `root`; `None` when there is none yet, which the caller
/// must not show as "no usages".
pub fn check(root: &Path) -> io::Result<Option<Staleness>> {
    let Some((database, built)) = read_database(root)? else {
        return Ok(None);
    };
    Ok(Some(staleness(&database, built, &sources(root)?, |file| {
        Path::new(file).exists()
    })))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    // Recorded from `xcodebuild build COMPILER_INDEX_STORE_ENABLE=YES` of tests/fixtures/xcode
    // (Xcode 27.2), with the build folder, device id and process id replaced. `incremental` is the next build after one
    // change to Counter.m.
    const LOG: &str = include_str!("../../../tests/fixtures/xcode/xcodebuild.log");
    const INCREMENTAL: &str =
        include_str!("../../../tests/fixtures/xcode/xcodebuild-incremental.log");
    const SWIFT_FILES: &str = include_str!("../../../tests/fixtures/xcode/Fixture.SwiftFileList");

    const FOLDER: &str = "/tmp/tend-fixture/Tend Fixture";

    fn file_list(path: &str) -> Option<String> {
        path.ends_with("/Objects-normal/arm64/Fixture.SwiftFileList")
            .then(|| SWIFT_FILES.to_string())
    }

    fn files(database: &[CompileCommand]) -> Vec<&str> {
        database
            .iter()
            .map(|c| c.file.strip_prefix(FOLDER).unwrap())
            .collect()
    }

    fn command(file: &str) -> CompileCommand {
        CompileCommand {
            directory: FOLDER.into(),
            file: file.into(),
            arguments: vec![],
        }
    }

    #[test]
    fn fr19_parses_a_recorded_xcodebuild_log() {
        let database = parse_log(LOG, FOLDER, file_list).unwrap();
        assert_eq!(
            files(&database),
            [
                "/Fixture/Counter.m",
                "/Fixture/Greeting.swift",
                "/Fixture/More Sources/Call Site.swift",
                "/Fixture/More Sources/Twice.mm",
            ]
        );
        for entry in &database {
            assert_eq!(entry.directory, FOLDER);
        }

        let objc = &database[0].arguments;
        assert!(objc[0].ends_with("/usr/bin/clang"));
        assert!(objc.windows(2).any(|a| a == ["-x", "objective-c"]));
        assert!(objc.contains(&"-fmessage-length=0".to_string()));
        assert!(objc.contains(&"-index-store-path".to_string()));
        assert!(
            objc.windows(2)
                .any(|a| a[0] == "-c" && a[1] == database[0].file)
        );

        let swift = &database[1].arguments;
        assert!(swift[0].ends_with("/usr/bin/swiftc"));
        assert!(swift.windows(2).any(|a| a == ["-module-name", "Fixture"]));
        assert!(
            swift
                .windows(2)
                .any(|a| a == ["-working-directory", FOLDER])
        );
        assert_eq!(*swift, database[2].arguments);
    }

    #[test]
    fn fr19_paths_are_kept_as_the_build_wrote_them() {
        let log = LOG.replace("/tmp/tend-fixture", "/private/tmp/tend-fixture");
        let list = |path: &str| {
            file_list(path).map(|l| l.replace("/tmp/tend-fixture", "/private/tmp/tend-fixture"))
        };
        let database = parse_log(&log, FOLDER, list).unwrap();
        assert!(database.iter().all(|c| c.file.starts_with("/private/tmp/")));
    }

    #[test]
    fn fr19_an_incremental_log_updates_without_losing_files() {
        let full = parse_log(LOG, FOLDER, file_list).unwrap();
        let next = parse_log(INCREMENTAL, FOLDER, file_list).unwrap();
        assert_eq!(files(&next), ["/Fixture/Counter.m"]);
        assert_eq!(files(&merge(full.clone(), next)), files(&full));
    }

    #[test]
    fn fr19_a_log_that_cannot_be_read_is_an_error() {
        assert!(matches!(
            parse_log(LOG, FOLDER, |_| None),
            Err(LogError::FileList(_))
        ));
        assert!(matches!(
            parse_log("builtin-Swift-Compilation -- 'open", FOLDER, file_list),
            Err(LogError::Quoting { line: 1 })
        ));
    }

    #[test]
    fn fr19_detects_stale_build_information() {
        let built = SystemTime::UNIX_EPOCH + Duration::from_secs(1_000);
        let before = built - Duration::from_secs(1);
        let after = built + Duration::from_secs(1);
        let source = |path: &str, modified| Source {
            path: path.into(),
            modified,
        };
        let database = [command("/p/a.swift"), command("/p/b.m")];
        let fresh = [
            source("/p/a.swift", before),
            source("/p/b.m", built),
            source("/p/b.h", before),
        ];
        assert!(!staleness(&database, built, &fresh, |_| true).is_stale());

        let sources = [
            source("/p/a.swift", after),
            source("/p/b.m", before),
            source("/p/b.h", after),
            source("/p/new.mm", before),
        ];
        let stale = staleness(&database, built, &sources, |file| file != "/p/b.m");
        assert!(stale.is_stale());
        assert_eq!(stale.changed, ["/p/a.swift", "/p/b.h"]);
        assert_eq!(stale.missing, ["/p/new.mm"]);
        assert_eq!(stale.removed, ["/p/b.m"]);
    }

    #[test]
    fn fr19_stale_build_information_is_found_on_disk() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        let write = |parts: &[&str]| {
            let path = parts
                .iter()
                .fold(root.to_path_buf(), |p, part| p.join(part));
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(&path, "").unwrap();
            path.to_str().unwrap().to_string()
        };
        let main = write(&["App", "main.swift"]);
        write(&["Package.swift"]);
        write(&["Pods", "Lib", "lib.m"]);
        write(&["build", "gen.m"]);
        write(&[".symlinks", "plugin.m"]);
        write(&["Flutter", "ephemeral", "gen.swift"]);
        write(&["App", "notes.txt"]);
        assert!(check(root).unwrap().is_none());

        let built = SystemTime::now() + Duration::from_secs(60);
        write_database(root, &[command(&main)], built).unwrap();
        assert!(!check(root).unwrap().unwrap().is_stale());
        assert_eq!(read_database(root).unwrap().unwrap().0, [command(&main)]);

        let added = write(&["App", "added.swift"]);
        assert_eq!(check(root).unwrap().unwrap().missing, [added]);
    }
}
