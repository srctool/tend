// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

//! Downloaded tools, behind a licence where one applies (M2-3).
//!
//! Nothing here reaches the network: the download is the caller's (Croft's `tools.ensure`).

use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};

pub struct Pin {
    pub name: &'static str,
    pub version: &'static str,
    /// The licence the user accepts before any download. Without one, nothing is downloaded.
    pub licence: Option<&'static str>,
    pub archives: &'static [Archive],
}

pub struct Archive {
    /// As `std::env::consts::OS` and `ARCH` spell them.
    pub os: &'static str,
    pub arch: &'static str,
    pub url: &'static str,
    pub sha256: &'static str,
}

/// JetBrains' standalone Kotlin server. Versions and checksums are from
/// github.com/Kotlin/kotlin-lsp, RELEASES.md, and the `.sha256` files it links (2026-12-25).
/// That page states no licence for this archive (its licence note is about the VS Code
/// extension), so `licence` stays empty and the server is not downloaded.
pub const KOTLIN_SERVER: Pin = Pin {
    name: "kotlin-server",
    version: "271.6135.0",
    licence: None,
    archives: &[
        Archive {
            os: "macos",
            arch: "x86_64",
            url: "https://download.jetbrains.com/language-server/kotlin-server/271.6135.0/kotlin-server-271.6135.0.sit",
            sha256: "cce783ac0fc597393cbe50b5fc932be447ce08416f7e128ab966d55b3bf9cc5f",
        },
        Archive {
            os: "macos",
            arch: "aarch64",
            url: "https://download.jetbrains.com/language-server/kotlin-server/271.6135.0/kotlin-server-271.6135.0-aarch64.sit",
            sha256: "12292300886d9c796b7fa85aebf9d20ad48817777f5e236c287f0a3bb092cb9e",
        },
        Archive {
            os: "linux",
            arch: "x86_64",
            url: "https://download.jetbrains.com/language-server/kotlin-server/271.6135.0/kotlin-server-271.6135.0.tar.gz",
            sha256: "e0407b58bd94622dad6ceb8752cb146b970fdaa12ee6ea8d34d36a1b1f9fd08d",
        },
        Archive {
            os: "linux",
            arch: "aarch64",
            url: "https://download.jetbrains.com/language-server/kotlin-server/271.6135.0/kotlin-server-271.6135.0-aarch64.tar.gz",
            sha256: "275753f169c46c596d09caae44858077b625a57e164ddea5273441b7fd783353",
        },
        Archive {
            os: "windows",
            arch: "x86_64",
            url: "https://download.jetbrains.com/language-server/kotlin-server/271.6135.0/kotlin-server-271.6135.0.win.zip",
            sha256: "2f64aa45b87fc5defde63ca67c1bd63eda582a4b2c352f39901201ebc6316e0f",
        },
        Archive {
            os: "windows",
            arch: "aarch64",
            url: "https://download.jetbrains.com/language-server/kotlin-server/271.6135.0/kotlin-server-271.6135.0-aarch64.win.zip",
            sha256: "22b2c3b8dd9138a012c5ffdf252f8d867dd0e08d4e3c9b36f04f2a5a7be13f9b",
        },
    ],
};

#[derive(Debug)]
pub enum ToolError {
    /// The pin has no licence link, so there is nothing the user could have accepted.
    LicenceUnknown,
    LicenceNotAccepted,
    /// No archive for this system.
    Unsupported,
    /// The downloaded file is not the pinned one. It has been removed.
    Checksum,
    Io(io::Error),
}

impl From<io::Error> for ToolError {
    fn from(error: io::Error) -> Self {
        Self::Io(error)
    }
}

impl Pin {
    pub fn archive(&self, os: &str, arch: &str) -> Option<&Archive> {
        self.archives
            .iter()
            .find(|archive| archive.os == os && archive.arch == arch)
    }
}

/// The verified archive in `cache`, fetched if it is not there yet. `accepted` is the licence
/// link the user agreed to: a pin with another link has to be accepted again. `fetch` writes
/// what the URL holds to the given path.
pub fn ensure(
    pin: &Pin,
    os: &str,
    arch: &str,
    cache: &Path,
    accepted: Option<&str>,
    fetch: impl FnOnce(&str, &Path) -> io::Result<()>,
) -> Result<PathBuf, ToolError> {
    let licence = pin.licence.ok_or(ToolError::LicenceUnknown)?;
    if accepted != Some(licence) {
        return Err(ToolError::LicenceNotAccepted);
    }
    let archive = pin.archive(os, arch).ok_or(ToolError::Unsupported)?;
    let file_name = archive.url.rsplit('/').next().unwrap_or(pin.name);
    let folder = cache.join(pin.name).join(pin.version);
    let target = folder.join(file_name);
    if target.is_file() {
        if matches(&target, archive.sha256)? {
            return Ok(target);
        }
        fs::remove_file(&target)?;
    }

    fs::create_dir_all(&folder)?;
    // Under another name until verified, so an interrupted download is never taken for the tool.
    let part = folder.join(format!("{file_name}.part"));
    let result = fetch(archive.url, &part)
        .map_err(ToolError::Io)
        .and_then(|()| match matches(&part, archive.sha256)? {
            true => Ok(fs::rename(&part, &target)?),
            false => Err(ToolError::Checksum),
        });
    match result {
        Ok(()) => Ok(target),
        Err(error) => {
            // The first error says what went wrong; `fetch` may not have created the file.
            let _ = fs::remove_file(&part);
            Err(error)
        }
    }
}

