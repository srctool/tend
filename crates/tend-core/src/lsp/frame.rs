// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

//! LSP's base protocol: `Content-Length` headers, a blank line, then JSON.

use serde_json::Value;

/// A body this large is a broken stream, not a message.
const LIMIT: usize = 64 * 1024 * 1024;

pub fn encode(message: &Value) -> Vec<u8> {
    let body = message.to_string();
    format!("Content-Length: {}\r\n\r\n{body}", body.len()).into_bytes()
}

/// Puts messages back together from whatever pieces the pipe delivers.
#[derive(Default)]
pub struct Frames {
    held: Vec<u8>,
}

impl Frames {
    /// The messages `bytes` completes, or `None` when the stream is not LSP.
    pub fn push(&mut self, bytes: &[u8]) -> Option<Vec<Value>> {
        self.held.extend_from_slice(bytes);
        let mut messages = Vec::new();
        while let Some(end) = self.held.windows(4).position(|four| four == b"\r\n\r\n") {
            let header = std::str::from_utf8(&self.held[..end]).ok()?;
            let length: usize = header.lines().find_map(|line| {
                let (name, value) = line.split_once(':')?;
                name.eq_ignore_ascii_case("content-length")
                    .then(|| value.trim().parse().ok())?
            })?;
            if length > LIMIT {
                return None;
            }
            let start = end + 4;
            if self.held.len() < start + length {
                break;
            }
            messages.push(serde_json::from_slice(&self.held[start..start + length]).ok()?);
            self.held.drain(..start + length);
        }
        // Headers that never end would grow without a bound.
        (self.held.len() <= LIMIT).then_some(messages)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn fr14_frames_split_messages() {
        let first = json!({ "jsonrpc": "2.0", "id": 1, "result": "naïve" });
        let second = json!({ "jsonrpc": "2.0", "method": "x" });
        let mut bytes = encode(&first);
        bytes.extend(encode(&second));

        for size in [1, 7, bytes.len()] {
            let mut frames = Frames::default();
            let read: Vec<Value> = bytes
                .chunks(size)
                .flat_map(|chunk| frames.push(chunk).unwrap())
                .collect();
            assert_eq!(read, [first.clone(), second.clone()], "chunks of {size}");
        }
    }

    #[test]
    fn fr14_refuses_a_stream_that_is_not_lsp() {
        assert_eq!(Frames::default().push(b"hello\r\n\r\n"), None);
        assert_eq!(Frames::default().push(b"Content-Length: 1\r\n\r\n{"), None);
    }
}
