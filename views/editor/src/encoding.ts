// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// Bytes to text and back, so that a save changes only what was edited (FR-4). The host
// reads and writes base64: its `utf8` would lose a BOM's place and any other encoding.

import { Text } from "@codemirror/state";

export type Encoding = "utf-8" | "utf-16le" | "utf-16be" | "latin-1";
export type Eol = "\n" | "\r\n" | "\r";

export interface TextMeta {
  encoding: Encoding;
  bom: boolean;
  eol: Eol;
}

export class BinaryFile extends Error {
  readonly code = "tend-editor-open-binary";
  constructor() {
    super("not a text file");
  }
}

/** A Latin-1 file was given a character Latin-1 has no byte for. */
export class Unencodable extends Error {
  constructor(readonly encoding: Encoding) {
    super(`the text has characters ${encoding} can't hold`);
  }
}

const BOMS: ReadonlyArray<[Encoding, number[]]> = [
  ["utf-8", [0xef, 0xbb, 0xbf]],
  ["utf-16le", [0xff, 0xfe]],
  ["utf-16be", [0xfe, 0xff]],
];

/** The line ending, when the file has only one kind; otherwise `\n`, leaving `\r` as text. */
function lineEnding(content: string): Eol {
  const crlf = content.split("\r\n").length - 1;
  const lf = content.split("\n").length - 1;
  if (crlf > 0 && crlf === lf) return "\r\n";
  return lf === 0 && content.includes("\r") ? "\r" : "\n";
}

/** A string from code units, in chunks: spreading a large array overflows the stack. */
function fromCodes(codes: Uint8Array | Uint16Array): string {
  let out = "";
  for (let i = 0; i < codes.length; i += 0x8000) {
    out += String.fromCharCode(...codes.subarray(i, i + 0x8000));
  }
  return out;
}

export function decode(bytes: Uint8Array): TextMeta & { text: Text } {
  const found = BOMS.find(([, mark]) => mark.every((byte, i) => bytes[i] === byte));
  const body = found ? bytes.subarray(found[1].length) : bytes;
  let encoding: Encoding = found?.[0] ?? "utf-8";
  if (!encoding.startsWith("utf-16") && body.subarray(0, 8192).includes(0)) throw new BinaryFile();
  let content: string;
  if (encoding !== "utf-8") {
    // By hand: not every engine's `TextDecoder` has UTF-16BE.
    if (body.length % 2 !== 0) throw new BinaryFile();
    const view = new DataView(body.buffer, body.byteOffset, body.length);
    const units = new Uint16Array(body.length / 2);
    for (let i = 0; i < units.length; i++) {
      units[i] = view.getUint16(i * 2, encoding === "utf-16le");
    }
    content = fromCodes(units);
  } else {
    try {
      content = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(body);
    } catch {
      // Every byte is a Latin-1 character, so an unknown 8-bit file survives a save.
      if (found) throw new BinaryFile();
      encoding = "latin-1";
      content = fromCodes(body);
    }
  }
  const eol = lineEnding(content);
  return { text: Text.of(content.split(eol)), encoding, bom: found !== undefined, eol };
}

export function encode(text: Text, { encoding, bom, eol }: TextMeta): Uint8Array {
  const content = text.sliceString(0, text.length, eol);
  const mark = bom ? (BOMS.find(([name]) => name === encoding)?.[1] ?? []) : [];
  let body: Uint8Array;
  if (encoding === "utf-8") {
    body = new TextEncoder().encode(content);
  } else if (encoding === "latin-1") {
    body = new Uint8Array(content.length);
    for (let i = 0; i < content.length; i++) {
      const code = content.charCodeAt(i);
      if (code > 0xff) throw new Unencodable(encoding);
      body[i] = code;
    }
  } else {
    body = new Uint8Array(content.length * 2);
    const view = new DataView(body.buffer);
    for (let i = 0; i < content.length; i++) {
      view.setUint16(i * 2, content.charCodeAt(i), encoding === "utf-16le");
    }
  }
  const bytes = new Uint8Array(mark.length + body.length);
  bytes.set(mark);
  bytes.set(body, mark.length);
  return bytes;
}

export function fromBase64(content: string): Uint8Array {
  const binary = atob(content);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function toBase64(bytes: Uint8Array): string {
  return btoa(fromCodes(bytes));
}
