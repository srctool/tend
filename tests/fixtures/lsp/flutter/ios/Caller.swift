// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

func runSwift(_ greeter: SwiftGreeter) -> String { greeter.greet() }

func startSwift() {
  _ = runSwift(SwiftPolite())
}
