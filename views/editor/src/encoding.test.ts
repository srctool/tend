// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { test } from "node:test";

import { BinaryFile, decode, encode, fromBase64, toBase64, Unencodable } from "./encoding.js";

const bytes = (...values: number[]) => new Uint8Array(values);
const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));

test("FR-4 round-trips UTF-8 with and without BOM, UTF-16, Latin-1, CRLF, LF", () => {
  const files: Record<string, [Uint8Array, string, boolean, string]> = {
    lf: [bytes(...ascii("a\nb\n")), "utf-8", false, "\n"],
    crlf: [bytes(...ascii("a\r\nb\r\n")), "utf-8", false, "\r\n"],
    cr: [bytes(...ascii("a\rb")), "utf-8", false, "\r"],
    mixed: [bytes(...ascii("a\r\nb\nc\r")), "utf-8", false, "\n"],
    bom: [bytes(0xef, 0xbb, 0xbf, 0xc3, 0xa9, 0x0a), "utf-8", true, "\n"],
    accented: [new TextEncoder().encode("naïve 😀\n"), "utf-8", false, "\n"],
    le: [
      bytes(0xff, 0xfe, 0x61, 0, 0x0d, 0, 0x0a, 0, 0x3d, 0xd8, 0, 0xde),
      "utf-16le",
      true,
      "\r\n",
    ],
    be: [bytes(0xfe, 0xff, 0, 0x61, 0, 0x0a), "utf-16be", true, "\n"],
    latin: [bytes(0x63, 0x61, 0x66, 0xe9, 0x80, 0x0a), "latin-1", false, "\n"],
    empty: [bytes(), "utf-8", false, "\n"],
  };
  for (const [name, [input, encoding, bom, eol]] of Object.entries(files)) {
    const decoded = decode(input);
    assert.deepEqual([decoded.encoding, decoded.bom, decoded.eol], [encoding, bom, eol], name);
    assert.deepEqual(encode(decoded.text, decoded), input, name);
  }
});

test("FR-4 refuses binary", () => {
  assert.throws(() => decode(bytes(0x89, 0x50, 0x4e, 0x47, 0, 0, 0)), BinaryFile);
});

test("FR-4 refuses to lose a character Latin-1 can't hold", () => {
  const decoded = decode(bytes(0xe9));
  const text = decoded.text.replace(0, 0, decode(new TextEncoder().encode("€")).text);
  assert.throws(() => encode(text, decoded), Unencodable);
});

test("base64 both ways, past one chunk", () => {
  const input = new Uint8Array(100_000).map((_, i) => i % 256);
  assert.deepEqual(fromBase64(toBase64(input)), input);
});
