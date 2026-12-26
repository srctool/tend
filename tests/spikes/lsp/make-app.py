# SPDX-License-Identifier: MPL-2.0
# Copyright (C) 2026 Tend contributors
"""M0-4: a fresh Flutter app with Kotlin, Swift and Objective-C added, built for Android and iOS,
so that the servers see a real Gradle project and a real Xcode project. Needs flutter, the
Android SDK and Xcode. Usage: make-app.py <empty folder>; then
TEND_PROBE_APP=<folder>/probe_app node probe.mjs kotlin-gradle swift-xcode objc-xcode
"""

import pathlib
import re
import shutil
import subprocess
import sys

here = pathlib.Path(__file__).resolve().parent
sources = here.parent.parent / "fixtures" / "lsp" / "flutter"
# Not resolved: the build index records paths as given, and the probe has to open the same ones.
out = pathlib.Path(sys.argv[1]).absolute()
app = out / "probe_app"


def run(*command, cwd=app, log=None):
    result = subprocess.run(command, cwd=cwd, capture_output=True, text=True)
    if log:
        log.write_text(result.stdout + result.stderr)
    if result.returncode:
        sys.exit(f"{command[0]} failed:\n{(result.stdout + result.stderr)[-4000:]}")


run("flutter", "create", "--platforms=android,ios", "--org", "dev.tendprobe", "probe_app", cwd=out)
for file in (sources / "kotlin").iterdir():
    shutil.copy(file, app / "android/app/src/main/kotlin/dev/tendprobe/probe_app")

# Xcode compiles only what the project file lists: add each source to the Runner group and target.
project = app / "ios/Runner.xcodeproj/project.pbxproj"
text = project.read_text()
kinds = {".swift": "sourcecode.swift", ".h": "sourcecode.c.h", ".m": "sourcecode.c.objc"}
references = builds = group = phase = ""
for number, file in enumerate(sorted((sources / "ios").iterdir())):
    shutil.copy(file, app / "ios/Runner")
    reference, build = f"AA{number:022X}", f"BB{number:022X}"
    references += (
        f"\t\t{reference} = {{isa = PBXFileReference; lastKnownFileType = {kinds[file.suffix]}; "
        f'path = {file.name}; sourceTree = "<group>"; }};\n'
    )
    group += f"\t\t\t\t{reference},\n"
    if file.suffix != ".h":
        builds += f"\t\t{build} = {{isa = PBXBuildFile; fileRef = {reference}; }};\n"
        phase += f"\t\t\t\t{build},\n"
for marker, added in [("PBXBuildFile", builds), ("PBXFileReference", references)]:
    head = f"/* Begin {marker} section */\n"
    text = text.replace(head, head + added)
for pattern, added in [
    (r"\w{24} /\* AppDelegate\.swift \*/,\n", group),
    (r"\t\t\t\t\w{24} /\* AppDelegate\.swift in Sources \*/,\n", phase),
]:
    anchor = re.search(pattern, text).group(0)
    text = text.replace(anchor, anchor + added, 1)
project.write_text(text)

run("flutter", "build", "apk", "--debug")
run("flutter", "build", "ios", "--simulator", "--debug", "--config-only")
log = out / "xcodebuild.log"
run(
    "xcodebuild", "-workspace", "Runner.xcworkspace", "-scheme", "Runner",
    "-configuration", "Debug", "-sdk", "iphonesimulator",
    "-destination", "generic/platform=iOS Simulator", "-derivedDataPath", "../build/dd",
    "ARCHS=arm64", "ONLY_ACTIVE_ARCH=NO", "build",
    cwd=app / "ios", log=log,
)  # fmt: skip
run(sys.executable, str(here / "compile-commands.py"), str(log), str(app / "ios"), cwd=out)
print(f"ready: {app}")
