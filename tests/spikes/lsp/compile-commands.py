# SPDX-License-Identifier: MPL-2.0
# Copyright (C) 2026 Tend contributors
"""M0-4: compile_commands.json from an `xcodebuild build` log, which is what sourcekit-lsp needs
to read an Xcode project. Usage: compile-commands.py <xcodebuild.log> <ios folder>"""

import json
import pathlib
import shlex
import sys

log, folder = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]).absolute()
entries = {}
for line in log.read_text(errors="replace").splitlines():
    line = line.strip()
    if line.startswith("builtin-Swift-Compilation -- "):
        arguments = shlex.split(line.split(" -- ", 1)[1])
        for item in arguments:
            if item.startswith("@") and item.endswith(".SwiftFileList"):
                for source in pathlib.Path(item[1:]).read_text().splitlines():
                    file = source.replace("\\", "")
                    entries[file] = arguments
    elif "/usr/bin/clang -x objective-c " in line and " -c " in line and "ScanDependencies" not in line:
        arguments = shlex.split(line)
        entries[arguments[arguments.index("-c") + 1]] = arguments
database = [{"directory": str(folder), "file": f, "arguments": a} for f, a in sorted(entries.items())]
(folder / "compile_commands.json").write_text(json.dumps(database, indent=1))
print(len(database), "entries")