fn matches(file: &Path, sha256: &str) -> io::Result<bool> {
    // In chunks: the archives are hundreds of megabytes.
    let mut reader = fs::File::open(file)?;
    let mut hasher = Sha256::new();
    let mut chunk = vec![0; 64 * 1024];
    loop {
        match reader.read(&mut chunk)? {
            0 => break,
            read => hasher.update(&chunk[..read]),
        }
    }
    let digest: String = hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    Ok(digest.eq_ignore_ascii_case(sha256))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;
    use std::fs;
    use std::io;

    const LICENCE: &str = "https://example.invalid/licence";
    /// SHA-256 of `server`.
    const SERVER_SHA256: &str = "b3eacd33433b31b5252351032c9b3e7a2e7aa7738d5decdf0dd6c62680853c06";

    const PIN: Pin = Pin {
        name: "server",
        version: "1.0",
        licence: Some(LICENCE),
        archives: &[Archive {
            os: "linux",
            arch: "x86_64",
            url: "https://example.invalid/server.tar.gz",
            sha256: SERVER_SHA256,
        }],
    };

    fn files(folder: &Path) -> usize {
        let Ok(entries) = fs::read_dir(folder) else {
            return 0;
        };
        entries
            .map(|entry| entry.unwrap().path())
            .map(|path| if path.is_dir() { files(&path) } else { 1 })
            .sum()
    }

    fn serve(content: &str) -> impl FnOnce(&str, &Path) -> io::Result<()> {
        move |_, to| fs::write(to, content)
    }

    fn get(
        pin: &Pin,
        cache: &Path,
        accepted: Option<&str>,
        fetch: impl FnOnce(&str, &Path) -> io::Result<()>,
    ) -> Result<PathBuf, ToolError> {
        ensure(pin, "linux", "x86_64", cache, accepted, fetch)
    }

    #[test]
    fn fr19_refused_licence_downloads_nothing() {
        let cache = tempfile::tempdir().unwrap();
        let asked = Cell::new(false);
        for accepted in [None, Some("https://example.invalid/older-licence")] {
            let result = get(&PIN, cache.path(), accepted, |_, _| {
                asked.set(true);
                Ok(())
            });
            assert!(matches!(result, Err(ToolError::LicenceNotAccepted)));
        }
        assert!(!asked.get());
        assert_eq!(files(cache.path()), 0);
    }

    #[test]
    fn fr19_no_licence_link_downloads_nothing() {
        let cache = tempfile::tempdir().unwrap();
        let pin = Pin {
            licence: None,
            ..PIN
        };
        let result = get(&pin, cache.path(), Some(LICENCE), |_, _| {
            panic!("downloaded")
        });
        assert!(matches!(result, Err(ToolError::LicenceUnknown)));
        assert_eq!(files(cache.path()), 0);
    }

    #[test]
    fn fr19_bad_checksum_is_removed() {
        let cache = tempfile::tempdir().unwrap();
        let result = get(&PIN, cache.path(), Some(LICENCE), serve("tampered"));
        assert!(matches!(result, Err(ToolError::Checksum)));
        assert_eq!(files(cache.path()), 0);
    }

    #[test]
    fn fr19_failed_download_leaves_nothing() {
        let cache = tempfile::tempdir().unwrap();
        let result = get(&PIN, cache.path(), Some(LICENCE), |_, to| {
            fs::write(to, "ser")?;
            Err(io::Error::other("offline"))
        });
        assert!(matches!(result, Err(ToolError::Io(_))));
        assert_eq!(files(cache.path()), 0);
    }

    #[test]
    fn fr19_good_download_is_kept_and_not_repeated() {
        let cache = tempfile::tempdir().unwrap();
        let path = get(&PIN, cache.path(), Some(LICENCE), serve("server")).unwrap();
        assert_eq!(path, cache.path().join("server/1.0/server.tar.gz"));
        assert_eq!(files(cache.path()), 1);
        let again = get(&PIN, cache.path(), Some(LICENCE), |_, _| {
            panic!("downloaded")
        });
        assert_eq!(again.unwrap(), path);
    }

    #[test]
    fn fr19_changed_cached_file_is_downloaded_again() {
        let cache = tempfile::tempdir().unwrap();
        let path = get(&PIN, cache.path(), Some(LICENCE), serve("server")).unwrap();
        fs::write(&path, "tampered").unwrap();
        get(&PIN, cache.path(), Some(LICENCE), serve("server")).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "server");
    }

    #[test]
    fn fr19_other_systems_download_nothing() {
        let cache = tempfile::tempdir().unwrap();
        let result = ensure(
            &PIN,
            "freebsd",
            "x86_64",
            cache.path(),
            Some(LICENCE),
            |_, _| panic!("downloaded"),
        );
        assert!(matches!(result, Err(ToolError::Unsupported)));
    }

    #[test]
    fn fr19_kotlin_server_is_pinned_for_six_systems() {
        assert_eq!(KOTLIN_SERVER.archives.len(), 6);
        for os in ["macos", "linux", "windows"] {
            for arch in ["x86_64", "aarch64"] {
                let archive = KOTLIN_SERVER.archive(os, arch).unwrap();
                assert!(archive.url.starts_with(&format!(
                    "https://download.jetbrains.com/language-server/kotlin-server/{}/",
                    KOTLIN_SERVER.version
                )));
                assert_eq!(archive.sha256.len(), 64);
                assert!(archive.sha256.bytes().all(|b| b.is_ascii_hexdigit()));
            }
        }
    }
}
