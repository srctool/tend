// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

//! Views name files by `croft://` address, language servers by `file://`. One project root maps
//! to the other; an address outside the root is left as it is.

use serde_json::Value;

fn decode(text: &str) -> Vec<u8> {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        let hex = (bytes[at] == b'%')
            .then(|| text.get(at + 1..at + 3))
            .flatten()
            .and_then(|two| u8::from_str_radix(two, 16).ok());
        match hex {
            Some(byte) => {
                out.push(byte);
                at += 3;
            }
            None => {
                out.push(bytes[at]);
                at += 1;
            }
        }
    }
    out
}

fn encode(bytes: &[u8]) -> String {
    bytes
        .iter()
        .map(|&byte| {
            if byte.is_ascii_alphanumeric() || b"-._~/:".contains(&byte) {
                char::from(byte).to_string()
            } else {
                format!("%{byte:02X}")
            }
        })
        .collect()
}

/// The `file://` address of an OS path, Windows drive letters included.
pub fn file_uri(path: &str) -> String {
    let path = path.replace('\\', "/");
    let slash = if path.starts_with('/') { "" } else { "/" };
    format!("file://{slash}{}", encode(path.as_bytes()))
}

#[derive(Debug, Clone)]
pub struct Roots {
    croft: String,
    local: String,
    file: String,
}

fn moved(uri: &str, from: &str, to: &str) -> Option<String> {
    // Compared decoded: the two sides do not escape the same characters.
    let (uri, from) = (decode(uri), decode(from));
    let rest = uri.strip_prefix(from.as_slice())?;
    (rest.is_empty() || rest.starts_with(b"/")).then(|| format!("{to}{}", encode(rest)))
}

impl Roots {
    pub fn new(croft_root: &str, local_path: &str) -> Self {
        Self {
            croft: croft_root.trim_end_matches('/').to_owned(),
            file: file_uri(local_path).trim_end_matches('/').to_owned(),
            local: local_path.to_owned(),
        }
    }

    /// The project root as an OS path.
    pub fn local_path(&self) -> &str {
        &self.local
    }

    pub fn file_root(&self) -> &str {
        &self.file
    }

    pub fn to_file(&self, uri: &str) -> String {
        moved(uri, &self.croft, &self.file).unwrap_or_else(|| uri.to_owned())
    }

    pub fn to_croft(&self, uri: &str) -> String {
        moved(uri, &self.file, &self.croft).unwrap_or_else(|| uri.to_owned())
    }

    /// Every `uri` and `targetUri` in an LSP value, at any depth.
    pub fn rewrite(&self, value: &mut Value, change: fn(&Self, &str) -> String) {
        match value {
            Value::Array(items) => {
                for item in items {
                    self.rewrite(item, change);
                }
            }
            Value::Object(fields) => {
                for (name, field) in fields {
                    match field {
                        Value::String(uri) if name == "uri" || name == "targetUri" => {
                            *uri = change(self, uri);
                        }
                        _ => self.rewrite(field, change),
                    }
                }
            }
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn fr14_maps_addresses_both_ways() {
        let roots = Roots::new("croft://local/p/", "/home/a b/app");
        assert_eq!(
            roots.to_file("croft://local/p/lib/m%40n.dart"),
            "file:///home/a%20b/app/lib/m%40n.dart"
        );
        assert_eq!(
            roots.to_croft("file:///home/a%20b/app/lib/m@n.dart"),
            "croft://local/p/lib/m%40n.dart"
        );
        // A neighbour that only starts the same is not inside.
        assert_eq!(
            roots.to_croft("file:///home/a%20b/apple"),
            "file:///home/a%20b/apple"
        );
        assert_eq!(file_uri("C:\\code\\app"), "file:///C:/code/app");

        let mut value = json!([{ "targetUri": "file:///home/a%20b/app/x", "text": "uri" }]);
        roots.rewrite(&mut value, Roots::to_croft);
        assert_eq!(value[0]["targetUri"], "croft://local/p/x");
        assert_eq!(value[0]["text"], "uri");
    }
}
