// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

protocol Greeter {
  func greet() -> String
}

class Polite: Greeter {
  func greet() -> String { "good day" }
}

func run(_ greeter: Greeter) -> String { greeter.greet() }

func start() {
  _ = run(Polite())
}
