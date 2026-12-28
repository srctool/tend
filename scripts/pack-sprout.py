#!/usr/bin/env python3
# SPDX-License-Identifier: MPL-2.0
# Copyright (C) 2026 Tend contributors
"""Packs Tend into one unsigned `.sprout` (release workflow).

Croft's `sprout` CLI has only `dev` and `validate` so far (no `pack`, no `sign`), so this does what
`sprout pack` will do, following Croft's package layout (croft-core `package.rs`): a zip with
`sprout.toml`, the icon, the views, the MCP input schemas and the sidecar's binary for every target.
One file serves macOS, Windows and Linux; Croft unpacks only this computer's binary. Unsigned means none of `SIGNATURE`, `CHECKSUMS` and
`PUBLIC_KEY`; the checksums are published as `SHA256SUMS` next to the file instead.

    pack-sprout.py pack [--out DIR] [--tag vX.Y.Z] [--sidecars DIR] [--partial]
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
# Kotlin joins when Croft can download its server (croft#306).
EXTENSIONS = ["flutter", "swift"]
SIGNATURE_ENTRIES = {"CHECKSUMS", "SIGNATURE", "PUBLIC_KEY"}


def manifest_field(text: str, key: str) -> str:
    found = re.search(rf'^{key}\s*=\s*"([^"]*)"', text, re.M)
    if not found:
        sys.exit(f"sprout.toml has no top-level `{key}`")
    return found.group(1)


def named_files(manifest: str) -> list[str]:
    """The view pages and MCP input schemas the manifest points at."""
    return re.findall(r'^(?:entry|input)\s*=\s*"([^"]+)"', manifest, re.M)


def sidecar_files(manifest: str) -> list[str]:
    """The binaries of `[sidecar.command]`, one per target."""
    return re.findall(r'^[a-z0-9_]+-[a-z0-9_]+-[a-z0-9_.-]+\s*=\s*"(sidecar/[^"]+)"', manifest, re.M)


def add(archive: zipfile.ZipFile, name: str, data: bytes, mode: int = 0o644) -> None:
    info = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))  # same bytes for the same input
    info.compress_type = zipfile.ZIP_DEFLATED
    info.external_attr = (mode | stat.S_IFREG) << 16
    archive.writestr(info, data)


def pack(out: Path, tag: str | None, sidecars: Path, partial: bool) -> Path:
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
    binaries = {}
    for name in sidecar_files(manifest):
        path = sidecars / Path(name).relative_to("sidecar")
        if path.is_file():
            binaries[name] = path
        elif not partial:
            sys.exit(f"{name} is missing: build it, or pass --partial for a local package")
    out.mkdir(parents=True, exist_ok=True)
    target = out / f"{ident}-{version}.sprout"
    with zipfile.ZipFile(target, "w") as archive:
        for path in sorted(files):
            add(archive, path.relative_to(ROOT).as_posix(), path.read_bytes())
        for name, path in sorted(binaries.items()):
            add(archive, name, path.read_bytes(), 0o755)
    return target


def pack_extensions(out: Path) -> list[Path]:
    """One `.sprout` per language extension that Tend can run today."""
    packed = []
    for name in EXTENSIONS:
        folder = ROOT / "extensions" / name
        manifest = (folder / "sprout.toml").read_text(encoding="utf-8")
        target = out / f"{manifest_field(manifest, 'id')}-{manifest_field(manifest, 'version')}.sprout"
        with zipfile.ZipFile(target, "w") as archive:
            add(archive, "sprout.toml", manifest.encode("utf-8"))
            add(archive, "language.toml", (folder / "language.toml").read_bytes())
            add(archive, "LICENSE", (ROOT / "LICENSE").read_bytes())
        packed.append(target)
    return packed


def check(package: Path, unpack: Path | None, partial: bool) -> None:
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
        manifest = archive.read("sprout.toml").decode("utf-8")
        wanted = named_files(manifest) + ([] if partial else sidecar_files(manifest))
        missing = [n for n in wanted if n not in names]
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
    one.add_argument("--sidecars", type=Path, default=ROOT / "sidecar", help="holds <target>/tend-sidecar")
    one.add_argument("--partial", action="store_true", help="pack without the binaries that are not there")
    two = sub.add_parser("check")
    two.add_argument("--partial", action="store_true", help="accept a package without every binary")
    two.add_argument("package", type=Path)
    two.add_argument("--unpack", type=Path, help="also unpack here, for `sprout validate`")
    args = parser.parse_args()
    if args.command == "pack":
        target = pack(args.out, args.tag, args.sidecars, args.partial)
        print(*pack_extensions(args.out), target, sep="\n")
    else:
        check(args.package, args.unpack, args.partial)


if __name__ == "__main__":
    main()
