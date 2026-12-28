// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

//! `sourcekit-lsp` reads an Xcode project through `compile_commands.json`, made from the log of
//! an `xcodebuild` run (FR-19). A build runs the project's own build steps, so it happens only
//! when the user asks for it.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::SystemTime;

use serde_json::Value;
use tend_core::xcode;

/// What a build needs to know: the folder, and the workspace or project in it.
#[derive(Debug, PartialEq)]
pub struct Container {
    pub folder: PathBuf,
    flag: &'static str,
    name: String,
}

fn contained(folder: &Path) -> Option<Container> {
    let mut names: Vec<String> = std::fs::read_dir(folder)
        .ok()?
        .flatten()
        .filter_map(|entry| entry.file_name().into_string().ok())
        .collect();
    names.sort();
    // A workspace wins: CocoaPods and Flutter build through theirs.
    [("-workspace", ".xcworkspace"), ("-project", ".xcodeproj")]
        .into_iter()
        .find_map(|(flag, suffix)| {
            let name = names.iter().find(|name| name.ends_with(suffix))?;
            Some(Container {
                folder: folder.to_path_buf(),
                flag,
                name: name.clone(),
            })
        })
}

/// In the project's root, else where Flutter and most app templates keep it.
pub fn container(root: &Path) -> Option<Container> {
    ["", "ios", "macos"]
        .into_iter()
        .find_map(|sub| contained(&root.join(sub)))
}

/// Runs `xcodebuild` in a folder; `Err` holds why it failed.
pub type Run = dyn Fn(&[&str], &Path) -> Result<String, String>;

pub fn xcodebuild(args: &[&str], folder: &Path) -> Result<String, String> {
    let output = Command::new("xcodebuild")
        .args(args)
        .current_dir(folder)
        .output()
        .map_err(|_| "xcodebuild was not found: Swift needs Xcode, on macOS".to_owned())?;
    let text = String::from_utf8_lossy(&output.stdout).into_owned();
    if output.status.success() {
        return Ok(text);
    }
    let why = text
        .lines()
        .chain(
            std::str::from_utf8(&output.stderr)
                .unwrap_or_default()
                .lines(),
        )
        .find(|line| line.contains("error:"))
        .unwrap_or("xcodebuild failed");
    Err(why.trim().to_owned())
}

/// The scheme named after the container or `Runner` (Flutter), else the first.
fn scheme(listed: &str, container: &str) -> Option<String> {
    let listed: Value = serde_json::from_str(&listed[listed.find('{')?..]).ok()?;
    let schemes: Vec<&str> = ["workspace", "project"]
        .iter()
        .find_map(|key| listed[*key]["schemes"].as_array())?
        .iter()
        .filter_map(Value::as_str)
        .collect();
    let stem = container.split('.').next().unwrap_or_default();
    [stem, "Runner"]
        .into_iter()
        .find(|wanted| schemes.contains(wanted))
        .or_else(|| schemes.first().copied())
        .map(str::to_owned)
}

/// Builds and writes the database beside the container; answers how many files it holds.
pub fn build(found: &Container, run: &Run) -> Result<usize, String> {
    let Container { folder, flag, name } = found;
    let listed = run(&["-list", "-json", flag, name], folder)?;
    let scheme = scheme(&listed, name).ok_or("the Xcode project has no scheme to build")?;
    let previous = xcode::read_database(folder).map_err(|error| error.to_string())?;
    let started = SystemTime::now();
    let mut args = vec![*flag, name.as_str(), "-scheme", &scheme];
    args.extend(["COMPILER_INDEX_STORE_ENABLE=YES", "CODE_SIGNING_ALLOWED=NO"]);
    // An incremental build logs only what it compiled, so the first one starts clean.
    if previous.is_none() {
        args.push("clean");
    }
    args.push("build");
    // iOS apps build for a simulator without signing; a macOS app has no such destination.
    let mut simulator = args.clone();
    simulator.extend(["-destination", "generic/platform=iOS Simulator"]);
    let log = run(&simulator, folder).or_else(|_| run(&args, folder))?;
    let spelled = folder.to_string_lossy();
    let next = xcode::parse_log(&log, &spelled, |list| std::fs::read_to_string(list).ok())
        .map_err(|error| error.to_string())?;
    let database = xcode::merge(previous.map(|(old, _)| old).unwrap_or_default(), next);
    xcode::write_database(folder, &database, started).map_err(|error| error.to_string())?;
    Ok(database.len())
}

/// What to tell the user when the build information cannot be trusted.
pub fn advice(root: &Path) -> Option<&'static str> {
    let found = container(root)?;
    match xcode::check(&found.folder) {
        Ok(None) => Some("No Xcode build information yet: run Update Xcode Build Information."),
        Ok(Some(state)) if state.is_stale() => {
            Some("Xcode build information is out of date: run Update Xcode Build Information.")
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    #[test]
    fn fr19_builds_the_right_scheme_and_writes_the_database() {
        let temp = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(temp.path().join("ios/Runner.xcodeproj")).unwrap();
        std::fs::create_dir_all(temp.path().join("ios/Runner.xcworkspace")).unwrap();
        assert_eq!(advice(temp.path()).map(|a| a.contains("yet")), Some(true));
        let found = container(temp.path()).unwrap();
        assert_eq!(found.name, "Runner.xcworkspace");

        let asked = Arc::new(Mutex::new(Vec::new()));
        let seen = Arc::clone(&asked);
        let run = move |args: &[&str], _: &Path| {
            seen.lock().unwrap().push(args.join(" "));
            if args[0] == "-list" {
                return Ok(r#"noise {"workspace":{"schemes":["Pods","Runner"]}}"#.to_owned());
            }
            if args.contains(&"-destination") {
                return Err("no simulator".into());
            }
            Ok("/x/clang -x objective-c -c /a.m".to_owned())
        };
        assert_eq!(build(&found, &run), Ok(1));
        let asked = asked.lock().unwrap();
        assert!(asked[1].contains("-scheme Runner"));
        assert!(asked[1].contains("clean build"));
        assert!(asked[2].ends_with("build"));
        assert!(found.folder.join(xcode::DATABASE).is_file());
    }

    /// Real `xcodebuild` on a folder named by the environment; run by hand on macOS.
    #[test]
    #[ignore = "needs Xcode and TEND_XCODE_FOLDER"]
    fn fr19_builds_a_real_project() {
        let folder = std::env::var("TEND_XCODE_FOLDER").unwrap();
        let found = container(Path::new(&folder)).unwrap();
        println!("{:?}", build(&found, &xcodebuild));
    }
}
