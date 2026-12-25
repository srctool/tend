#!/usr/bin/env python3
# SPDX-License-Identifier: MPL-2.0
# Copyright (C) 2026 Tend contributors
"""Packs Tend into one unsigned `.sprout` (release workflow).

Croft's `sprout` CLI has only `dev` and `validate` so far (no `pack`, no `sign`), so this does what
`sprout pack` will do, following Croft's package layout (croft-core `package.rs`): a zip with
`sprout.toml`, the icon, the views and the MCP input schemas. There is no sidecar before M2 (TD-1),
so one file serves macOS, Windows and Linux. Unsigned means none of `SIGNATURE`, `CHECKSUMS` and
`PUBLIC_KEY`; the checksums are published as `SHA256SUMS` next to the file instead.

    pack-sprout.py pack [--out DIR] [--tag vX.Y.Z]
    pack-sprout.py check FILE.sprout [--unpack DIR]
"""

from __future__ import annotations

import argparse
import re
import stat
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SIGNATURE_ENTRIES = {"CHECKSUMS", "SIGNATURE", "PUBLIC_KEY"}


def manifest_field(text: str, key: str) -> str:
    found = re.search(rf'^{key}\s*=\s*"([^"]*)"', text, re.M)
    if not found:
        sys.exit(f"sprout.toml has no top-level `{key}`")
    return found.group(1)


def named_files(manifest: str) -> list[str]:
    """The view pages and MCP input schemas the manifest points at."""
    return re.findall(r'^(?:entry|input)\s*=\s*"([^"]+)"', manifest, re.M)


def add(archive: zipfile.ZipFile, name: str, data: bytes) -> None:
    info = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))  # same bytes for the same input
    info.compress_type = zipfile.ZIP_DEFLATED
    info.external_attr = (0o644 | stat.S_IFREG) << 16
    archive.writestr(info, data)


def pack(out: Path, tag: str | None) -> Path:
    manifest = (ROOT / "sprout.toml").read_text(encoding="utf-8")
    ident, version = manifest_field(manifest, "id"), manifest_field(manifest, "version")
    if tag is not None and tag != f"v{version}":
        sys.exit(f"tag {tag} doesn't match sprout.toml version {version}")
    files = {ROOT / "sprout.toml", ROOT / manifest_field(manifest, "icon"), ROOT / "LICENSE"}
    for name in named_files(manifest):
        path = ROOT / name
        if not path.is_file():
            sys.exit(f"{name} is missing: run `pnpm build` first")
        # A view page needs its whole folder (scripts, styles); a schema is one file.
        files.update(p for p in path.parent.rglob("*") if p.is_file())
    out.mkdir(parents=True, exist_ok=True)
    target = out / f"{ident}-{version}.sprout"
    with zipfile.ZipFile(target, "w") as archive:
        for path in sorted(files):
            add(archive, path.relative_to(ROOT).as_posix(), path.read_bytes())
    return target


def check(package: Path, unpack: Path | None) -> None:
    """The rules Croft's package reader applies to an unsigned package, before it unpacks."""
    with zipfile.ZipFile(package) as archive:
        names = archive.namelist()
        if archive.testzip() is not None:
            sys.exit("a damaged entry")
        for name in names:
            if name.startswith("/") or ".." in Path(name).parts or "\\" in name:
                sys.exit(f"`{name}` would be written outside the sprout's folder")
            if stat.S_ISLNK(archive.getinfo(name).external_attr >> 16):
                sys.exit(f"`{name}` is a link")
        if "sprout.toml" not in names:
            sys.exit("the package has no sprout.toml")
        if SIGNATURE_ENTRIES & set(names):
            sys.exit("an unsigned package must not carry CHECKSUMS, SIGNATURE or PUBLIC_KEY")
        missing = [n for n in named_files(archive.read("sprout.toml").decode("utf-8")) if n not in names]
        if missing:
            sys.exit(f"files missing from the package: {missing}")
        if unpack is not None:
            archive.extractall(unpack)
    print(f"ok: {package.name} ({len(names)} entries, unsigned)")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    one = sub.add_parser("pack")
    one.add_argument("--out", type=Path, default=ROOT / "dist-sprout")
    one.add_argument("--tag", help="the release tag; must be v<version of sprout.toml>")
    two = sub.add_parser("check")
    two.add_argument("package", type=Path)
    two.add_argument("--unpack", type=Path, help="also unpack here, for `sprout validate`")
    args = parser.parse_args()
    if args.command == "pack":
        print(pack(args.out, args.tag))
    else:
        check(args.package, args.unpack)


if __name__ == "__main__":
    main()
