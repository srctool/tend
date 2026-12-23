// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

protocol SwiftGreeter {
  func greet() -> String
}

class SwiftPolite: SwiftGreeter {
  func greet() -> String { "good day" }
}
