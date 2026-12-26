// swift-tools-version:5.9
// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors
import PackageDescription

let package = Package(
  name: "Greet",
  targets: [.target(name: "Greet"), .target(name: "GreetObjC")]
)
